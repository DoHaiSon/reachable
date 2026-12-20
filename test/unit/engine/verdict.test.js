import { describe, expect, it } from "vitest";
import {
  REASONS, browserOutcome, dohOutcome, planeOutcome, runnerReference, serviceVerdict,
} from "../../../src/engine/verdict.js";

/**
 * Fake ProbeResult.
 *
 * Parameters
 * ----------
 * host
 *     Host name.
 * outcome
 *     ``ok``, ``fail`` or ``timeout``.
 * plane
 *     Plane name.
 *
 * Returns
 * -------
 * ProbeResult object.
 */
function probe(host, outcome, plane = "web") {
  return { host, plane, type: "https", outcome, t_ms: 100, attempt: 1, started_at: 0, hint: null };
}

const OK = { web: [probe("www.example.com", "ok")] };
const FAIL = { web: [probe("www.example.com", "fail")] };
const R_OK = { outcome: "ok" };
const R_FAIL = { outcome: "fail" };
const D_OK = { status: "ok", answers: ["192.0.2.1"], source: "cloudflare" };
const D_NX = { status: "nxdomain", answers: [], source: "cloudflare" };
const D_FAIL = { status: "unavailable", answers: [], source: null };

describe("plan 8.2 decision table", () => {
  // [name, planes, r, d, verdict, reason, excluded, confidence]
  const rows = [
    ["B ok, R any, D any", OK, R_FAIL, D_NX, "ok", "runner_blocked", false, "high"],
    ["B ok, R ok", OK, R_OK, D_OK, "ok", "reachable", false, "high"],
    ["B ok, R unknown", OK, null, null, "ok", "reachable", false, "high"],
    ["B fail, R ok, D ok", FAIL, R_OK, D_OK, "blocked", "blocked_here", false, "high"],
    ["B fail, R ok, D fail", FAIL, R_OK, D_FAIL, "blocked", "blocked_here_doh_failed", false, "high"],
    ["B fail, R ok, D error", FAIL, R_OK, { status: "error", answers: [] }, "blocked", "blocked_here_doh_failed", false, "high"],
    ["B fail, R ok, D not run", FAIL, R_OK, null, "blocked", "blocked_here_doh_failed", false, "high"],
    ["B fail, R ok, D NXDOMAIN", FAIL, R_OK, D_NX, "blocked", "blocked_here_doh_failed", false, "low"],
    ["B fail, R fail, D NXDOMAIN", FAIL, R_FAIL, D_NX, "unknown", "domain_gone", true, "high"],
    ["B fail, R fail, D ok", FAIL, R_FAIL, D_OK, "unknown", "service_down", true, "high"],
    ["B fail, R fail, D fail", FAIL, R_FAIL, D_FAIL, "unknown", "service_down", true, "low"],
    ["B fail, R unknown", FAIL, null, D_OK, "blocked", "blocked_no_reference", false, "low"],
    ["B fail, R unknown, D NXDOMAIN", FAIL, null, D_NX, "unknown", "domain_not_found", true, "low"],
    ["nothing measured", {}, R_OK, D_OK, "unknown", "not_tested", false, "low"],
  ];
  it.each(rows)("%s", (name, planes, r, d, verdict, reason, excluded, confidence) => {
    expect(serviceVerdict({ planes, r, d, snapshotAgeDays: 1, geoRestricted: null }))
      .toEqual({ verdict, reason, excluded, confidence });
  });

  it("uses only reasons from REASONS", () => {
    for (const [, planes, r, d] of rows) {
      expect(REASONS).toContain(serviceVerdict({ planes, r, d, snapshotAgeDays: 0 }).reason);
    }
  });

  it("never claims local DNS tampering", () => {
    expect(REASONS.some((reason) => /dns|tamper|poison/.test(reason))).toBe(false);
  });
});

