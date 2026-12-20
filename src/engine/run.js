/**
 * The real engine for the check page: it joins the probe engine, the
 * scheduler and the verdicts behind the engine shape the UI expects
 * (src/ui/app.js): plan(options) and start(options, listener).
 *
 * A run measures the baseline first. When every control host fails the
 * network has no connection and the run ends there, nothing is called
 * blocked. Then the scheduler samples the categories and each probed service
 * gets a verdict from its plane results (plan 8.2), or from its capability
 * when it has one (plan 9.1). There is no runner snapshot in phase 1, so R is
 * unknown. Public DNS is asked only when every plane of a service failed.
 *
 * Events given to the listener:
 *   {type: "baseline", r0, intercepted, udp, altPorts, ws}
 *   {type: "service", service, category, planes: [ProbeResult], verdict: Verdict}
 *   {type: "category", state: CategoryState}
 *   {type: "end", stopped, offline}
 * A custom host is a service with id "custom:<host>" and category "custom".
 */

import { measureBaseline, DEFAULT_CONTROLS } from "./baseline.js";
import { UNKNOWN, capabilityVerdict } from "./capability.js";
import { createDohState, resolve } from "./doh.js";
import { probeAltPorts, probeHost, probeUdp, probeWsBaseline } from "./probe.js";
import { REGION_PROBES, REGION_TIMEOUT_MS, checkRegionRefusal, isRegionBlocked } from "./region.js";
import { createRun } from "./scheduler.js";
import { browserOutcome, serviceVerdict } from "./verdict.js";

const MAX_TIMEOUT_RETRIES = 6;

/**
 * Probe targets of a list of registry host rows.
 *
 * Uses row.protocol when set, else probes realtime hosts as WebSocket (wss)
 * and every other plane as https.
 *
 * Parameters
 * ----------
 * rows
 *     Registry host rows of one service.
 *
 * Returns
 * -------
 * ProbeTarget list {host, plane, type, path, port, subprotocol}.
 */
export function targetsOf(rows) {
  return rows.map((row) => ({
    host: row.host,
    plane: row.plane,
    type: row.protocol || (row.plane === "realtime" ? "ws" : "https"),
    ...(row.path ? { path: row.path } : {}),
    ...(Number.isInteger(row.port) ? { port: row.port } : {}),
    ...(row.subprotocol ? { subprotocol: row.subprotocol } : {}),
  }));
}

/**
 * Category ids of a run, in registry order.
 *
 * Parameters
 * ----------
 * registry
 *     The registry.
 * categories
 *     Ids the user chose, or undefined for all.
 *
 * Returns
 * -------
 * Ordered category ids.
 */
function orderedCategories(registry, categories) {
  return [...registry.categories]
    .sort((a, b) => a.order - b.order)
    .map((c) => c.id)
    .filter((id) => !categories || categories.includes(id));
}

/**
 * What a run will test, for the confirmation sheet and the progress bar.
 *
 * Quick mode tests about one service per owner cluster, so the count is the
 * number of clusters; the real number depends on the sampling.
 *
 * Parameters
 * ----------
 * registry
 *     The registry.
 * options
 *     mode ("quick" or "full"), categories (ids), hosts (custom host names).
 *
 * Returns
 * -------
 * Object with categories (ids in order), services (count) and hosts.
 */
export function planRealRun(registry, { mode = "quick", categories, hosts = [] } = {}) {
  const order = orderedCategories(registry, categories);
  const chosen = new Set(order);
  const services = registry.services.filter((s) => chosen.has(s.category));
  const count = mode === "full"
    ? services.length
    : new Set(services.map((s) => s.category + "/" + (s.owner || s.id))).size;
  return { categories: order, services: count + hosts.length, hosts: [...hosts] };
}

/**
 * Verdict of one probed service.
 *
 * Parameters
 * ----------
 * service
 *     Registry service (or a custom host stand-in).
 * results
 *     ProbeResult list of its hosts.
 * capability
 *     Its capability, or undefined.
 * lookup
 *     Function(host) giving a promise of a DohResult, used only when every
 *     plane failed.
 * extra
 *     Optional ``{regionRejected, udpBlocked, altPortsBlocked, wsBlocked}``
 *     flags from region, UDP, non-443 port and WebSocket checks.
 *
 * Returns
 * -------
 * A promise of the Verdict. A capability step marked unverified counts as
 * unknown, so it never reports blocked (DECISIONS 8).
 */
