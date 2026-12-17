import { describe, expect, it } from "vitest";
import {
  CAPABILITY_REASONS, MANUAL, NO, PROVIDER_REJECTS, UNKNOWN, YES,
  all3, and3, capabilityVerdict, evaluateFormula, or3, probeStepValue,
} from "../../../src/engine/capability.js";

/**
 * Fake ProbeResult.
 *
 * Parameters
 * ----------
 * host
 *     Host name.
 * outcome
 *     ``ok``, ``fail`` or ``timeout``.
 *
 * Returns
 * -------
 * ProbeResult object.
 */
function probe(host, outcome) {
  return { host, plane: "web", type: "https", outcome, t_ms: 100, attempt: 1, started_at: 0, hint: null };
}

const T = YES;
const F = NO;
const U = UNKNOWN;

describe("Kleene truth tables", () => {
  it.each([
    [T, T, T], [T, U, U], [T, F, F],
    [U, T, U], [U, U, U], [U, F, F],
    [F, T, F], [F, U, F], [F, F, F],
  ])("%s AND %s = %s", (a, b, expected) => {
    expect(and3(a, b)).toBe(expected);
  });

  it.each([
    [T, T, T], [T, U, T], [T, F, T],
    [U, T, T], [U, U, U], [U, F, U],
    [F, T, T], [F, U, U], [F, F, F],
  ])("%s OR %s = %s", (a, b, expected) => {
    expect(or3(a, b)).toBe(expected);
  });

  it("AND over a list", () => {
    expect(all3([])).toBe(T);
    expect(all3([T, T, T])).toBe(T);
    expect(all3([T, U, T])).toBe(U);
    expect(all3([U, F, U])).toBe(F);
  });
});

describe("formula", () => {
  const values = { a: T, b: F, c: U };
  const valueOf = (id) => values[id];

  it.each([
    ["a", T],
    ["a AND b", F],
    ["a AND c", U],
    ["b OR c", U],
    ["b OR a", T],
    ["b AND c OR a", T],
    ["b AND (c OR a)", F],
    ["(a)", T],
  ])("%s = %s", (formula, expected) => {
    expect(evaluateFormula(formula, valueOf).value).toBe(expected);
  });

  it("lists the ids it names", () => {
    expect(evaluateFormula("a AND (b OR c)", valueOf).ids).toEqual(["a", "b", "c"]);
  });

  it.each(["", "a AND", "(a", "a b", "AND a", "a )"])("rejects %j", (formula) => {
    expect(() => evaluateFormula(formula, valueOf)).toThrow();
  });
});

describe("probe steps", () => {
  const step = { id: "web", type: "https", hosts: ["a.test", "b.test"] };

  it.each([
    [[probe("a.test", "ok"), probe("b.test", "ok")], T],
    [[probe("a.test", "fail"), probe("b.test", "timeout")], F],
    [[probe("a.test", "ok"), probe("b.test", "fail")], U],
    [[probe("a.test", "ok")], U],
    [[probe("a.test", "fail"), probe("a.test", "ok"), probe("b.test", "ok")], T],
  ])("need all: %#", (results, expected) => {
    expect(probeStepValue(step, results)).toBe(expected);
  });

  it.each([
    [[probe("a.test", "fail"), probe("b.test", "ok")], T],
    [[probe("a.test", "fail"), probe("b.test", "fail")], F],
    [[probe("a.test", "fail")], U],
  ])("need any: %#", (results, expected) => {
    expect(probeStepValue({ ...step, need: "any" }, results)).toBe(expected);
  });

  it("no hosts is unknown", () => {
    expect(probeStepValue({ id: "x", type: "https", hosts: [] }, [])).toBe(U);
  });
});