describe("snapshot age", () => {
  it.each([
    [0, "blocked_here"],
    [3, "blocked_here"],
    [3.01, "blocked_no_reference"],
    [10, "blocked_no_reference"],
    [null, "blocked_no_reference"],
    [-1, "blocked_no_reference"],
  ])("age %s days gives %s", (age, reason) => {
    expect(serviceVerdict({ planes: FAIL, r: R_OK, d: D_OK, snapshotAgeDays: age }).reason).toBe(reason);
  });

  it("a stale failing runner does not exclude the service", () => {
    const verdict = serviceVerdict({ planes: FAIL, r: R_FAIL, d: D_OK, snapshotAgeDays: 4 });
    expect(verdict.excluded).toBe(false);
    expect(verdict.verdict).toBe("blocked");
  });

  it("runnerReference rejects missing or odd entries", () => {
    expect(runnerReference(null, 0, null)).toBe("unknown");
    expect(runnerReference({ outcome: "maybe" }, 0, null)).toBe("unknown");
    expect(runnerReference(R_OK, 0, "VN")).toBe("unknown");
    expect(runnerReference(R_FAIL, 2, null)).toBe("fail");
  });
});

describe("geo restricted services (DECISIONS 6)", () => {
  const webFail = { web: [probe("vneid.gov.vn", "fail")], auth: [probe("sso.vneid.gov.vn", "ok", "auth")] };
  const authFail = { web: [probe("vneid.gov.vn", "ok")], auth: [probe("sso.vneid.gov.vn", "fail", "auth")] };
  const allFail = { web: [probe("vneid.gov.vn", "fail")], auth: [probe("sso.vneid.gov.vn", "timeout", "auth")] };
  const webOnlyFail = { web: [probe("vneid.gov.vn", "fail")] };

  it("a failing runner never excludes the service", () => {
    const verdict = serviceVerdict({ planes: allFail, r: R_FAIL, d: D_OK, snapshotAgeDays: 0, geoRestricted: "VN" });
    expect(verdict).toEqual({ verdict: "blocked", reason: "geo_ip_blocked", excluded: false, confidence: "high" });
  });

  it("a reachable runner is not used either", () => {
    const verdict = serviceVerdict({ planes: webOnlyFail, r: R_OK, d: D_OK, snapshotAgeDays: 0, geoRestricted: "VN" });
    expect(verdict).toEqual({ verdict: "blocked", reason: "geo_ip_blocked", excluded: false, confidence: "low" });
  });

  it("login host failing gives high confidence", () => {
    expect(serviceVerdict({ planes: authFail, geoRestricted: "VN" }))
      .toEqual({ verdict: "partial", reason: "geo_ip_blocked", excluded: false, confidence: "high" });
  });

  it("web failing while login works is an ordinary partial", () => {
    expect(serviceVerdict({ planes: webFail, geoRestricted: "VN" }).reason).toBe("some_planes_fail");
  });
});

describe("plane mix", () => {
  it("planeOutcome", () => {
    expect(planeOutcome([])).toBe("unknown");
    expect(planeOutcome([probe("a", "ok"), probe("b", "ok")])).toBe("ok");
    expect(planeOutcome([probe("a", "fail"), probe("b", "timeout")])).toBe("fail");
    expect(planeOutcome([probe("a", "ok"), probe("b", "fail")])).toBe("partial");
    // A host is reachable when any of its attempts was.
    expect(planeOutcome([probe("a", "fail"), probe("a", "ok")])).toBe("ok");
  });

  it("browserOutcome", () => {
    expect(browserOutcome({ web: [probe("a", "ok")], api: [probe("b", "ok", "api")] }).outcome).toBe("ok");
    expect(browserOutcome({ web: [probe("a", "ok")], api: [probe("b", "fail", "api")] }).outcome).toBe("partial");
    expect(browserOutcome({ web: [probe("a", "fail")], api: [] }).outcome).toBe("fail");
    expect(browserOutcome(undefined).outcome).toBe("unknown");
  });

  it("partial verdict, confidence from the runner", () => {
    const planes = { web: [probe("a", "ok")], realtime: [{ ...probe("b", "fail", "realtime"), type: "ws" }] };
    expect(serviceVerdict({ planes, r: R_OK, d: D_OK, snapshotAgeDays: 1 }))
      .toEqual({ verdict: "partial", reason: "some_planes_fail", excluded: false, confidence: "high" });
    expect(serviceVerdict({ planes }).confidence).toBe("low");
  });

  it("hints never change a verdict", () => {
    const hinted = { web: [{ ...probe("a", "timeout"), hint: "dns_silent" }] };
    expect(serviceVerdict({ planes: hinted, r: R_OK, d: D_OK, snapshotAgeDays: 0 }))
      .toEqual(serviceVerdict({ planes: FAIL, r: R_OK, d: D_OK, snapshotAgeDays: 0 }));
  });
});

