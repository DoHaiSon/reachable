/**
 * Network baseline R0 (plan section 6.2).
 *
 * Four different control hosts are probed cold (one new connection each, fresh
 * address) at the same time. R0 is the median time of the ones that passed.
 * When every control fails the network has no connection: the run stops and
 * says so, it never reports anything as blocked.
 */

import { probeHost } from "./probe.js";
import { MAX_TIMEOUT_MS, timeoutFor } from "./timing.js";

/** Control hosts run by four different companies, small answers only. */
export const DEFAULT_CONTROLS = [
  { host: "connectivitycheck.gstatic.com", plane: "web", type: "https", path: "/generate_204" },
  { host: "www.cloudflare.com", plane: "web", type: "https", path: "/favicon.ico" },
  { host: "www.microsoft.com", plane: "web", type: "https", path: "/favicon.ico" },
  { host: "www.apple.com", plane: "web", type: "https", path: "/favicon.ico" },
];

export const MIN_CONTROLS = 4;

/** Reserved .invalid host that must fail DNS on any honest network (RFC 6761). */
export const DEFAULT_CANARY = {
  host: "nonexistent.reachable-check.invalid",
  plane: "web",
  type: "https",
  path: "/",
};

export const CANARY_TIMEOUT_MS = 3000;

/**
 * Median of a list of numbers.
 *
 * Parameters
 * ----------
 * values
 *     Numbers, in any order. Not changed.
 *
 * Returns
 * -------
 * The middle value, the mean of the two middle values for an even count,
 * null for an empty list.
 */
export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Measure R0 on this network.
 *
 * Parameters
 * ----------
 * controls
 *     ProbeTargets on at least four different hosts, DEFAULT_CONTROLS by
 *     default. Repeated hosts are dropped so every probe is cold.
 * ctx
 *     Probe context (see engineContext in probe.js). timeoutMs defaults to the
 *     12 s upper bound because R0 is not known yet. Set ``canary: true`` to
 *     probe DEFAULT_CANARY (or ``canaryTarget``) after controls pass to detect
 *     captive portals or proxies that answer every host.
 *
 * Returns
 * -------
 * A promise of {status, r0, timeout_ms, samples, intercepted}. status is "ok"
 * with r0 the median of passing probes and timeout_ms from timeoutFor(r0), or
 * "offline" with r0 and timeout_ms null when every control failed. samples
 * holds the ProbeResult of each control. intercepted is true when the canary
 * unexpectedly answered "ok". Rejects with a RangeError for fewer than four
 * different hosts and with an AbortError when the run's signal fires.
 */
export async function measureBaseline(controls = DEFAULT_CONTROLS, ctx = {}) {
  const seen = new Set();
  const unique = controls.filter((target) => {
    if (seen.has(target.host)) return false;
    seen.add(target.host);
    return true;
  });
  if (unique.length < MIN_CONTROLS) {
    throw new RangeError(`Baseline needs ${MIN_CONTROLS} different control hosts`);
  }
  const probeCtx = {
    ...ctx,
    timeoutMs: Number.isFinite(ctx.timeoutMs) ? ctx.timeoutMs : MAX_TIMEOUT_MS,
    retry: false,
  };
  const samples = await Promise.all(unique.map((target) => probeHost(target, probeCtx)));
  const times = samples.filter((s) => s.outcome === "ok").map((s) => s.t_ms);
  if (!times.length) return { status: "offline", r0: null, timeout_ms: null, samples, intercepted: false };
  const r0 = median(times);
  const timeout_ms = timeoutFor(r0);
  let intercepted = false;
  if (ctx.canary === true) {
    const canaryTarget = ctx.canaryTarget || DEFAULT_CANARY;
    const canaryTimeout = Math.min(probeCtx.timeoutMs, timeout_ms, CANARY_TIMEOUT_MS);
    const canaryResult = await probeHost(canaryTarget, { ...probeCtx, timeoutMs: canaryTimeout, retry: false });
    intercepted = canaryResult.outcome === "ok";
  }
  return { status: "ok", r0, timeout_ms, samples, intercepted };
}
