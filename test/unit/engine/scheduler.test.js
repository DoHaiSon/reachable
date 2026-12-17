import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildClusters, categoryLabel, congestionFailure, createConcurrency, createRun, smallUnanimousLabel, stopRuleMet,
} from "../../../src/engine/scheduler.js";

/**
 * Small registry from a compact spec.
 *
 * Parameters
 * ----------
 * spec
 *     Object mapping category id to a list of [serviceId, owner, rank, hosts].
 *     hosts defaults to one host named after the service.
 *
 * Returns
 * -------
 * Registry object with categories, services and hosts.
 */
function makeRegistry(spec) {
  const registry = { categories: [], services: [], hosts: [] };
  Object.entries(spec).forEach(([category, rows], order) => {
    registry.categories.push({ id: category, order });
    for (const [id, owner, rank, hosts] of rows) {
      registry.services.push({ id, name: id, category, owner, popularity_rank: rank });
      for (const host of hosts || [`${id}.example`]) {
        registry.hosts.push({ host, service: id, plane: "web", role: "primary" });
      }
    }
  });
  return registry;
}

/**
 * N services, each its own owner, in one category.
 *
 * Parameters
 * ----------
 * prefix
 *     Service id prefix.
 * count
 *     Number of services.
 *
 * Returns
 * -------
 * Rows for makeRegistry.
 */
function rows(prefix, count) {
  return Array.from({ length: count }, (_, i) => [`${prefix}${i}`, `${prefix}${i}`, i + 1]);
}

/**
 * Fake probe on fake timers that records concurrency.
 *
 * Parameters
 * ----------
 * answer
 *     Function(service) returning {verdict, excluded, failed?, delay?}.
 * hostsOf
 *     Function(service) returning its host names, for the per host check.
 *
 * Returns
 * -------
 * Object with probe (the injected function), calls (service ids in order),
 * maxInFlight and maxPerHost.
 */
function fakeProbe(answer, hostsOf = (service) => [`${service.id}.example`]) {
  const record = { calls: [], maxInFlight: 0, maxPerHost: 0, inFlight: 0, perHost: new Map() };
  record.probe = (service) => {
    const { delay = 1000, ...result } = answer(service);
    record.calls.push(service.id);
    record.inFlight += 1;
    record.maxInFlight = Math.max(record.maxInFlight, record.inFlight);
    for (const host of hostsOf(service)) {
      const count = (record.perHost.get(host) || 0) + 1;
      record.perHost.set(host, count);
      record.maxPerHost = Math.max(record.maxPerHost, count);
    }
    return new Promise((resolve) => setTimeout(() => {
      record.inFlight -= 1;
      for (const host of hostsOf(service)) record.perHost.set(host, record.perHost.get(host) - 1);
      resolve(result);
    }, delay));
  };
  return record;
}

/**
 * Start a run and drive the fake clock until it ends.
 *
 * Parameters
 * ----------
 * run
 *     Run from createRun.
 *
 * Returns
 * -------
 * The run summary.
 */
async function drive(run) {
  const done = run.start();
  await vi.runAllTimersAsync();
  return done;
}

const now = () => Date.now();

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("labels and stop rule", () => {
  it("small unanimous label needs agreement and two clusters", () => {
    expect(smallUnanimousLabel(4, 4)).toBe("mostly_blocked");
    expect(smallUnanimousLabel(4, 0)).toBe("mostly_open");
    expect(smallUnanimousLabel(4, 2)).toBe(null);
    expect(smallUnanimousLabel(1, 1)).toBe(null);
  });

  it("follows plan 7.4", () => {
    expect(categoryLabel(0.75, 0.99, 8, false)).toBe("mostly_blocked");
    expect(categoryLabel(0.01, 0.25, 8, false)).toBe("mostly_open");
    expect(categoryLabel(0.3, 0.6, 20, true)).toBe("mixed");
    expect(categoryLabel(0.3, 0.6, 3, false)).toBe("insufficient");
    expect(categoryLabel(0.05, 0.95, 0, true)).toBe("insufficient");
    expect(stopRuleMet(0.65, 0.99, 6)).toBe(true);
    expect(stopRuleMet(0.65, 0.99, 3)).toBe(false);
    expect(stopRuleMet(0.4, 0.9, 10)).toBe(false);
  });
});