export async function verdictOf(service, results, capability, lookup, extra = {}) {
  const geoRestricted = service.geo_restricted || null;
  const { regionRejected = false, udpBlocked = false, altPortsBlocked = false, wsBlocked = false } = extra;
  if (capability) {
    const given = {};
    for (const step of capability.steps || []) if (step.unverified) given[step.id] = UNKNOWN;
    const { steps, ...verdict } = capabilityVerdict(capability, { results, stepValues: given, geoRestricted });
    return verdict;
  }
  const planes = {};
  for (const result of results) (planes[result.plane] ||= []).push(result);
  const allClientBlocked = results.length > 0 && results.every((r) => r.outcome !== "ok" && r.hint === "client_blocked");
  let d = null;
  if (results.length && !allClientBlocked && browserOutcome(planes).outcome === "fail") d = await lookup(results[0].host);
  return serviceVerdict({ planes, r: null, d, snapshotAgeDays: null, geoRestricted, regionRejected, udpBlocked, altPortsBlocked, wsBlocked });
}

/**
 * Whether an error is the run being stopped.
 *
 * Parameters
 * ----------
 * error
 *     Anything thrown.
 *
 * Returns
 * -------
 * True for an AbortError.
 */
function isAbort(error) {
  return Boolean(error && error.name === "AbortError");
}

/**
 * Make the real engine.
 *
 * Parameters
 * ----------
 * options
 *     registry (loaded and checked), ctx (probe context, see engineContext in
 *     probe.js, without signal), controls (baseline control hosts),
 *     timeoutMs (fixed probe timeout, for tests; the baseline's by default),
 *     runOptions (extra createRun options such as budgetMs).
 *
 * Returns
 * -------
 * Object with registry, plan(options) and start(options, listener). start
 * returns {stop, done}: stop ends the run early, done settles when it ends.
 */
