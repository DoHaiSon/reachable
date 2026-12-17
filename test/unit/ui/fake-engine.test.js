import { describe, expect, it } from "vitest";
import { CATEGORY_IDS } from "../../../src/ui/categories.js";
import { categoryState, clusters, createFakeEngine, fakeVerdict, planRun, seededRandom } from "../../../src/ui/fake-engine.js";
import { sampleRegistry } from "../../../src/ui/sample-registry.js";

const PLANES = ["web", "auth", "api", "data", "realtime"];
const VERDICTS = ["ok", "partial", "blocked", "provider_rejects", "likely_ok", "unknown"];
const LABELS = ["mostly_blocked", "mostly_open", "mixed", "insufficient"];

/** Timers that run every callback at once, in order. */
function instantTimers() {
  const queue = [];
  return {
    setTimeout(fn) { queue.push(fn); return queue.length; },
    clearTimeout() {},
    flush() { while (queue.length) queue.shift()(); },
    step(count) { for (let i = 0; i < count && queue.length; i += 1) queue.shift()(); },
  };
}

/**
 * Run the fake engine to the end and collect its events.
 *
 * Parameters
 * ----------
 * options
 *     Run options.
 * engineOptions
 *     Engine options.
 *
 * Returns
 * -------
 * The events in order.
 */
function runAll(options, engineOptions = {}) {
  const timers = instantTimers();
  const engine = createFakeEngine({ timers, now: () => 0, ...engineOptions });
  const events = [];
  engine.start(options, (e) => events.push(e));
  timers.flush();
  return events;
}