describe("DoH combination", () => {
  it.each([
    [null, "unknown"],
    [D_OK, "ok"],
    [D_NX, "nxdomain"],
    [D_FAIL, "fail"],
    [[D_NX, D_NX], "nxdomain"],
    [[D_FAIL, D_OK], "ok"],
    [[D_NX, D_OK], "ok"],
    [[D_FAIL, D_NX], "nxdomain"],
    [[], "unknown"],
  ])("%j gives %s", (d, expected) => {
    expect(dohOutcome(d)).toBe(expected);
  });
});

describe("client_blocked verdicts", () => {
  const cb = (host, plane = "web") => ({ ...probe(host, "fail", plane), hint: "client_blocked" });

  it("returns unknown and excluded when every probe is client_blocked", () => {
    const planes = { web: [cb("www.facebook.com")], data: [cb("static.xx.fbcdn.net", "data")] };
    expect(serviceVerdict({ planes, r: R_OK, d: D_OK, snapshotAgeDays: 0 }))
      .toEqual({ verdict: "unknown", reason: "client_blocked", excluded: true, confidence: "low" });
    expect(serviceVerdict({ planes, r: R_FAIL, d: D_NX, snapshotAgeDays: 0, geoRestricted: "VN" }))
      .toEqual({ verdict: "unknown", reason: "client_blocked", excluded: true, confidence: "low" });
  });

  it("returns likely_ok when partial and every failing probe is client_blocked", () => {
    const planes = { web: [cb("www.facebook.com")], data: [probe("static.xx.fbcdn.net", "ok", "data")] };
    expect(serviceVerdict({ planes, r: R_OK, d: D_OK, snapshotAgeDays: 0 }))
      .toEqual({ verdict: "likely_ok", reason: "client_blocked", excluded: false, confidence: "low" });
    const geoPlanes = { web: [probe("vneid.gov.vn", "ok")], auth: [cb("sso.dancuquocgia.gov.vn", "auth")] };
    expect(serviceVerdict({ planes: geoPlanes, geoRestricted: "VN" }))
      .toEqual({ verdict: "likely_ok", reason: "client_blocked", excluded: false, confidence: "low" });
  });

  it("keeps network verdicts when any failing probe is not client_blocked", () => {
    const allFailMixed = { web: [cb("a.example")], data: [{ ...probe("b.example", "fail", "data"), hint: "fast_fail" }] };
    expect(serviceVerdict({ planes: allFailMixed, r: R_OK, d: D_OK, snapshotAgeDays: 0 }))
      .toEqual({ verdict: "blocked", reason: "blocked_here", excluded: false, confidence: "high" });
    const partialMixed = {
      web: [probe("a.example", "ok")],
      api: [cb("b.example", "api")],
      data: [{ ...probe("c.example", "timeout", "data"), hint: "silent_drop" }],
    };
    expect(serviceVerdict({ planes: partialMixed, r: R_OK, d: D_OK, snapshotAgeDays: 0 }))
      .toEqual({ verdict: "partial", reason: "some_planes_fail", excluded: false, confidence: "high" });
  });
});

