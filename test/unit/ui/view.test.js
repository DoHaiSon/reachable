import { describe, expect, it } from "vitest";
import {
  LABEL_LOOK, VERDICT_LOOK, applyEvent, band, cardLabel, categoryMetrics, countryFlag, createResults, deserializeResults, formatLocation,
  hasClientBlocked, isHost, joinNames, monogram, parseHosts, serializeResults, servicesOf, sortPlanes,
  summarize, summaryKey,
} from "../../../src/ui/view.js";
import { sampleRegistry } from "../../../src/ui/sample-registry.js";

const state = (id, k, n, label, done = true) => ({ id, n, k, lo: 0.1, hi: 0.9, label, done });

describe("results model", () => {
  it("folds baseline, category, service and end events in and counts each service once", () => {
    const results = createResults(["games", "dev"], 3);
    expect(results.udp).toBeNull();
    expect(results.altPorts).toBeNull();
    expect(results.ws).toBeNull();
    expect(applyEvent(results, { type: "baseline", r0: 42.3, intercepted: true, udp: "ok", altPorts: "fail", ws: "ok" })).toEqual({ kind: "baseline" });
    expect(results.r0).toBe(42.3);
    expect(results.intercepted).toBe(true);
    expect(results.udp).toBe("ok");
    expect(results.altPorts).toBe("fail");
    expect(results.ws).toBe("ok");
    applyEvent(results, { type: "baseline", r0: 30, intercepted: false, udp: "timeout", altPorts: "ok", ws: "timeout" });
    expect(results.udp).toBe("timeout");
    expect(results.altPorts).toBe("ok");
    expect(results.ws).toBe("timeout");
    applyEvent(results, { type: "baseline", r0: 30, intercepted: false });
    expect(results.udp).toBeNull();
    expect(results.altPorts).toBeNull();
    expect(results.ws).toBeNull();
    expect(applyEvent(results, { type: "category", state: state("games", 0, 0, "insufficient", false) })).toEqual({ kind: "category", id: "games" });
    expect(applyEvent(results, { type: "category", state: state("nope", 0, 0, "insufficient") })).toBeNull();
    const verdict = { verdict: "blocked", reason: "blocked_here", excluded: false, confidence: "high" };
    applyEvent(results, { type: "service", service: "steam", category: "games", planes: [], verdict });
    applyEvent(results, { type: "service", service: "steam", category: "games", planes: [], verdict });
    applyEvent(results, { type: "service", service: "custom:a.example.com", category: "custom", planes: [], verdict });
    expect(results.checked).toBe(2);
    expect(results.custom).toEqual(["custom:a.example.com"]);
    expect(applyEvent(results, { type: "end", stopped: true })).toEqual({ kind: "end" });
    expect(results.ended && results.stopped).toBe(true);
    expect(applyEvent(results, { type: "other" })).toBeNull();
  });

  it("labels a card waiting, checking or by its state", () => {
    expect(cardLabel(null)).toBe("waiting");
    expect(cardLabel(state("x", 0, 0, "insufficient", false))).toBe("waiting");
    expect(cardLabel(state("x", 1, 2, "insufficient", false))).toBe("checking");
    expect(cardLabel(state("x", 4, 4, "mostly_blocked", false))).toBe("mostly_blocked");
    expect(cardLabel(state("x", 2, 4, "mixed", true))).toBe("mixed");
  });

  it("sums up category labels and service verdict counts for summary headlines", () => {
    const results = createResults(["games", "social", "dev", "ai", "news"], 10);
    applyEvent(results, { type: "category", state: state("games", 4, 4, "mostly_blocked") });
    applyEvent(results, { type: "category", state: state("social", 3, 4, "mostly_blocked") });
    applyEvent(results, { type: "category", state: state("dev", 0, 4, "mostly_open") });
    applyEvent(results, { type: "category", state: state("ai", 2, 4, "mixed") });
    applyEvent(results, { type: "service", service: "steam", category: "games", planes: [], verdict: { verdict: "blocked" } });
    applyEvent(results, { type: "service", service: "github", category: "dev", planes: [], verdict: { verdict: "ok" } });
    applyEvent(results, { type: "service", service: "gitlab", category: "dev", planes: [], verdict: { verdict: "likely_ok" } });
    applyEvent(results, { type: "service", service: "chatgpt", category: "ai", planes: [], verdict: { verdict: "provider_rejects" } });
    applyEvent(results, { type: "service", service: "mega", category: "storage", planes: [], verdict: { verdict: "unknown" } });
    const running = summarize(results);
    expect(running).toMatchObject({
      phase: "running",
      blocked: ["games", "social"],
      open: ["dev"],
      mixed: ["ai"],
      unclear: ["news"],
      counts: { ok: 2, partial: 1, blocked: 1, unknown: 1, total: 5 },
    });
    expect(summaryKey(running)).toBe("summary.checking");
    applyEvent(results, { type: "end", stopped: false });
    const done = summarize(results);
    expect(done.phase).toBe("done");
    expect(summaryKey(done)).toBe("summary.some_blocked");
    expect(summaryKey({ phase: "done", counts: { ok: 5, partial: 0, blocked: 0, unknown: 0, total: 5 } })).toBe("summary.all_open");
    expect(summaryKey({ phase: "done", counts: { ok: 0, partial: 0, blocked: 3, unknown: 0, total: 3 } })).toBe("summary.all_blocked");
    expect(summaryKey({ phase: "done", counts: { ok: 2, partial: 1, blocked: 0, unknown: 0, total: 3 } })).toBe("summary.some_blocked");
    expect(summaryKey({ phase: "done", counts: { ok: 0, partial: 0, blocked: 0, unknown: 0, total: 0 } })).toBe("summary.unclear");
    expect(summaryKey({ phase: "done" })).toBe("summary.unclear");
  });

  it("joins names with the language's own word for and, capped with N more", () => {
    const more = (n) => `${n} more`;
    expect(joinNames(["Games"], "en", more)).toBe("Games");
    expect(joinNames(["Games", "Social"], "en", more)).toBe("Games and Social");
    expect(joinNames(["A", "B", "C"], "en", more)).toBe("A, B, and C");
    expect(joinNames(["A", "B", "C", "D", "E"], "en", more)).toBe("A, B, and 3 more");
    expect(joinNames(["A", "B"], "vi", more)).toBe("A và B");
  });

  it("computes exact 3-tier category metrics from services with state fallback", () => {
    const results = createResults(["open", "partial", "edge25", "edge20", "blocked", "fallback", "empty", "unknownOnly"], 10);
    const v = (verdict) => ({ verdict });
    applyEvent(results, { type: "service", service: "a", category: "open", planes: [], verdict: v("ok") });
    applyEvent(results, { type: "service", service: "b", category: "open", planes: [], verdict: v("likely_ok") });
    applyEvent(results, { type: "service", service: "c", category: "open", planes: [], verdict: v("unknown") });
    expect(categoryMetrics(results, "open")).toEqual({ ok: 2, total: 2, pct: 100, label: "all_connected" });

    applyEvent(results, { type: "service", service: "d", category: "partial", planes: [], verdict: v("ok") });
    applyEvent(results, { type: "service", service: "e", category: "partial", planes: [], verdict: v("partial") });
    applyEvent(results, { type: "service", service: "f", category: "partial", planes: [], verdict: v("provider_rejects") });
    expect(categoryMetrics(results, "partial")).toEqual({ ok: 1, total: 3, pct: 33, label: "partial_connected" });

    applyEvent(results, { type: "service", service: "g", category: "edge25", planes: [], verdict: v("ok") });
    applyEvent(results, { type: "service", service: "h", category: "edge25", planes: [], verdict: v("blocked") });
    applyEvent(results, { type: "service", service: "i", category: "edge25", planes: [], verdict: v("blocked") });
    applyEvent(results, { type: "service", service: "j", category: "edge25", planes: [], verdict: v("blocked") });
    expect(categoryMetrics(results, "edge25")).toEqual({ ok: 1, total: 4, pct: 25, label: "partial_connected" });

    applyEvent(results, { type: "service", service: "k", category: "edge20", planes: [], verdict: v("ok") });
    for (let i = 0; i < 4; i += 1) {
      applyEvent(results, { type: "service", service: `e${i}`, category: "edge20", planes: [], verdict: v("blocked") });
    }
    expect(categoryMetrics(results, "edge20")).toEqual({ ok: 1, total: 5, pct: 20, label: "mostly_blocked" });

    applyEvent(results, { type: "service", service: "m", category: "blocked", planes: [], verdict: v("blocked") });
    expect(categoryMetrics(results, "blocked")).toEqual({ ok: 0, total: 1, pct: 0, label: "mostly_blocked" });

    applyEvent(results, { type: "category", state: state("fallback", 1, 4, "mixed") });
    expect(categoryMetrics(results, "fallback")).toEqual({ ok: 3, total: 4, pct: 75, label: "partial_connected" });

    expect(categoryMetrics(results, "empty")).toEqual({ ok: 0, total: 0, pct: null, label: "waiting" });
    applyEvent(results, { type: "category", state: state("unknownOnly", 0, 2, "insufficient", false) });
    applyEvent(results, { type: "service", service: "u", category: "unknownOnly", planes: [], verdict: v("unknown") });
    expect(categoryMetrics(results, "unknownOnly")).toEqual({ ok: 0, total: 0, pct: null, label: "checking" });

    expect(LABEL_LOOK.all_connected).toEqual({ icon: "ok", tone: "ok" });
    expect(LABEL_LOOK.partial_connected).toEqual({ icon: "partial", tone: "partial" });
  });

  it("places the connected percentage bar in whole percent", () => {
    expect(band(null)).toEqual({ lo: 0, hi: 0, mark: null });
    expect(band({ n: 0, k: 0, lo: 0, hi: 1 })).toEqual({ lo: 0, hi: 0, mark: null });
    expect(band({ n: 4, k: 3, lo: 0.412, hi: 0.957 })).toEqual({ lo: 0, hi: 25, mark: null });
    expect(band({ n: 4, k: 3, lo: 0.412, hi: 0.957 }, { ok: 3, total: 4, pct: 75, label: "partial_connected" }))
      .toEqual({ lo: 0, hi: 75, mark: null });
    expect(band(null, { ok: 0, total: 0, pct: null, label: "waiting" })).toEqual({ lo: 0, hi: 0, mark: null });
  });

  it("gives each verdict and the untested state a look", () => {
    for (const v of ["ok", "partial", "blocked", "provider_rejects", "likely_ok", "unknown", "untested"]) {
      expect(VERDICT_LOOK[v].icon).toBeTruthy();
      expect(VERDICT_LOOK[v].tone).toBeTruthy();
    }
  });
});