describe("sample registry", () => {
  it("has every contract category, in order, with services and a web host each", () => {
    const reg = sampleRegistry();
    expect(reg.categories.map((c) => c.id)).toEqual(CATEGORY_IDS);
    for (const id of CATEGORY_IDS) expect(reg.services.some((s) => s.category === id), id).toBe(true);
    for (const s of reg.services) {
      expect(s.homepage).toMatch(/^https:\/\//);
      expect(s.icon).toEqual({ source: "monogram" });
      expect([null, "VN"]).toContain(s.geo_restricted);
      expect(reg.hosts.some((h) => h.service === s.id && h.plane === "web")).toBe(true);
    }
    for (const h of reg.hosts) expect(PLANES).toContain(h.plane);
    expect(new Set(reg.services.map((s) => s.id)).size).toBe(reg.services.length);
  });
});

describe("fake engine", () => {
  it("emits contract shapes: ProbeResult, Verdict, CategoryState", () => {
    const events = runAll({ mode: "full" });
    for (const e of events.filter((x) => x.type === "service")) {
      expect(VERDICTS).toContain(e.verdict.verdict);
      expect(Object.keys(e.verdict).sort()).toEqual(["confidence", "excluded", "reason", "verdict"]);
      expect(["high", "low"]).toContain(e.verdict.confidence);
      for (const p of e.planes) {
        expect(Object.keys(p).sort()).toEqual(["attempt", "hint", "host", "outcome", "plane", "started_at", "t_ms", "type"]);
        expect(["ok", "fail", "timeout"]).toContain(p.outcome);
        expect(["https", "ws"]).toContain(p.type);
        expect([null, "fast_fail", "dns_silent", "silent_drop"]).toContain(p.hint);
      }
    }
    for (const e of events.filter((x) => x.type === "category")) {
      expect(Object.keys(e.state).sort()).toEqual(["done", "hi", "id", "k", "label", "lo", "n"]);
      expect(LABELS).toContain(e.state.label);
      expect(e.state.lo).toBeLessThanOrEqual(e.state.hi);
    }
    expect(events.at(-1)).toEqual({ type: "end", stopped: false });
  });

  it("announces every category first, then finishes each one", () => {
    const events = runAll({ mode: "quick", categories: ["games", "dev", "ai"] });
    expect(events.slice(0, 3).map((e) => e.state.id)).toEqual(["ai", "games", "dev"].sort((a, b) => CATEGORY_IDS.indexOf(a) - CATEGORY_IDS.indexOf(b)));
    const last = new Map(events.filter((e) => e.type === "category").map((e) => [e.state.id, e.state]));
    expect([...last.values()].every((s) => s.done)).toBe(true);
    expect(last.get("games").label).toBe("mostly_blocked");
    expect(last.get("dev").label).toBe("mostly_open");
  });

  it("tests a sample in quick mode and everything in full mode", () => {
    const reg = sampleRegistry();
    const quick = planRun(reg, { mode: "quick" });
    const full = planRun(reg, { mode: "full", hosts: ["a.example.com"] });
    expect(full.services).toBe(reg.services.length + 1);
    expect(quick.services).toBeLessThan(full.services);
    for (const unit of quick.units) expect(unit.clusters.length).toBeLessThanOrEqual(4);
    const quickEvents = runAll({ mode: "quick" }).filter((e) => e.type === "service");
    expect(quickEvents).toHaveLength(quick.services);
  });

  it("groups services by owner so one company counts once", () => {
    const social = sampleRegistry().services.filter((s) => s.category === "social");
    const groups = clusters(social);
    expect(groups[0].map((s) => s.id)).toEqual(["facebook", "instagram"]);
  });

  it("reports custom hosts as their own services", () => {
    const events = runAll({ mode: "quick", categories: [], hosts: ["relay.example.com"] });
    const service = events.find((e) => e.type === "service");
    expect(service).toMatchObject({ service: "custom:relay.example.com", category: "custom" });
    expect(service.planes[0].host).toBe("relay.example.com");
  });

  it("ignores stop after the run ended", () => {
    const timers = instantTimers();
    const engine = createFakeEngine({ timers });
    const events = [];
    const run = engine.start({ mode: "quick", categories: ["dev"] }, (e) => events.push(e));
    timers.flush();
    run.stop();
    expect(events.filter((e) => e.type === "end")).toEqual([{ type: "end", stopped: false }]);
  });

  it("stops early and closes open categories as not enough data", () => {
    const timers = instantTimers();
    const engine = createFakeEngine({ timers });
    const events = [];
    const run = engine.start({ mode: "full", categories: ["games"] }, (e) => events.push(e));
    timers.step(3);
    expect(events.filter((e) => e.type === "service")).toHaveLength(2);
    run.stop();
    run.stop();
    timers.flush();
    expect(events.at(-1)).toEqual({ type: "end", stopped: true });
    expect(events.filter((e) => e.type === "end")).toHaveLength(1);
    expect(events.filter((e) => e.type === "service")).toHaveLength(2);
    const games = events.filter((e) => e.type === "category").at(-1).state;
    expect(games).toMatchObject({ id: "games", done: true, label: "insufficient" });
  });

  it("makes verdicts from plane outcomes", () => {
    const p = (plane, outcome) => ({ plane, outcome });
    expect(fakeVerdict({}, [p("web", "ok")], false).verdict).toBe("ok");
    expect(fakeVerdict({}, [p("web", "fail")], false).verdict).toBe("blocked");
    expect(fakeVerdict({}, [p("web", "ok"), p("api", "fail")], false).verdict).toBe("partial");
    expect(fakeVerdict({}, [p("web", "ok"), p("api", "ok")], true).verdict).toBe("provider_rejects");
    expect(fakeVerdict({}, [p("web", "ok"), p("realtime", "timeout")], false)).toMatchObject({ verdict: "likely_ok", confidence: "low" });
    expect(fakeVerdict({ geo_restricted: "VN" }, [p("web", "ok"), p("auth", "timeout")], false)).toMatchObject({ verdict: "blocked", confidence: "low", reason: "geo_login" });
  });

  it("labels categories by the plan 7.4 rules", () => {
    expect(categoryState("x", 0, 0, false, false)).toMatchObject({ lo: 0, hi: 1, label: "insufficient" });
    expect(categoryState("x", 4, 4, true, true).label).toBe("mostly_blocked");
    expect(categoryState("x", 4, 0, true, true).label).toBe("mostly_open");
    expect(categoryState("x", 4, 2, true, true).label).toBe("mixed");
    expect(categoryState("x", 2, 1, true, false).label).toBe("insufficient");
  });

  it("is repeatable for a seed", () => {
    const a = seededRandom(3);
    const b = seededRandom(3);
    expect([a(), a()]).toEqual([b(), b()]);
  });
});