describe("clusters", () => {
  it("groups by owner and splits popularity into thirds", () => {
    const registry = makeRegistry({ social: [
      ["facebook", "meta", 1], ["instagram", "meta", 2], ["tiktok", "bytedance", 3],
      ["x", "x", 4], ["reddit", "reddit", 5], ["vk", "vk", 6],
    ] });
    const clusters = buildClusters(registry.services, new Map());
    expect(clusters.map((c) => c.key)).toEqual(["meta", "bytedance", "x", "reddit", "vk"]);
    expect(clusters[0].members.map((m) => m.id)).toEqual(["facebook", "instagram"]);
    expect(clusters.map((c) => c.stratum)).toEqual([0, 0, 1, 1, 2]);
  });
});

describe("createRun quick mode", () => {
  it("keeps sampling unanimous results until the label is decisive", async () => {
    const registry = makeRegistry({ social: rows("s", 20), music: rows("m", 20) });
    const fake = fakeProbe((s) => ({ verdict: s.category === "social" ? "blocked" : "ok", excluded: false }));
    const run = createRun({ registry, probeService: fake.probe, maxConcurrency: 1, now });
    const summary = await drive(run);
    // The width rule alone would stop at 6 and say mixed; lo > 0.7 (or hi < 0.3) needs 8.
    expect(fake.calls).toHaveLength(16);
    expect(summary.reason).toBe("complete");
    expect(summary.categories).toEqual([
      expect.objectContaining({ id: "social", n: 8, k: 8, label: "mostly_blocked", done: true }),
      expect.objectContaining({ id: "music", n: 8, k: 0, label: "mostly_open", done: true }),
    ]);
  });

  it("stops mixed results by the width rule", async () => {
    const registry = makeRegistry({ news: rows("n", 40) });
    const fake = fakeProbe((s) => ({ verdict: Number(s.id.slice(1)) % 2 ? "ok" : "blocked", excluded: false }));
    const summary = await drive(createRun({ registry, probeService: fake.probe, maxConcurrency: 1, now }));
    const state = summary.categories[0];
    expect(state.n).toBeLessThan(40);
    expect(state.hi - state.lo).toBeLessThanOrEqual(0.35);
    expect(state).toMatchObject({ label: "mixed", done: true });
  });

  it("labels a small blocked category that ran out of clusters with low confidence", async () => {
    const registry = makeRegistry({ search: rows("q", 5) });
    const fake = fakeProbe(() => ({ verdict: "blocked", excluded: false }));
    const summary = await drive(createRun({ registry, probeService: fake.probe, now }));
    expect(summary.categories[0]).toMatchObject({ n: 5, k: 5, label: "mostly_blocked", confidence: "low", done: true });
  });

  it("labels a small open category that ran out of clusters with low confidence", async () => {
    const registry = makeRegistry({ music: rows("m", 6) });
    const fake = fakeProbe(() => ({ verdict: "ok", excluded: false }));
    const summary = await drive(createRun({ registry, probeService: fake.probe, now }));
    expect(summary.categories[0]).toMatchObject({ n: 6, k: 0, label: "mostly_open", confidence: "low", done: true });
  });

  it("leaves a single counted cluster mixed", async () => {
    const registry = makeRegistry({ vn_public: rows("v", 1) });
    const fake = fakeProbe(() => ({ verdict: "ok", excluded: false }));
    const summary = await drive(createRun({ registry, probeService: fake.probe, now }));
    expect(summary.categories[0]).toMatchObject({ n: 1, label: "mixed", confidence: "high" });
  });

  it("gives decisive labels from enough clusters high confidence", async () => {
    const registry = makeRegistry({ social: rows("s", 20) });
    const fake = fakeProbe(() => ({ verdict: "ok", excluded: false }));
    const summary = await drive(createRun({ registry, probeService: fake.probe, now }));
    expect(summary.categories[0]).toMatchObject({ label: "mostly_open", confidence: "high" });
  });

  it("does not overshoot with many probes in flight", async () => {
    const registry = makeRegistry({ social: rows("s", 20) });
    const fake = fakeProbe(() => ({ verdict: "blocked", excluded: false }));
    const summary = await drive(createRun({ registry, probeService: fake.probe, maxConcurrency: 8, now }));
    expect(fake.calls).toHaveLength(8);
    expect(summary.categories[0]).toMatchObject({ n: 8, k: 8, label: "mostly_blocked" });
  });

  it("tests every cluster of a small mixed category, then says mixed", async () => {
    const registry = makeRegistry({ games: rows("g", 6) });
    const fake = fakeProbe((s) => ({ verdict: Number(s.id.slice(1)) % 2 ? "ok" : "blocked", excluded: false }));
    const summary = await drive(createRun({ registry, probeService: fake.probe, now }));
    expect(fake.calls).toHaveLength(6);
    expect(summary.categories[0]).toMatchObject({ n: 6, k: 3, label: "mixed", done: true });
  });

  it("samples one service per owner cluster and retries the cluster on an excluded result", async () => {
    const registry = makeRegistry({ social: [
      ["facebook", "meta", 1], ["instagram", "meta", 2], ["threads", "meta", 9],
      ["tiktok", "bytedance", 3], ["x", "x", 4], ["reddit", "reddit", 5],
    ] });
    const fake = fakeProbe((s) => (s.id === "facebook"
      ? { verdict: "unknown", excluded: true }
      : { verdict: "blocked", excluded: false }));
    const summary = await drive(createRun({ registry, probeService: fake.probe, now }));
    expect(fake.calls).toContain("instagram");
    expect(fake.calls).not.toContain("threads");
    // Four clusters, facebook does not count.
    expect(summary.categories[0]).toMatchObject({ n: 4, k: 4 });
    expect(summary.services.facebook.excluded).toBe(true);
  });

  it("cuts at the budget and marks unfinished categories insufficient", async () => {
    const registry = makeRegistry({ ai: rows("a", 12), video: rows("v", 12) });
    const fake = fakeProbe(() => ({ verdict: "ok", excluded: false, delay: 10000 }));
    const updates = [];
    const run = createRun({
      registry, probeService: fake.probe, maxConcurrency: 1, budgetMs: 25000, now,
      onUpdate: (state) => updates.push(state),
    });
    const summary = await drive(run);
    expect(summary.reason).toBe("budget");
    expect(fake.calls).toHaveLength(3);
    for (const state of summary.categories) {
      expect(state).toMatchObject({ done: true, label: "insufficient" });
    }
    expect(summary.categories.reduce((sum, s) => sum + s.n, 0)).toBe(2);
    expect(updates.at(-1).done).toBe(true);
  });

  it("fills results category by category as they arrive", async () => {
    const registry = makeRegistry({ ai: rows("a", 3), video: rows("v", 3) });
    const fake = fakeProbe(() => ({ verdict: "ok", excluded: false }));
    const updates = [];
    await drive(createRun({ registry, probeService: fake.probe, now, onUpdate: (s, e) => updates.push([s, e]) }));
    expect(updates.filter(([, e]) => e).length).toBe(6);
    expect(new Set(updates.map(([s]) => s.id))).toEqual(new Set(["ai", "video"]));
    expect(updates.find(([s]) => s.id === "ai" && s.n === 1)).toBeTruthy();
  });

  it("takes categories in turn", async () => {
    const registry = makeRegistry({ ai: rows("a", 10), video: rows("v", 10), dev: rows("d", 10) });
    const fake = fakeProbe(() => ({ verdict: "blocked", excluded: false }));
    await drive(createRun({ registry, probeService: fake.probe, maxConcurrency: 1, now }));
    expect(fake.calls.slice(0, 6).map((id) => id[0])).toEqual(["a", "v", "d", "a", "v", "d"]);
  });

  it("does not let slow categories hold every slot", async () => {
    const registry = makeRegistry({ slow: rows("s", 20), fast: rows("f", 20) });
    const fake = fakeProbe((s) => (s.category === "slow"
      ? { verdict: "blocked", excluded: false, delay: 12000 }
      : { verdict: "ok", excluded: false, delay: 300 }));
    const run = createRun({ registry, probeService: fake.probe, maxConcurrency: 4, now });
    const done = run.start();
    await vi.advanceTimersByTimeAsync(5000);
    expect(run.states()[1]).toMatchObject({ id: "fast", label: "mostly_open", done: true });
    await vi.runAllTimersAsync();
    await done;
  });

  it("uses the plan defaults: 12 in flight, 30 s budget", async () => {
    const registry = makeRegistry({ ai: rows("a", 20), video: rows("v", 20) });
    const fake = fakeProbe(() => ({ verdict: "ok", excluded: false, delay: 31000 }));
    const summary = await drive(createRun({ registry, probeService: fake.probe, mode: "quick", now }));
    expect(fake.maxInFlight).toBe(12);
    expect(summary.reason).toBe("budget");
  });

  it("keeps at most one probe in flight per host", async () => {
    const shared = (id) => [`${id}.example`, "cdn.shared.example"];
    const spec = {
      video: [
        ["v0", "o0", 1, shared("v0")], ["v1", "o1", 2, shared("v1")], ["v2", "o2", 3, shared("v2")],
        ["v3", "o3", 4], ["v4", "o4", 5], ["v5", "o5", 6],
      ],
    };
    const registry = makeRegistry(spec);
    const hostsOf = (service) => registry.hosts.filter((h) => h.service === service.id).map((h) => h.host);
    const fake = fakeProbe(() => ({ verdict: "ok", excluded: false }), hostsOf);
    await drive(createRun({ registry, probeService: fake.probe, mode: "full", now }));
    expect(fake.calls).toHaveLength(6);
    expect(fake.maxPerHost).toBe(1);
    expect(fake.maxInFlight).toBe(4);
  });
});