describe("regionRejected, altPortsBlocked, udpBlocked and wsBlocked verdicts", () => {
  it("lists provider_rejects, udp_blocked, alt_ports_blocked and ws_blocked in REASONS", () => {
    expect(REASONS).toContain("provider_rejects");
    expect(REASONS).toContain("udp_blocked");
    expect(REASONS).toContain("alt_ports_blocked");
    expect(REASONS).toContain("ws_blocked");
  });

  it("returns provider_rejects when ok or partial and regionRejected is true", () => {
    expect(serviceVerdict({ planes: OK, regionRejected: true }))
      .toEqual({ verdict: "provider_rejects", reason: "provider_rejects", excluded: false, confidence: "high" });
    const partial = { web: [probe("chatgpt.com", "ok")], api: [probe("api.openai.com", "fail", "api")] };
    expect(serviceVerdict({ planes: partial, regionRejected: true }))
      .toEqual({ verdict: "provider_rejects", reason: "provider_rejects", excluded: false, confidence: "high" });
    const clientPartial = {
      web: [probe("chatgpt.com", "ok")],
      data: [{ ...probe("cdn.openai.com", "fail", "data"), hint: "client_blocked" }],
    };
    expect(serviceVerdict({ planes: clientPartial, regionRejected: true }))
      .toEqual({ verdict: "provider_rejects", reason: "provider_rejects", excluded: false, confidence: "high" });
    expect(serviceVerdict({ planes: OK, regionRejected: true, udpBlocked: true, altPortsBlocked: true, wsBlocked: true }))
      .toEqual({ verdict: "provider_rejects", reason: "provider_rejects", excluded: false, confidence: "high" });
  });

  it("does not turn a full failure into provider_rejects", () => {
    expect(serviceVerdict({ planes: FAIL, r: R_OK, d: D_OK, snapshotAgeDays: 0, regionRejected: true }))
      .toEqual({ verdict: "blocked", reason: "blocked_here", excluded: false, confidence: "high" });
  });

  it("returns partial alt_ports_blocked before udp_blocked and ws_blocked when browser is ok", () => {
    expect(serviceVerdict({ planes: OK, altPortsBlocked: true }))
      .toEqual({ verdict: "partial", reason: "alt_ports_blocked", excluded: false, confidence: "high" });
    expect(serviceVerdict({ planes: OK, altPortsBlocked: true, udpBlocked: true, wsBlocked: true }))
      .toEqual({ verdict: "partial", reason: "alt_ports_blocked", excluded: false, confidence: "high" });
    expect(serviceVerdict({ planes: FAIL, altPortsBlocked: true }))
      .toEqual({ verdict: "blocked", reason: "blocked_no_reference", excluded: false, confidence: "low" });
  });

  it("returns partial udp_blocked before ws_blocked when browser is ok", () => {
    expect(serviceVerdict({ planes: OK, udpBlocked: true }))
      .toEqual({ verdict: "partial", reason: "udp_blocked", excluded: false, confidence: "high" });
    expect(serviceVerdict({ planes: OK, udpBlocked: true, wsBlocked: true }))
      .toEqual({ verdict: "partial", reason: "udp_blocked", excluded: false, confidence: "high" });
    expect(serviceVerdict({ planes: FAIL, udpBlocked: true }))
      .toEqual({ verdict: "blocked", reason: "blocked_no_reference", excluded: false, confidence: "low" });
  });

  it("returns partial ws_blocked when browser is ok and wsBlocked is true", () => {
    expect(serviceVerdict({ planes: OK, wsBlocked: true }))
      .toEqual({ verdict: "partial", reason: "ws_blocked", excluded: false, confidence: "high" });
    expect(serviceVerdict({ planes: FAIL, wsBlocked: true }))
      .toEqual({ verdict: "blocked", reason: "blocked_no_reference", excluded: false, confidence: "low" });
  });
});

