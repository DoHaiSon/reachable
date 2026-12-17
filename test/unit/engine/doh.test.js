import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDohState, dohAvailable, isHostname, parseDohJson, resolve } from "../../../src/engine/doh.js";
import { fakeFetch } from "./probe-fakes.js";

const answer = (ip) => ({ Status: 0, Question: [{ name: "x.test.", type: 1 }], Answer: [
  { name: "x.test.", type: 5, data: "cdn.x.test." },
  { name: "cdn.x.test.", type: 1, data: ip },
] });

/**
 * Host part of a fetched address.
 *
 * Parameters
 * ----------
 * call
 *     Entry of fakeFetch().calls.
 *
 * Returns
 * -------
 * The host name the call went to.
 */
const hostOf = (call) => new URL(call.url).host;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("parseDohJson", () => {
  it("keeps only addresses of the asked type", () => {
    expect(parseDohJson(answer("192.0.2.1"))).toEqual({ status: "ok", answers: ["192.0.2.1"] });
  });

  it("reads NXDOMAIN, other DNS errors and bad bodies", () => {
    expect(parseDohJson({ Status: 3 })).toEqual({ status: "nxdomain", answers: [] });
    expect(parseDohJson({ Status: 2 })).toEqual({ status: "error", answers: [] });
    expect(parseDohJson({ hello: 1 })).toBeNull();
    expect(parseDohJson(null)).toBeNull();
  });

  it("accepts Question as an object (AliDNS)", () => {
    expect(parseDohJson({ Status: 0, Question: { name: "x.test.", type: 1 }, Answer: [{ type: 1, data: "192.0.2.7" }] }))
      .toEqual({ status: "ok", answers: ["192.0.2.7"] });
  });
});

describe("resolve", () => {
  it("asks Cloudflare first, with the dns-json header", async () => {
    const fetchImpl = fakeFetch([{ delay: 30, ok: true, body: answer("192.0.2.1") }]);
    const run = resolve("x.test", { fetchImpl });
    await vi.advanceTimersByTimeAsync(50);
    expect(await run).toEqual({ status: "ok", answers: ["192.0.2.1"], source: "cloudflare" });
    expect(hostOf(fetchImpl.calls[0])).toBe("cloudflare-dns.com");
    expect(fetchImpl.calls[0].init.headers).toEqual({ accept: "application/dns-json" });
    expect(fetchImpl.calls[0].init).toMatchObject({ mode: "cors", credentials: "omit" });
  });

  it("falls back Cloudflare, Google, AliDNS in that order", async () => {
    const fetchImpl = fakeFetch((url, index) => (index < 2 ? { delay: 5, ok: false } : { delay: 5, ok: true, body: answer("192.0.2.9") }));
    const run = resolve("x.test", { fetchImpl });
    await vi.advanceTimersByTimeAsync(50);
    const result = await run;
    expect(fetchImpl.calls.map(hostOf)).toEqual(["cloudflare-dns.com", "dns.google", "dns.alidns.com"]);
    expect(new URL(fetchImpl.calls[2].url).searchParams.get("type")).toBe("1");
    expect(result).toEqual({ status: "ok", answers: ["192.0.2.9"], source: "alidns" });
  });

  it("moves on after an HTTP error, a bad body or a timeout", async () => {
    const steps = [{ delay: 5, ok: true, status: 500, body: {} }, { delay: 5, ok: true, body: "not json at all" }, { delay: Infinity }];
    const fetchImpl = fakeFetch(steps);
    const run = resolve("x.test", { fetchImpl, timeoutMs: 2000 });
    await vi.advanceTimersByTimeAsync(3000);
    expect(await run).toEqual({ status: "unavailable", answers: [], source: null });
    expect(fetchImpl.calls).toHaveLength(3);
  });

  it("stops at NXDOMAIN from the first source", async () => {
    const fetchImpl = fakeFetch([{ delay: 5, ok: true, body: { Status: 3 } }]);
    const run = resolve("gone.test", { fetchImpl });
    await vi.advanceTimersByTimeAsync(10);
    expect(await run).toEqual({ status: "nxdomain", answers: [], source: "cloudflare" });
    expect(fetchImpl.calls).toHaveLength(1);
  });

  it("tries the next source after SERVFAIL and reports error if none resolves", async () => {
    const fetchImpl = fakeFetch([{ delay: 5, ok: true, body: { Status: 2 } }, { delay: 5, ok: true, body: answer("192.0.2.3") }]);
    let run = resolve("x.test", { fetchImpl });
    await vi.advanceTimersByTimeAsync(20);
    expect(await run).toEqual({ status: "ok", answers: ["192.0.2.3"], source: "google" });

    const allFail = fakeFetch([{ delay: 5, ok: true, body: { Status: 2 } }]);
    run = resolve("x.test", { fetchImpl: allFail });
    await vi.advanceTimersByTimeAsync(20);
    expect(await run).toEqual({ status: "error", answers: [], source: "cloudflare" });
  });

  it("turns itself off after every source failed twice", async () => {
    const state = createDohState();
    const fetchImpl = fakeFetch([{ delay: 5, ok: false }]);
    for (let i = 0; i < 2; i += 1) {
      const run = resolve("x.test", { fetchImpl, state });
      await vi.advanceTimersByTimeAsync(20);
      expect((await run).status).toBe("unavailable");
    }
    expect(dohAvailable(state)).toBe(false);
    const calls = fetchImpl.calls.length;
    expect(await resolve("y.test", { fetchImpl, state })).toEqual({ status: "unavailable", answers: [], source: null });
    expect(fetchImpl.calls.length).toBe(calls);
  });

  it("skips a dropped source but keeps the others", async () => {
    const state = createDohState();
    state.failures.cloudflare = 2;
    const fetchImpl = fakeFetch([{ delay: 5, ok: true, body: answer("192.0.2.4") }]);
    const run = resolve("x.test", { fetchImpl, state });
    await vi.advanceTimersByTimeAsync(10);
    expect((await run).source).toBe("google");
    expect(dohAvailable(state)).toBe(true);
  });

  it("rejects a name that is not a host name without any request", async () => {
    const fetchImpl = fakeFetch([{ delay: 1, ok: true, body: answer("192.0.2.1") }]);
    expect(isHostname("x.test")).toBe(true);
    expect(isHostname("bad name/x")).toBe(false);
    expect(await resolve("bad name/x", { fetchImpl })).toEqual({ status: "error", answers: [], source: null });
    expect(fetchImpl.calls).toHaveLength(0);
  });

  it("asks for AAAA when told to", async () => {
    const fetchImpl = fakeFetch([{ delay: 1, ok: true, body: { Status: 0, Answer: [{ type: 28, data: "2001:db8::1" }, { type: 1, data: "192.0.2.1" }] } }]);
    const run = resolve("x.test", { fetchImpl, type: "AAAA" });
    await vi.advanceTimersByTimeAsync(5);
    expect((await run).answers).toEqual(["2001:db8::1"]);
    expect(new URL(fetchImpl.calls[0].url).searchParams.get("type")).toBe("AAAA");
  });

  it("stops with AbortError when the run is stopped", async () => {
    const controller = new AbortController();
    const fetchImpl = fakeFetch([{ delay: Infinity }]);
    const run = resolve("x.test", { fetchImpl, signal: controller.signal });
    const check = expect(run).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(10);
    controller.abort();
    await check;
  });
});