describe("tiles", () => {
  it("makes a stable monogram from the first letter", () => {
    expect(monogram("GitHub", "github")).toEqual(monogram("GitHub", "github"));
    expect(monogram("arXiv", "arxiv").letter).toBe("A");
    expect(monogram("Ổ đĩa", "x").letter).toBe("Ổ");
    expect(monogram("  ", "x").letter).toBe("?");
    const hue = monogram("X", "x").hue;
    expect(hue).toBeGreaterThanOrEqual(0);
    expect(hue).toBeLessThan(360);
  });

  it("lists a category's services by popularity", () => {
    const list = servicesOf(sampleRegistry(), "games").map((s) => s.popularity_rank);
    expect(list).toEqual([...list].sort((a, b) => a - b));
  });

  it("orders planes web, auth, api, data, realtime", () => {
    expect(sortPlanes([{ plane: "realtime" }, { plane: "web" }, { plane: "auth" }]).map((p) => p.plane)).toEqual(["web", "auth", "realtime"]);
  });
});

describe("custom hosts", () => {
  it("accepts host names, IPv4 and https addresses", () => {
    expect(parseHosts("relay.example.com, https://Other.Example.org/path?q=1 10.0.0.1\nrelay.example.com"))
      .toEqual({ hosts: ["relay.example.com", "other.example.org", "10.0.0.1"], invalid: [] });
    expect(parseHosts("bücher.de").hosts).toEqual(["xn--bcher-kva.de"]);
    expect(parseHosts("").hosts).toEqual([]);
  });

  it("rejects what is not a host name, and more than ten", () => {
    expect(parseHosts("localhost bad_name.com host:8041 -a.com 300.1.1.1 a..b").invalid)
      .toEqual(["localhost", "bad_name.com", "host:8041", "-a.com", "300.1.1.1", "a..b"]);
    const many = Array.from({ length: 12 }, (_, i) => `h${i}.example.com`).join(" ");
    const parsed = parseHosts(many);
    expect(parsed.hosts).toHaveLength(10);
    expect(parsed.invalid).toHaveLength(2);
    expect(isHost("a.b.example.com")).toBe(true);
    expect(isHost("example.123")).toBe(false);
  });
});