describe("createRun full mode", () => {
  it("tests every service and applies the cluster rule", async () => {
    const registry = makeRegistry({ social: [
      ["facebook", "meta", 1], ["instagram", "meta", 2], ["messenger", "meta", 3],
      ["tiktok", "bytedance", 4], ["x", "x", 5],
    ], music: rows("m", 2) });
    const verdicts = { facebook: "blocked", instagram: "blocked", messenger: "ok", tiktok: "blocked", x: "unknown" };
    const fake = fakeProbe((s) => ({ verdict: verdicts[s.id] || "ok", excluded: false }));
    const summary = await drive(createRun({
      registry, probeService: fake.probe, mode: "full", categories: ["social"], now,
    }));
    expect(fake.calls.sort()).toEqual(["facebook", "instagram", "messenger", "tiktok", "x"]);
    // meta is not blocked (messenger passed), x is unknown so it does not count.
    expect(summary.categories).toEqual([expect.objectContaining({ id: "social", n: 2, k: 1, done: true })]);
  });

  it("ignores the budget", async () => {
    const registry = makeRegistry({ ai: rows("a", 4) });
    const fake = fakeProbe(() => ({ verdict: "ok", excluded: false, delay: 20000 }));
    const summary = await drive(createRun({
      registry, probeService: fake.probe, mode: "full", maxConcurrency: 1, budgetMs: 25000, now,
    }));
    expect(summary.reason).toBe("complete");
    expect(summary.categories[0].n).toBe(4);
  });

  it("does not count a probe that throws", async () => {
    const registry = makeRegistry({ ai: rows("a", 2) });
    const summary = await drive(createRun({
      registry, mode: "full", now,
      probeService: (s) => (s.id === "a0" ? Promise.reject(new Error("boom")) : Promise.resolve({ verdict: "blocked", excluded: false })),
    }));
    expect(summary.categories[0]).toMatchObject({ n: 1, k: 1 });
  });
});

