/**
 * A fake engine for the user interface, so the UI can be built and tested
 * before the real engine (src/engine/) is wired in. It sends no request. It
 * plays back a made up network from a small registry and emits the objects of
 * the phase 1 contracts: ProbeResult, Verdict and CategoryState.
 *
 * Events given to the listener, in order:
 *   {type: "category", state: CategoryState}   once per category at the start, then after each service
 *   {type: "service", service, category, planes: [ProbeResult], verdict: Verdict}
 *   {type: "end", stopped}
 * A custom host is a service with id "custom:<host>" and category "custom".
 *
 * The interval is a rough stand-in (an 80% Wilson interval). The real one
 * comes from src/engine/stats.js.
 */
import { CATEGORY_IDS } from "./categories.js";
import { sampleRegistry } from "./sample-registry.js";

/** Clusters sampled per category in a quick run (plan 7.3). */
export const QUICK_CLUSTERS = 4;

const Z = 1.2816;

/**
 * Small seeded random number generator (mulberry32).
 *
 * Parameters
 * ----------
 * seed
 *     Any integer.
 *
 * Returns
 * -------
 * Function that returns numbers in [0, 1).
 */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The made up network of the demo: games, crypto and most social sites
 * blocked, two AI providers refuse the region, a remote relay and one storage
 * CDN fail, VNeID login times out.
 *
 * Parameters
 * ----------
 * service
 *     Service id, or "custom:<host>".
 * plane
 *     web, auth, api, data or realtime.
 *
 * Returns
 * -------
 * "ok", "fail", "timeout", or "region" (reachable, but the provider refuses this region).
 */
export function demoProfile(service, plane) {
  const blocked = ["facebook", "instagram", "tiktok", "x", "discord", "roblox", "playstation", "xbox", "epic", "steam", "garena", "binance", "coinbase", "okx", "telegram"];
  if (blocked.includes(service)) return service === "telegram" && plane === "web" ? "ok" : "fail";
  if ((service === "chatgpt" || service === "gemini") && plane === "api") return "region";
  if (service === "screenconnect" && plane === "realtime") return "fail";
  if (service === "mega" && plane === "data") return "timeout";
  if (service === "vneid" && plane === "auth") return "timeout";
  if (service === "overleaf" && plane === "realtime") return "timeout";
  return "ok";
}

/**
 * Verdict of one service from its plane results, a simplified stand-in for src/engine/verdict.js.
 *
 * Parameters
 * ----------
 * service
 *     Service object of the registry (or a custom host stand-in).
 * planes
 *     ProbeResult objects of the service.
 * region
 *     True when the provider refused the region.
 *
 * Returns
 * -------
 * Verdict object: verdict, reason, excluded, confidence.
 */
export function fakeVerdict(service, planes, region) {
  const failed = planes.filter((p) => p.outcome !== "ok");
  const make = (verdict, reason, confidence = "high") => ({ verdict, reason, excluded: false, confidence });
  if (region) return make("provider_rejects", "region");
  if (service.geo_restricted && failed.some((p) => p.plane === "auth")) return make("blocked", "geo_login", "low");
  if (failed.length === 0) return make("ok", "all_ok");
  if (failed.length === planes.length) return make("blocked", "all_fail");
  if (failed.every((p) => p.outcome === "timeout") && planes[0].outcome === "ok" && failed.every((p) => p.plane === "realtime")) return make("likely_ok", "slow_part", "low");
  return make("partial", "some_fail");
}

/**
 * Interval of the blocked share and the plan 7.4 label of a category.
 *
 * Parameters
 * ----------
 * id
 *     Category id.
 * n
 *     Clusters tested.
 * k
 *     Clusters blocked.
 * done
 *     Whether testing of the category ended.
 * enough
 *     Whether enough clusters were tested.
 *
 * Returns
 * -------
 * CategoryState object: id, n, k, lo, hi, label, done.
 */
export function categoryState(id, n, k, done, enough) {
  let lo = 0;
  let hi = 1;
  if (n > 0) {
    const p = k / n;
    const z2 = Z * Z;
    const centre = p + z2 / (2 * n);
    const spread = Z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
    lo = Math.max(0, (centre - spread) / (1 + z2 / n));
    hi = Math.min(1, (centre + spread) / (1 + z2 / n));
  }
  lo = Math.round(lo * 1000) / 1000;
  hi = Math.round(hi * 1000) / 1000;
  let label = "insufficient";
  if (n > 0 && lo > 0.7) label = "mostly_blocked";
  else if (n > 0 && hi < 0.3) label = "mostly_open";
  else if (done && enough) label = "mixed";
  return { id, n, k, lo, hi, label, done };
}

/**
 * Group a category's services by owner, most popular cluster first.
 *
 * Parameters
 * ----------
 * services
 *     Services of one category.
 *
 * Returns
 * -------
 * Array of arrays of services.
 */
export function clusters(services) {
  const byOwner = new Map();
  for (const s of [...services].sort((a, b) => a.popularity_rank - b.popularity_rank)) {
    if (!byOwner.has(s.owner)) byOwner.set(s.owner, []);
    byOwner.get(s.owner).push(s);
  }
  return [...byOwner.values()];
}

/**
 * What a run would test.
 *
 * Parameters
 * ----------
 * registry
 *     The registry.
 * options
 *     mode ("quick" or "full"), categories (ids to test, default all), hosts (custom host names).
 *
 * Returns
 * -------
 * Object with categories (ids in order), units (per category: id and clusters
 * of services to test), services (count of services, custom hosts included) and hosts.
 */