describe("capability verdicts (plan 9.1)", () => {
  const netflix = {
    id: "netflix_watch",
    service: "netflix",
    steps: [
      { id: "web", type: "https", hosts: ["www.netflix.com"] },
      { id: "api", type: "https", hosts: ["api-global.netflix.com"] },
      { id: "cdn", type: "discover", hosts: [] },
      { id: "drm", type: MANUAL },
    ],
    formula: "web AND api AND cdn AND drm",
  };
  const up = [probe("www.netflix.com", "ok"), probe("api-global.netflix.com", "ok")];

  it("yes with an unmeasurable step is likely_ok, never ok", () => {
    const verdict = capabilityVerdict(netflix, { results: up, stepValues: { cdn: YES } });
    expect(verdict.verdict).toBe("likely_ok");
    expect(verdict.confidence).toBe("low");
    expect(verdict.steps.drm).toBe(MANUAL);
  });

  it("every step measured yes is ok", () => {
    const noDrm = { ...netflix, steps: netflix.steps.slice(0, 3), formula: "web AND api AND cdn" };
    expect(capabilityVerdict(noDrm, { results: up, stepValues: { cdn: YES } }).verdict).toBe("ok");
  });

  it("an unknown step is unknown", () => {
    expect(capabilityVerdict(netflix, { results: up }).verdict).toBe("unknown");
  });

  it("one failing step is blocked even with unknown steps", () => {
    const results = [probe("www.netflix.com", "ok"), probe("api-global.netflix.com", "fail")];
    expect(capabilityVerdict(netflix, { results })).toMatchObject({
      verdict: "blocked", reason: "step_blocked", excluded: false, confidence: "high",
    });
  });

  it("without a formula every step is joined with AND", () => {
    const capability = { id: "x", steps: netflix.steps.slice(0, 2) };
    expect(capabilityVerdict(capability, { results: up }).verdict).toBe("ok");
    expect(capabilityVerdict(capability, { results: [probe("www.netflix.com", "fail")] }).verdict).toBe("blocked");
  });

  it("no steps is not tested", () => {
    expect(capabilityVerdict({ id: "x", steps: [] }).verdict).toBe("unknown");
  });

  it("uses only reasons from CAPABILITY_REASONS", () => {
    for (const input of [{ results: up }, { results: up, stepValues: { cdn: YES } }, { results: [] }]) {
      expect(CAPABILITY_REASONS).toContain(capabilityVerdict(netflix, input).reason);
    }
  });
});

describe("provider rejects is not blocked (plan 9.3)", () => {
  const chat = {
    id: "openai_chat",
    steps: [
      { id: "web", type: "https", hosts: ["chatgpt.com"] },
      { id: "region", type: "region" },
    ],
    formula: "web AND region",
  };

  it("region refusal alone is provider_rejects", () => {
    const verdict = capabilityVerdict(chat, {
      results: [probe("chatgpt.com", "ok")], stepValues: { region: PROVIDER_REJECTS },
    });
    expect(verdict).toMatchObject({ verdict: "provider_rejects", reason: "provider_rejects" });
  });

  it("a network block wins over a region refusal", () => {
    const verdict = capabilityVerdict(chat, {
      results: [probe("chatgpt.com", "fail")], stepValues: { region: PROVIDER_REJECTS },
    });
    expect(verdict.verdict).toBe("blocked");
  });

  it("region refusal with an unknown network step is provider_rejects", () => {
    const verdict = capabilityVerdict(chat, { results: [], stepValues: { region: PROVIDER_REJECTS } });
    expect(verdict.verdict).toBe("provider_rejects");
  });
});

describe("vneid_login (DECISIONS 6)", () => {
  const vneid = {
    id: "vneid_login",
    service: "vneid",
    steps: [
      { id: "web", type: "https", hosts: ["vneid.gov.vn"], context: true },
      { id: "auth", type: "https", hosts: ["sso.vneid.gov.vn"] },
    ],
    formula: "auth",
  };

  it("login works while the web page fails: ok, web is context", () => {
    const verdict = capabilityVerdict(vneid, {
      results: [probe("vneid.gov.vn", "fail"), probe("sso.vneid.gov.vn", "ok")], geoRestricted: "VN",
    });
    expect(verdict.verdict).toBe("ok");
    expect(verdict.steps.web).toBe(NO);
  });

  it("login host fails: may be blocked for this IP, high confidence", () => {
    const verdict = capabilityVerdict(vneid, {
      results: [probe("vneid.gov.vn", "ok"), probe("sso.vneid.gov.vn", "timeout")], geoRestricted: "VN",
    });
    expect(verdict).toMatchObject({ verdict: "blocked", reason: "geo_ip_blocked", confidence: "high" });
  });

  it("login not measured: unknown even when the web page fails", () => {
    const verdict = capabilityVerdict(vneid, { results: [probe("vneid.gov.vn", "fail")], geoRestricted: "VN" });
    expect(verdict.verdict).toBe("unknown");
  });

  it("without a formula, context steps are left out", () => {
    const noFormula = { ...vneid, formula: undefined };
    const verdict = capabilityVerdict(noFormula, {
      results: [probe("vneid.gov.vn", "fail"), probe("sso.vneid.gov.vn", "ok")], geoRestricted: "VN",
    });
    expect(verdict.verdict).toBe("ok");
  });

  it("a geo service blocked by a non-login step has low confidence", () => {
    const capability = {
      id: "x", steps: [{ id: "data", type: "https", hosts: ["data.test"] }], formula: "data",
    };
    const verdict = capabilityVerdict(capability, { results: [probe("data.test", "fail")], geoRestricted: "VN" });
    expect(verdict).toMatchObject({ verdict: "blocked", reason: "geo_ip_blocked", confidence: "low" });
  });
});