describe("concurrency", () => {
  it("halves on a jump in failures and recovers by one after a calm window", () => {
    const control = createConcurrency(8);
    // Two calm windows first: a jump is judged against the window before it.
    for (let i = 0; i < 16; i += 1) control.record(false);
    expect(control.limit()).toBe(8);
    for (let i = 0; i < 3; i += 1) control.record(true);
    expect(control.limit()).toBe(8);
    // Four failures in the last eight after none before: a jump.
    control.record(true);
    expect(control.limit()).toBe(4);
    // A fresh window of failures after a half-failed one: still rising.
    for (let i = 0; i < 8; i += 1) control.record(true);
    expect(control.limit()).toBe(2);
    // Failing but not rising: calm, one step back up per window.
    for (let i = 0; i < 8; i += 1) control.record(true);
    expect(control.limit()).toBe(3);
    for (let i = 0; i < 8; i += 1) control.record(false);
    expect(control.limit()).toBe(4);
  });

  it("never drops below one", () => {
    const control = createConcurrency(2, 2, 0.5);
    control.record(false); control.record(false);
    control.record(true); control.record(true);
    expect(control.limit()).toBe(1);
    control.record(false); control.record(false);
    expect(control.limit()).toBe(2);
  });

  it("reads only unexpected failures as congestion", () => {
    expect(congestionFailure({ verdict: "unknown" }, { n: 0, k: 0 })).toBe(true);
    expect(congestionFailure({ verdict: "ok" }, { n: 0, k: 0 })).toBe(false);
    expect(congestionFailure({ verdict: "blocked" }, { n: 0, k: 0 })).toBe(false);
    expect(congestionFailure({ verdict: "blocked" }, { n: 4, k: 4 })).toBe(false);
    expect(congestionFailure({ verdict: "blocked" }, { n: 4, k: 0 })).toBe(true);
  });

  it("does not slow down for a network that simply blocks a lot", async () => {
    const registry = makeRegistry({ a: rows("a", 30), b: rows("b", 30) });
    const fake = fakeProbe((s) => (s.category === "a"
      ? { verdict: "blocked", excluded: false, delay: 6000 }
      : { verdict: "ok", excluded: false, delay: 300 }));
    const run = createRun({ registry, probeService: fake.probe, mode: "full", now });
    const seen = [];
    const done = run.start();
    for (let t = 0; t < 60; t += 1) {
      await vi.advanceTimersByTimeAsync(1000);
      seen.push(run.concurrency());
    }
    await vi.runAllTimersAsync();
    await done;
    expect(Math.min(...seen)).toBe(12);
  });

  it("slows a run down when failures jump", async () => {
    const registry = makeRegistry({ a: rows("a", 30), b: rows("b", 30), c: rows("c", 30) });
    let count = 0;
    const fake = fakeProbe(() => {
      count += 1;
      return count <= 8
        ? { verdict: "ok", excluded: false, delay: 1000 }
        : { verdict: "ok", excluded: false, failed: true, delay: 1000 + count };
    });
    const run = createRun({ registry, probeService: fake.probe, mode: "full", maxConcurrency: 8, now });
    const seen = [];
    const done = run.start();
    for (let t = 0; t < 30; t += 1) {
      await vi.advanceTimersByTimeAsync(500);
      seen.push(run.concurrency());
    }
    await vi.runAllTimersAsync();
    await done;
    expect(Math.min(...seen)).toBeLessThanOrEqual(4);
    expect(fake.calls).toHaveLength(90);
  });
});