describe("offline and sampled totals", () => {
  it("an offline end says no connection", () => {
    const results = createResults(["games"], 4);
    applyEvent(results, { type: "end", stopped: false, offline: true });
    expect(summaryKey(summarize(results))).toBe("summary.offline");
  });

  it("raises the total when sampling tests more than planned", () => {
    const results = createResults(["games"], 1);
    const verdict = { verdict: "ok", reason: "reachable", excluded: false, confidence: "high" };
    applyEvent(results, { type: "service", service: "a", category: "games", planes: [], verdict });
    applyEvent(results, { type: "service", service: "b", category: "games", planes: [], verdict });
    expect(results).toMatchObject({ checked: 2, total: 2 });
  });

  it("detects client_blocked hints across probed services", () => {
    expect(hasClientBlocked(null)).toBe(false);
    const results = createResults(["games"], 1);
    const verdict = { verdict: "blocked", reason: "blocked_here", excluded: false, confidence: "high" };
    applyEvent(results, { type: "service", service: "a", category: "games", planes: [{ plane: "web", outcome: "fail", hint: "fast_fail" }], verdict });
    expect(hasClientBlocked(results)).toBe(false);
    applyEvent(results, { type: "service", service: "b", category: "games", planes: [{ plane: "web", outcome: "fail", hint: "client_blocked" }], verdict });
    expect(hasClientBlocked(results)).toBe(true);
  });

  it("derives country flags and deduplicates location parts", () => {
    expect(countryFlag("VN")).toBe("🇻🇳");
    expect(countryFlag("au")).toBe("🇦🇺");
    expect(countryFlag("")).toBe("");
    expect(countryFlag("USA")).toBe("");
    expect(formatLocation({ city: "Perth", region: "Western Australia", countryName: "Australia", country: "AU" }))
      .toBe("Perth, Western Australia, Australia");
    expect(formatLocation({ city: "Singapore", region: "Singapore", countryName: "Singapore", country: "SG" }))
      .toBe("Singapore");
    expect(formatLocation({ city: "Testville", region: null, country: "US" }))
      .toBe("Testville, US");
    expect(formatLocation(null)).toBe("");
  });
});

