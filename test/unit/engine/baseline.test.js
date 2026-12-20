import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CANARY, DEFAULT_CONTROLS, measureBaseline, median } from "../../../src/engine/baseline.js";
import { fakeFetch } from "./probe-fakes.js";

const now = () => Date.now();

describe("median", () => {
  it("handles odd, even and empty lists", () => {
    expect(median([300, 100, 200])).toBe(200);
    expect(median([100, 400, 200, 300])).toBe(250);
    expect(median([])).toBeNull();
  });

  it("does not change its input", () => {
    const values = [3, 1, 2];
    median(values);
    expect(values).toEqual([3, 1, 2]);
  });
});

describe("measureBaseline", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("uses four different control hosts by default", () => {
    expect(new Set(DEFAULT_CONTROLS.map((c) => c.host)).size).toBe(4);
    expect(DEFAULT_CONTROLS.every((c) => c.type === "https")).toBe(true);
  });

  it("takes R0 as the median of the passing controls", async () => {
    const delays = { "connectivitycheck.gstatic.com": 100, "www.cloudflare.com": 200, "www.microsoft.com": 300 };
    const fetchImpl = fakeFetch((url) => {
      const host = new URL(url).host;
      return host in delays ? { delay: delays[host], ok: true } : { delay: 20, ok: false };
    });
    const run = measureBaseline(DEFAULT_CONTROLS, { fetchImpl, now });
    await vi.advanceTimersByTimeAsync(1000);
    const result = await run;
    expect(result.status).toBe("ok");
    expect(result.r0).toBe(200);
    expect(result.timeout_ms).toBe(5000);
    expect(result.samples).toHaveLength(4);
    expect(fetchImpl.calls).toHaveLength(4);
    expect(fetchImpl.calls.every((c) => c.at === fetchImpl.calls[0].at)).toBe(true);
    expect(result.samples.find((s) => s.host === "www.apple.com").outcome).toBe("fail");
  });

  it("derives a longer timeout on a slow network", async () => {
    const fetchImpl = fakeFetch([{ delay: 1000, ok: true }]);
    const run = measureBaseline(DEFAULT_CONTROLS, { fetchImpl, now });
    await vi.advanceTimersByTimeAsync(2000);
    const result = await run;
    expect(result.r0).toBe(1000);
    expect(result.timeout_ms).toBe(6000);
  });

  it("reports offline when every control fails", async () => {
    const fetchImpl = fakeFetch([{ delay: 5, ok: false }]);
    const run = measureBaseline(DEFAULT_CONTROLS, { fetchImpl, now });
    await vi.advanceTimersByTimeAsync(100);
    const result = await run;
    expect(result).toMatchObject({ status: "offline", r0: null, timeout_ms: null });
    expect(fetchImpl.calls).toHaveLength(4);
  });

  it("reports offline when every control times out at 12 s", async () => {
    const fetchImpl = fakeFetch([{ delay: Infinity }]);
    const run = measureBaseline(DEFAULT_CONTROLS, { fetchImpl, now });
    await vi.advanceTimersByTimeAsync(12000);
    const result = await run;
    expect(result.status).toBe("offline");
    expect(result.samples.every((s) => s.outcome === "timeout" && s.t_ms === 12000)).toBe(true);
  });

  it("needs four different hosts", async () => {
    const twice = [DEFAULT_CONTROLS[0], DEFAULT_CONTROLS[0], DEFAULT_CONTROLS[1], DEFAULT_CONTROLS[2]];
    await expect(measureBaseline(twice, { fetchImpl: fakeFetch([{ delay: 1, ok: true }]) })).rejects.toThrow(RangeError);
  });

  it("checks the .invalid canary when enabled and marks honest networks unintercepted", async () => {
    const fetchImpl = fakeFetch((url) => (
      new URL(url).hostname === DEFAULT_CANARY.host ? { delay: 10, ok: false } : { delay: 50, ok: true }
    ));
    const run = measureBaseline(DEFAULT_CONTROLS, { fetchImpl, now, canary: true });
    await vi.advanceTimersByTimeAsync(1000);
    const result = await run;
    expect(result).toMatchObject({ status: "ok", r0: 50, intercepted: false });
    expect(fetchImpl.calls.some((c) => new URL(c.url).hostname === DEFAULT_CANARY.host)).toBe(true);
  });

  it("flags intercepted when the canary unexpectedly responds ok", async () => {
    const fetchImpl = fakeFetch([{ delay: 30, ok: true }]);
    const run = measureBaseline(DEFAULT_CONTROLS, { fetchImpl, now, canary: true });
    await vi.advanceTimersByTimeAsync(1000);
    const result = await run;
    expect(result).toMatchObject({ status: "ok", r0: 30, intercepted: true });
  });

  it("skips the canary when all controls fail offline", async () => {
    const fetchImpl = fakeFetch([{ delay: 5, ok: false }]);
    const run = measureBaseline(DEFAULT_CONTROLS, { fetchImpl, now, canary: true });
    await vi.advanceTimersByTimeAsync(100);
    const result = await run;
    expect(result).toMatchObject({ status: "offline", intercepted: false });
    expect(fetchImpl.calls).toHaveLength(4);
  });

  it("supports a custom canaryTarget and bounds slow canary waits", async () => {
    const custom = { host: "canary.invalid", plane: "web", type: "https", path: "/" };
    const fetchImpl = fakeFetch((url) => (
      new URL(url).hostname === custom.host ? { delay: Infinity } : { delay: 40, ok: true }
    ));
    const run = measureBaseline(DEFAULT_CONTROLS, { fetchImpl, now, canary: true, canaryTarget: custom });
    await vi.advanceTimersByTimeAsync(3100);
    const result = await run;
    expect(result).toMatchObject({ status: "ok", intercepted: false });
    expect(fetchImpl.calls.some((c) => new URL(c.url).hostname === custom.host)).toBe(true);
  });
});
