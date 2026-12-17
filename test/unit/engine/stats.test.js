import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { betaCdf, betaInterval, betaQuantile, betaVariance } from "../../../src/engine/stats.js";

const fixtures = JSON.parse(readFileSync(new URL("../../fixtures/beta-quantiles.json", import.meta.url)));

describe("stats", () => {
  it("matches scipy quantiles to 1e-6", () => {
    let worst = 0;
    for (const { a, b, quantiles } of fixtures.cases) {
      fixtures.probabilities.forEach((p, i) => {
        worst = Math.max(worst, Math.abs(betaQuantile(p, a, b) - quantiles[i]));
      });
    }
    expect(worst).toBeLessThan(1e-6);
  });

  it("matches scipy CDF values to 1e-6", () => {
    let worst = 0;
    for (const { a, b, cdf } of fixtures.cases) {
      for (const [x, value] of cdf) worst = Math.max(worst, Math.abs(betaCdf(x, a, b) - value));
    }
    expect(worst).toBeLessThan(1e-6);
  });

  it("gives the 90% interval and edge values", () => {
    const { lo, hi } = betaInterval(7, 1);
    expect(lo).toBeCloseTo(0.05 ** (1 / 7), 9);
    expect(hi).toBeCloseTo(0.95 ** (1 / 7), 9);
    expect(betaInterval(1, 1)).toEqual({ lo: expect.closeTo(0.05, 9), hi: expect.closeTo(0.95, 9) });
    expect(betaCdf(0, 2, 3)).toBe(0);
    expect(betaCdf(1, 2, 3)).toBe(1);
    expect(betaVariance(1, 1)).toBeCloseTo(1 / 12, 12);
  });
});