export function planRun(registry, { mode = "quick", categories = CATEGORY_IDS, hosts = [] } = {}) {
  const order = registry.categories.slice().sort((a, b) => a.order - b.order).map((c) => c.id).filter((id) => categories.includes(id));
  const units = order.map((id) => {
    const all = clusters(registry.services.filter((s) => s.category === id));
    const picked = mode === "full" ? all : all.slice(0, QUICK_CLUSTERS).map((group) => group.slice(0, 1));
    return { id, clusters: picked, total: all.length };
  });
  const services = units.reduce((sum, u) => sum + u.clusters.flat().length, 0) + hosts.length;
  return { categories: order, units, services, hosts: [...hosts] };
}

/**
 * Make the fake engine.
 *
 * Parameters
 * ----------
 * options
 *     registry (default the sample registry), profile (function service, plane
 *     to outcome, default demoProfile), speed (delay multiplier, 0 for no
 *     wait), seed, timers (object with setTimeout and clearTimeout), now
 *     (function giving the time in ms).
 *
 * Returns
 * -------
 * Object with registry, plan(options) and start(options, listener). start
 * returns {stop, done}: stop ends the run early, done settles when the run ends.
 */
export function createFakeEngine({
  registry = sampleRegistry(), profile = demoProfile, speed = 1, seed = 7,
  timers = globalThis, now = () => Date.now(),
} = {}) {
  const planesOf = (id) => [...new Set(registry.hosts.filter((h) => h.service === id).map((h) => h.plane))];
  const hostOf = (id, plane) => registry.hosts.find((h) => h.service === id && h.plane === plane)?.host || id;

  return {
    registry,
    plan: (options) => planRun(registry, options),
    start(options, listener) {
      const run = planRun(registry, options);
      const random = seededRandom(seed);
      let stopped = false;
      let ended = false;
      let timer = null;
      let finish;
      const done = new Promise((resolve) => { finish = resolve; });

      // Per category bookkeeping.
      const cats = new Map(run.units.map((u) => [u.id, {
        unit: u, left: u.clusters.flat().length, results: new Map(),
        enough: Math.min(QUICK_CLUSTERS, u.total), n: 0, k: 0,
      }]));

      // Service queue, round robin over categories as the real scheduler would.
      const queue = run.hosts.map((host) => ({ category: "custom", service: { id: "custom:" + host, name: host, geo_restricted: null }, host }));
      const lists = run.units.map((u) => u.clusters.flat());
      for (let round = 0; lists.some((l) => round < l.length); round += 1) {
        lists.forEach((list, i) => { if (round < list.length) queue.push({ category: run.units[i].id, service: list[round] }); });
      }

      const probe = (item, plane) => {
        const raw = profile(item.service.id, plane);
        const outcome = raw === "region" ? "ok" : raw;
        const t_ms = outcome === "ok" ? Math.round(40 + random() * 260)
          : outcome === "timeout" ? 3000 : Math.round(30 + random() * 220);
        const hint = outcome === "timeout" ? "silent_drop" : outcome === "fail" ? "fast_fail" : null;
        return {
          result: { host: item.host || hostOf(item.service.id, plane), plane, type: plane === "realtime" ? "ws" : "https",
            outcome, t_ms, attempt: outcome === "ok" ? 1 : 2, started_at: new Date(now()).toISOString(), hint },
          region: raw === "region",
        };
      };

      const recount = (cat) => {
        cat.n = 0;
        cat.k = 0;
        for (const group of cat.unit.clusters) {
          const verdicts = group.map((s) => cat.results.get(s.id));
          if (verdicts.some((v) => !v)) continue;
          cat.n += 1;
          if (verdicts.every((v) => v.verdict === "blocked")) cat.k += 1;
        }
      };

      const end = () => {
        if (ended) return;
        ended = true;
        if (timer !== null) timers.clearTimeout(timer);
        timer = null;
        for (const [id, cat] of cats) {
          if (!cat.done) listener({ type: "category", state: categoryState(id, cat.n, cat.k, true, false) });
        }
        listener({ type: "end", stopped });
        finish({ stopped });
      };

      const step = () => {
        timer = null;
        if (stopped) return;
        const item = queue.shift();
        if (!item) return end();
        const planes = item.host ? ["web"] : planesOf(item.service.id);
        const probes = planes.map((plane) => probe(item, plane));
        const results = probes.map((p) => p.result);
        const verdict = fakeVerdict(item.service, results, probes.some((p) => p.region));
        listener({ type: "service", service: item.service.id, category: item.category, planes: results, verdict });
        const cat = cats.get(item.category);
        if (cat) {
          cat.results.set(item.service.id, verdict);
          cat.left -= 1;
          recount(cat);
          cat.done = cat.left === 0;
          listener({ type: "category", state: categoryState(item.category, cat.n, cat.k, cat.done, cat.n >= cat.enough) });
        }
        schedule();
      };

      const schedule = () => {
        timer = timers.setTimeout(step, Math.round((40 + random() * 120) * speed));
      };

      timers.setTimeout(() => {
        if (stopped) return;
        for (const id of run.categories) listener({ type: "category", state: categoryState(id, 0, 0, false, false) });
        schedule();
      }, 0);

      return {
        stop() {
          if (stopped || ended) return;
          stopped = true;
          end();
        },
        done,
      };
    },
  };
}