export function createEngine({ registry, ctx = {}, controls = DEFAULT_CONTROLS, timeoutMs = null, runOptions = {} }) {
  const rowsByService = new Map();
  for (const row of registry.hosts) {
    if (!rowsByService.has(row.service)) rowsByService.set(row.service, []);
    rowsByService.get(row.service).push(row);
  }
  const capabilityByService = new Map((registry.capabilities || []).map((c) => [c.service, c]));

  return {
    registry,
    plan: (options) => planRealRun(registry, options),
    start(options, listener) {
      const plan = planRealRun(registry, options);
      const controller = new AbortController();
      const probeCtx = { ...ctx, signal: controller.signal };
      const dohState = createDohState();
      let stopped = false;
      let ended = false;
      let run = null;
      let udpResult = null;
      let altPortsResult = null;
      let wsResult = null;
      let timeoutCount = 0;
      const countryPromise = Promise.resolve(options?.userCountry).then(
        (value) => (typeof value === "string" ? value : null),
        () => null,
      );
      let resolvedCountry = null;
      let countrySettled = false;
      countryPromise.then((value) => {
        resolvedCountry = value;
        countrySettled = true;
      });

      const end = (offline = false) => {
        if (ended) return;
        ended = true;
        listener({ type: "end", stopped, offline });
      };

      const lookup = (host) => resolve(host, { ...probeCtx, state: dohState }).catch((error) => {
        if (isAbort(error)) throw error;
        return { status: "unavailable", answers: [], source: null };
      });

      /**
       * Probe one service and give its verdict, with the plane results.
       *
       * Parameters
       * ----------
       * service
       *     Registry service or custom host stand-in.
       * targets
       *     Its ProbeTargets.
       * timeout
       *     Probe timeout in milliseconds.
       * r0
       *     Network baseline round trip in milliseconds, or null.
       *
       * Returns
       * -------
       * A promise of the Verdict with a planes field.
       */
      const probeService = async (service, targets, timeout, r0 = null) => {
        const rawResults = await Promise.all(targets.map(async (target) => {
          if (target.type === "stun") {
            const res = await probeUdp({
              ...probeCtx,
              timeoutMs: Math.min(timeout, 3500),
              stunServers: [`stun:${target.host}:${target.port || 3478}`],
            });
            return res ? { ...res, host: target.host, plane: target.plane } : null;
          }
          return probeHost(target, {
            ...probeCtx,
            timeoutMs: timeout,
            r0,
            retryTimeout: timeoutCount < MAX_TIMEOUT_RETRIES,
          });
        }));
        const results = rawResults.filter(Boolean);
        if (results.some((result) => result.outcome === "timeout")) timeoutCount += 1;
        const planesMap = {};
        for (const result of results) (planesMap[result.plane] ||= []).push(result);
        const outcome = browserOutcome(planesMap).outcome;
        const hasHttpsOk = results.some((r) => r.type === "https" && r.outcome === "ok");
        let regionRejected = false;
        if (hasHttpsOk && (outcome === "ok" || outcome === "partial")) {
          const hasBlockedRegions = Array.isArray(service.blocked_regions) && service.blocked_regions.length > 0;
          const hasLiveProbe = Object.hasOwn(REGION_PROBES, service.id);
          if (hasBlockedRegions && countrySettled && isRegionBlocked(service, resolvedCountry)) {
            regionRejected = true;
          } else if (hasBlockedRegions && hasLiveProbe) {
            const [country, live] = await Promise.all([
              countryPromise,
              checkRegionRefusal(service.id, { ...probeCtx, timeoutMs: Math.min(timeout, REGION_TIMEOUT_MS) }),
            ]);
            regionRejected = isRegionBlocked(service, country) || live.rejected;
          } else if (hasBlockedRegions) {
            regionRejected = isRegionBlocked(service, await countryPromise);
          } else if (hasLiveProbe) {
            const live = await checkRegionRefusal(service.id, { ...probeCtx, timeoutMs: Math.min(timeout, REGION_TIMEOUT_MS) });
            regionRejected = live.rejected;
          }
        }
        const altPortsBlocked = Boolean(
          service.needs_alt_ports === true
          && outcome === "ok"
          && altPortsResult
          && (altPortsResult.outcome === "fail" || altPortsResult.outcome === "timeout"),
        );
        const udpBlocked = Boolean(
          service.needs_udp === true
          && outcome === "ok"
          && udpResult
          && (udpResult.outcome === "fail" || udpResult.outcome === "timeout"),
        );
        const wsBlocked = Boolean(
          service.needs_alt_ports === true
          && outcome === "ok"
          && wsResult
          && (wsResult.outcome === "fail" || wsResult.outcome === "timeout"),
        );
        const verdict = await verdictOf(
          service,
          results,
          capabilityByService.get(service.id),
          lookup,
          { regionRejected, udpBlocked, altPortsBlocked, wsBlocked },
        );
        const planes = [...results];
        if (altPortsBlocked) planes.push(altPortsResult);
        if (udpBlocked) planes.push(udpResult);
        if (wsBlocked) planes.push(wsResult);
        return { ...verdict, planes };
      };

      const split = ({ planes, ...verdict }) => ({ planes, verdict });

      const main = async () => {
        try {
          globalThis.performance?.setResourceTimingBufferSize?.(2000);
        } catch { /* ignore when unavailable or restricted */ }
        const baseline = await measureBaseline(controls, { ...probeCtx, canary: true });
        if (stopped) return;
        if (baseline.status !== "ok") {
          end(true);
          return;
        }
        const timeout = Number.isFinite(timeoutMs) ? timeoutMs : baseline.timeout_ms;
        const transportTimeout = Math.min(timeout, 3500);
        const catchNonAbort = (error) => {
          if (isAbort(error)) throw error;
          return null;
        };
        [udpResult, altPortsResult, wsResult] = await Promise.all([
          probeUdp({ ...probeCtx, timeoutMs: transportTimeout }).catch(catchNonAbort),
          probeAltPorts({ ...probeCtx, timeoutMs: transportTimeout }).catch(catchNonAbort),
          probeWsBaseline({ ...probeCtx, timeoutMs: transportTimeout }).catch(catchNonAbort),
        ]);
        if (stopped) return;
        listener({
          type: "baseline",
          r0: baseline.r0,
          intercepted: Boolean(baseline.intercepted),
          udp: udpResult ? udpResult.outcome : null,
          altPorts: altPortsResult ? altPortsResult.outcome : null,
          ws: wsResult ? wsResult.outcome : null,
        });

        const custom = Promise.all(plan.hosts.map(async (host) => {
          const service = { id: "custom:" + host, name: host, geo_restricted: null };
          const result = await probeService(service, [{ host, plane: "web", type: "https" }], timeout, baseline.r0);
          if (stopped) return;
          listener({ type: "service", service: service.id, category: "custom", ...split(result) });
        }).map((p) => p.catch((error) => { if (!isAbort(error)) throw error; })));

        if (plan.categories.length) {
          run = createRun({
            ...runOptions,
            registry,
            mode: options.mode,
            categories: plan.categories,
            probeService: (service) => probeService(service, targetsOf(rowsByService.get(service.id) || []), timeout, baseline.r0),
            onUpdate(state, event) {
              // After a stop only the closing category states pass.
              if (stopped && event) return;
              if (event && event.result && event.result.planes) {
                listener({ type: "service", service: event.serviceId, category: state.id, ...split(event.result) });
              }
              listener({ type: "category", state });
            },
          });
          await run.start();
        }
        await custom;
      };

      const done = main().then(
        () => end(),
        (error) => {
          end();
          if (!isAbort(error)) throw error;
        },
      ).then(() => ({ stopped }));

      return {
        stop() {
          if (stopped || ended) return;
          stopped = true;
          controller.abort();
          run?.cancel();
          end();
        },
        done,
      };
    },
  };
}