describe("results serialization", () => {
  it("round-trips a results object through JSON preserving Maps and metadata", () => {
    const results = createResults(["games", "dev"], 3);
    applyEvent(results, { type: "baseline", r0: 41.5, intercepted: true, udp: "ok", altPorts: "fail", ws: "ok" });
    applyEvent(results, { type: "category", state: state("games", 2, 2, "mostly_blocked", true) });
    applyEvent(results, {
      type: "service",
      service: "steam",
      category: "games",
      planes: [{ plane: "web", host: "store.steampowered.com", outcome: "fail", t_ms: 12 }],
      verdict: { verdict: "blocked", reason: "blocked_here", excluded: false, confidence: "high" },
    });
    applyEvent(results, {
      type: "service",
      service: "custom:example.org",
      category: "custom",
      planes: [],
      verdict: { verdict: "ok", reason: "reachable", excluded: false, confidence: "high" },
    });
    applyEvent(results, { type: "end", stopped: false, offline: false });

    const serialized = serializeResults(results);
    expect(serialized.v).toBe(1);
    expect(Array.isArray(serialized.categories)).toBe(true);
    expect(Array.isArray(serialized.services)).toBe(true);

    const parsed = JSON.parse(JSON.stringify(serialized));
    const restored = deserializeResults(parsed);
    expect(restored.categories).toBeInstanceOf(Map);
    expect(restored.services).toBeInstanceOf(Map);
    expect(restored).toEqual(results);
    expect(restored.categories.get("dev")).toBeNull();

    // Mutating the restored copy does not affect the serialized input.
    restored.custom.push("custom:other.org");
    restored.services.get("steam").planes.push({ plane: "api" });
    expect(parsed.custom).toEqual(["custom:example.org"]);
    expect(parsed.services[0][1].planes).toHaveLength(1);
  });

  it("returns null for invalid inputs", () => {
    expect(serializeResults(null)).toBeNull();
    expect(serializeResults({ categories: [], services: [] })).toBeNull();

    const valid = { v: 1, categories: [], services: [], custom: [], checked: 0, total: 0 };
    const badInputs = [
      null,
      undefined,
      "string",
      42,
      [],
      {},
      { ...valid, v: 2 },
      { ...valid, v: undefined },
      { ...valid, categories: "not-array" },
      { ...valid, services: {} },
      { ...valid, checked: -1 },
      { ...valid, total: Number.NaN },
      { ...valid, custom: [123] },
      { ...valid, categories: [["games"]] },
      { ...valid, categories: [[1, null]] },
      { ...valid, categories: [["games", { label: "bogus", n: 1, k: 0, lo: 0, hi: 1 }]] },
      { ...valid, categories: [["games", { label: "mostly_open", n: "x", k: 0, lo: 0, hi: 1 }]] },
      { ...valid, services: [["steam", null]] },
      { ...valid, services: [["steam", { category: "games", planes: "bad", verdict: { verdict: "ok" } }]] },
      { ...valid, services: [["steam", { category: "games", planes: [], verdict: { verdict: "nope" } }]] },
    ];
    for (const input of badInputs) {
      expect(deserializeResults(input), JSON.stringify(input)).toBeNull();
    }
  });
});
