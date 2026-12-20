import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ALT_PORT_URLS, WS_BASELINE_URLS, buildHttpsStrategies, isSrflx, probeAltPorts, probeHost, probeUdp, probeUrl,
  probeWsBaseline,
} from "../../../src/engine/probe.js";
import { fakeFetch, fakePeerConnection, fakeWebSocket } from "./probe-fakes.js";

const now = () => Date.now();
const web = { host: "www.example.com", plane: "web", type: "https" };

/**
 * Run a probe promise while advancing fake time.
 *
 * Parameters
 * ----------
 * promise
 *     The probe promise.
 * ms
 *     Fake milliseconds to advance.
 *
 * Returns
 * -------
 * The settled value of the promise.
 */
async function settle(promise, ms) {
  await vi.advanceTimersByTimeAsync(ms);
  return promise;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("probeUrl", () => {
  it("defaults to /favicon.ico over https without a random query", () => {
    const url = new URL(probeUrl(web, () => 0.123456));
    expect(url.protocol).toBe("https:");
    expect(url.pathname).toBe("/favicon.ico");
    expect(url.search).toBe("");
  });

  it("supports an explicit path override and optional cache-busting", () => {
    expect(probeUrl(web, () => 0.123456, { path: "/robots.txt" })).toBe("https://www.example.com/robots.txt");
    const busted = new URL(probeUrl(web, () => 0.123456, { bust: true }));
    expect(busted.searchParams.get("r")).toBeTruthy();
  });

  it("keeps a custom path and its query without adding r", () => {
    const url = new URL(probeUrl({ ...web, path: "/generate_204?x=1" }));
    expect(url.pathname).toBe("/generate_204");
    expect(url.searchParams.get("x")).toBe("1");
    expect(url.searchParams.get("r")).toBeNull();
  });

  it("uses wss for WebSocket targets with a fresh query each time", () => {
    const ws = { host: "ws.example.com", type: "ws" };
    expect(probeUrl(ws)).toMatch(/^wss:\/\/ws\.example\.com\/\?r=/);
    expect(probeUrl(ws)).not.toBe(probeUrl(ws));
  });

  it("supports custom port and omits r for explicit WebSocket paths", () => {
    expect(probeUrl({ host: "stream.example.com", type: "ws", port: 9443, path: "/ws" })).toBe("wss://stream.example.com:9443/ws");
    expect(probeUrl({ host: "api.example.com", type: "ws", path: "/apiws" })).toBe("wss://api.example.com/apiws");
    expect(probeUrl({ host: "chat.example.com", type: "ws", path: "/" })).toBe("wss://chat.example.com/");
    expect(probeUrl({ host: "alt.example.com", type: "https", port: 8443 })).toBe("https://alt.example.com:8443/favicon.ico");
  });
});

describe("buildHttpsStrategies", () => {
  it("orders default path fallbacks with HEAD and cors without redirect manual", () => {
    const strategies = buildHttpsStrategies(web);
    expect(strategies).toEqual([
      { path: "/favicon.ico", method: "GET", mode: "no-cors" },
      { path: "/robots.txt", method: "GET", mode: "no-cors" },
      { path: "/favicon.ico", method: "HEAD", mode: "no-cors" },
      { path: "/", method: "GET", mode: "no-cors" },
      { path: "/favicon.ico", method: "GET", mode: "cors" },
    ]);
  });

  it("deduplicates paths when target specifies an explicit path", () => {
    expect(buildHttpsStrategies({ ...web, path: "/api-2.0/" })).toEqual([
      { path: "/api-2.0/", method: "GET", mode: "no-cors" },
      { path: "/favicon.ico", method: "GET", mode: "no-cors" },
      { path: "/api-2.0/", method: "HEAD", mode: "no-cors" },
      { path: "/robots.txt", method: "GET", mode: "no-cors" },
      { path: "/api-2.0/", method: "GET", mode: "cors" },
    ]);
    expect(buildHttpsStrategies({ ...web, path: "/robots.txt" })).toEqual([
      { path: "/robots.txt", method: "GET", mode: "no-cors" },
      { path: "/favicon.ico", method: "GET", mode: "no-cors" },
      { path: "/robots.txt", method: "HEAD", mode: "no-cors" },
      { path: "/", method: "GET", mode: "no-cors" },
      { path: "/robots.txt", method: "GET", mode: "cors" },
    ]);
  });

  it("returns only the initial GET no-cors strategy when retry is false", () => {
    expect(buildHttpsStrategies({ ...web, path: "/robots.txt" }, false)).toEqual([
      { path: "/robots.txt", method: "GET", mode: "no-cors" },
    ]);
  });
});

describe("probeHost over https", () => {
  it("passes on any response, with the probe fetch options", async () => {
    const fetchImpl = fakeFetch([{ delay: 120, ok: true }]);
    const result = await settle(probeHost(web, { fetchImpl, now, timeoutMs: 3000 }), 200);
    expect(result).toMatchObject({ host: "www.example.com", plane: "web", type: "https", outcome: "ok", t_ms: 120, attempt: 1, hint: null });
    expect(Number.isFinite(result.started_at)).toBe(true);
    expect(fetchImpl.calls[0].url).toBe("https://www.example.com/favicon.ico");
    expect(fetchImpl.calls[0].init).toMatchObject({ method: "GET", mode: "no-cors", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" });
    expect(fetchImpl.calls[0].init.redirect).toBeUndefined();
  });

  it("retries a default path failure with /robots.txt after 120 ms", async () => {
    const fetchImpl = fakeFetch([{ delay: 50, ok: false }, { delay: 80, ok: true }]);
    const result = await settle(probeHost(web, { fetchImpl, now, timeoutMs: 3000 }), 1000);
    expect(result).toMatchObject({ outcome: "ok", attempt: 2, t_ms: 80, hint: null });
    expect(fetchImpl.calls).toHaveLength(2);
    expect(fetchImpl.calls[0].url).toBe("https://www.example.com/favicon.ico");
    expect(fetchImpl.calls[1].url).toBe("https://www.example.com/robots.txt");
    expect(fetchImpl.calls[1].at - fetchImpl.calls[0].at).toBe(170);
  });

  it("recovers with HEAD no-cors on the base path at attempt 3", async () => {
    const fetchImpl = fakeFetch([
      { delay: 20, ok: false },
      { delay: 30, ok: false },
      { delay: 40, ok: true },
    ]);
    const result = await settle(probeHost(web, { fetchImpl, now, timeoutMs: 3000 }), 1500);
    expect(result).toMatchObject({ outcome: "ok", attempt: 3, t_ms: 40, hint: null });
    expect(fetchImpl.calls.map((c) => [c.url, c.init.method, c.init.mode])).toEqual([
      ["https://www.example.com/favicon.ico", "GET", "no-cors"],
      ["https://www.example.com/robots.txt", "GET", "no-cors"],
      ["https://www.example.com/favicon.ico", "HEAD", "no-cors"],
    ]);
  });

  it("falls back to / when earlier default strategies fail", async () => {
    const fetchImpl = fakeFetch([
      { delay: 20, ok: false },
      { delay: 20, ok: false },
      { delay: 20, ok: false },
      { delay: 40, ok: true },
    ]);
    const result = await settle(probeHost(web, { fetchImpl, now, timeoutMs: 3000 }), 2000);
    expect(result).toMatchObject({ outcome: "ok", attempt: 4, t_ms: 40, hint: null });
    expect(fetchImpl.calls.map((c) => [c.url, c.init.method, c.init.mode])).toEqual([
      ["https://www.example.com/favicon.ico", "GET", "no-cors"],
      ["https://www.example.com/robots.txt", "GET", "no-cors"],
      ["https://www.example.com/favicon.ico", "HEAD", "no-cors"],
      ["https://www.example.com/", "GET", "no-cors"],
    ]);
  });

  it("recovers with GET cors on the base path at attempt 5", async () => {
    const fetchImpl = fakeFetch([
      { delay: 20, ok: false },
      { delay: 20, ok: false },
      { delay: 20, ok: false },
      { delay: 20, ok: false },
      { delay: 35, ok: true },
    ]);
    const result = await settle(probeHost(web, { fetchImpl, now, timeoutMs: 3000 }), 2000);
    expect(result).toMatchObject({ outcome: "ok", attempt: 5, t_ms: 35, hint: null });
    expect(fetchImpl.calls[4].url).toBe("https://www.example.com/favicon.ico");
    expect(fetchImpl.calls[4].init).toMatchObject({ method: "GET", mode: "cors" });
  });

  it("fails only when all fallback strategies fail, hint fast_fail", async () => {
    const fetchImpl = fakeFetch([{ delay: 40, ok: false }]);
    const result = await settle(probeHost(web, { fetchImpl, now, timeoutMs: 3000 }), 2000);
    expect(result).toMatchObject({ outcome: "fail", attempt: 5, t_ms: 40, hint: "fast_fail" });
    expect(fetchImpl.calls).toHaveLength(5);
  });

  it("falls back across default paths, HEAD and cors for an explicit target path", async () => {
    const custom = { ...web, path: "/api-2.0/" };
    const fetchImpl = fakeFetch([{ delay: 25, ok: false }]);
    const result = await settle(probeHost(custom, { fetchImpl, now, timeoutMs: 3000 }), 2000);
    expect(result).toMatchObject({ outcome: "fail", attempt: 5, t_ms: 25, hint: "fast_fail" });
    expect(fetchImpl.calls.map((c) => [c.url, c.init.method, c.init.mode])).toEqual([
      ["https://www.example.com/api-2.0/", "GET", "no-cors"],
      ["https://www.example.com/favicon.ico", "GET", "no-cors"],
      ["https://www.example.com/api-2.0/", "HEAD", "no-cors"],
      ["https://www.example.com/robots.txt", "GET", "no-cors"],
      ["https://www.example.com/api-2.0/", "GET", "cors"],
    ]);
  });

  it("short-circuits after two consecutive client_blocked failures", async () => {
    const fetchImpl = fakeFetch([{ delay: 2, ok: false }]);
    const result = await settle(probeHost(web, {
      fetchImpl,
      now,
      timeoutMs: 3000,
      getResourceEntries: () => [],
      getResourceCount: () => 10,
    }), 1000);
    expect(result).toMatchObject({ outcome: "fail", attempt: 2, hint: "client_blocked" });
    expect(fetchImpl.calls).toHaveLength(2);
  });

  it("resets client_blocked streak after a non-client-blocked failure", async () => {
    let call = 0;
    const fetchImpl = fakeFetch([{ delay: 2, ok: false }]);
    const result = await settle(probeHost(web, {
      fetchImpl,
      now,
      timeoutMs: 3000,
      getResourceEntries: () => {
        const index = call++;
        if (index === 3) return [{ duration: 2 }];
        return [];
      },
      getResourceCount: () => 10,
    }), 2000);
    expect(result).toMatchObject({ outcome: "fail", attempt: 4, hint: "client_blocked" });
    expect(fetchImpl.calls).toHaveLength(4);
  });

  it("detects client_blocked for fast failures with no ResourceTiming entry or zero duration", async () => {
    const fetchImpl = fakeFetch([{ delay: 2, ok: false }]);
    const noEntry = await settle(probeHost(web, {
      fetchImpl, now, timeoutMs: 3000, retry: false,
      getResourceEntries: () => [],
      getResourceCount: () => 10,
    }), 100);
    expect(noEntry).toMatchObject({ outcome: "fail", attempt: 1, hint: "client_blocked" });

    let zeroCalls = 0;
    const zeroDur = await settle(probeHost(web, {
      fetchImpl, now, timeoutMs: 3000, retry: false,
      getResourceEntries: () => (zeroCalls++ === 0 ? [] : [{ duration: 0 }]),
      getResourceCount: () => 250,
    }), 100);
    expect(zeroDur).toMatchObject({ outcome: "fail", attempt: 1, hint: "client_blocked" });

    const underLimit = await settle(probeHost(web, {
      fetchImpl, now, timeoutMs: 3000, retry: false,
      getResourceEntries: () => [],
      getResourceCount: () => 250,
    }), 100);
    expect(underLimit).toMatchObject({ outcome: "fail", attempt: 1, hint: "client_blocked" });

    const fullBuffer = await settle(probeHost(web, {
      fetchImpl, now, timeoutMs: 3000, retry: false,
      getResourceEntries: () => [],
      getResourceCount: () => 1500,
    }), 100);
    expect(fullBuffer).toMatchObject({ outcome: "fail", attempt: 1, hint: "fast_fail" });

    const midFetch = fakeFetch([{ delay: 35, ok: false }]);
    const midBlocked = await settle(probeHost(web, {
      fetchImpl: midFetch, now, timeoutMs: 3000, retry: false,
      getResourceEntries: () => [],
      getResourceCount: () => 10,
    }), 100);
    expect(midBlocked).toMatchObject({ outcome: "fail", attempt: 1, hint: "client_blocked" });

    let netCalls = 0;
    const netFail = await settle(probeHost(web, {
      fetchImpl, now, timeoutMs: 3000, retry: false,
      getResourceEntries: () => (netCalls++ === 0 ? [] : [{ duration: 2.1 }]),
      getResourceCount: () => 10,
    }), 100);
    expect(netFail).toMatchObject({ outcome: "fail", attempt: 1, hint: "fast_fail" });
  });

  it("ignores slow failures and existing entries when checking client_blocked", async () => {
    const slowFetch = fakeFetch([{ delay: 60, ok: false }]);
    const slow = await settle(probeHost(web, {
      fetchImpl: slowFetch, now, timeoutMs: 3000, retry: false,
      getResourceEntries: () => [],
      getResourceCount: () => 10,
    }), 100);
    expect(slow).toMatchObject({ outcome: "fail", hint: "fast_fail" });

    let calls = 0;
    const fastFetch = fakeFetch([{ delay: 2, ok: false }]);
    const existing = await settle(probeHost(web, {
      fetchImpl: fastFetch, now, timeoutMs: 3000, retry: false,
      getResourceEntries: () => (calls++ === 0 ? [{ duration: 0 }] : [{ duration: 0 }, { duration: 1.5 }]),
      getResourceCount: () => 10,
    }), 100);
    expect(existing).toMatchObject({ outcome: "fail", hint: "fast_fail" });
  });

  it("detects client_blocked relative to baseline r0 without flagging real failures", async () => {
    const check = async (duration, r0, delay = 5) => {
      let calls = 0;
      const fetchImpl = fakeFetch([{ delay, ok: false }]);
      return settle(probeHost(web, {
        fetchImpl, now, timeoutMs: 3000, r0, retry: false,
        getResourceEntries: () => (calls++ === 0 ? [] : [{ duration }]),
        getResourceCount: () => 10,
      }), 100);
    };

    // High baseline RTT: cap threshold at 8 ms.
    expect(await check(7.5, 100)).toMatchObject({ outcome: "fail", hint: "client_blocked" });
    expect(await check(8, 100)).toMatchObject({ outcome: "fail", hint: "fast_fail" });
    expect(await check(12, 100)).toMatchObject({ outcome: "fail", hint: "fast_fail" });

    // Moderate baseline RTT: threshold is r0 * 0.25 (5 ms when r0 = 20).
    expect(await check(4.5, 20)).toMatchObject({ outcome: "fail", hint: "client_blocked" });
    expect(await check(5, 20)).toMatchObject({ outcome: "fail", hint: "fast_fail" });

    // Tiny or missing baseline RTT: never flag non-zero durations.
    expect(await check(1, 14)).toMatchObject({ outcome: "fail", hint: "fast_fail" });
    expect(await check(1, null)).toMatchObject({ outcome: "fail", hint: "fast_fail" });
    expect(await check(1, undefined)).toMatchObject({ outcome: "fail", hint: "fast_fail" });

    // Slow failure (>= CLIENT_BLOCK_MS) is never client_blocked.
    expect(await check(2, 100, 50)).toMatchObject({ outcome: "fail", hint: "fast_fail" });
  });

  it("gives dns_silent for failures at 8 s and later", async () => {
    const fetchImpl = fakeFetch([{ delay: 10012, ok: false }]);
    const result = await settle(probeHost(web, { fetchImpl, now, timeoutMs: 12000 }), 60000);
    expect(result).toMatchObject({ outcome: "fail", attempt: 5, hint: "dns_silent" });
  });

  it("does not retry a timeout by default, hint silent_drop", async () => {
    const fetchImpl = fakeFetch([{ delay: Infinity }]);
    const result = await settle(probeHost(web, { fetchImpl, now, timeoutMs: 3000 }), 7000);
    expect(result).toMatchObject({ outcome: "timeout", attempt: 1, t_ms: 3000, hint: "silent_drop" });
    expect(fetchImpl.calls).toHaveLength(1);
    expect(fetchImpl.calls[0].init.signal.aborted).toBe(true);
  });

  it("retries a first-attempt HTTPS timeout once with HEAD no-cors when retryTimeout is true", async () => {
    const fetchImpl = fakeFetch([{ delay: Infinity }, { delay: 100, ok: true }]);
    const result = await settle(probeHost(web, { fetchImpl, now, timeoutMs: 3000, retryTimeout: true }), 4000);
    expect(result).toMatchObject({ outcome: "ok", attempt: 2, t_ms: 100, hint: null });
    expect(fetchImpl.calls).toHaveLength(2);
    expect(fetchImpl.calls[1].url).toBe("https://www.example.com/favicon.ico");
    expect(fetchImpl.calls[1].init).toMatchObject({ method: "HEAD", mode: "no-cors" });
    expect(fetchImpl.calls[1].at - fetchImpl.calls[0].at).toBe(3120);
  });

  it("scales timeout by 1.5x up to MAX_TIMEOUT_MS on smart timeout retry", async () => {
    const hangFetch = fakeFetch([{ delay: Infinity }]);
    const scaled = await settle(probeHost(web, { fetchImpl: hangFetch, now, timeoutMs: 3000, retryTimeout: true }), 9000);
    expect(scaled).toMatchObject({ outcome: "timeout", attempt: 2, t_ms: 4500, hint: "silent_drop" });
    expect(hangFetch.calls).toHaveLength(2);

    const cappedFetch = fakeFetch([{ delay: Infinity }]);
    const capped = await settle(probeHost(web, { fetchImpl: cappedFetch, now, timeoutMs: 10000, retryTimeout: true }), 25000);
    expect(capped).toMatchObject({ outcome: "timeout", attempt: 2, t_ms: 12000, hint: "silent_drop" });
    expect(cappedFetch.calls).toHaveLength(2);
  });

  it("skips smart timeout retry when retry is false or attempt > 1", async () => {
    const noRetry = fakeFetch([{ delay: Infinity }]);
    const skipped = await settle(probeHost(web, { fetchImpl: noRetry, now, timeoutMs: 3000, retry: false, retryTimeout: true }), 9000);
    expect(skipped).toMatchObject({ outcome: "timeout", attempt: 1, t_ms: 3000, hint: "silent_drop" });
    expect(noRetry.calls).toHaveLength(1);

    const failThenHang = fakeFetch([{ delay: 40, ok: false }, { delay: Infinity }]);
    const second = await settle(probeHost(web, { fetchImpl: failThenHang, now, timeoutMs: 3000, retryTimeout: true }), 9000);
    expect(second).toMatchObject({ outcome: "timeout", attempt: 2, t_ms: 3000, hint: "silent_drop" });
    expect(failThenHang.calls).toHaveLength(2);
  });

  it("retries a failure that then times out", async () => {
    const fetchImpl = fakeFetch([{ delay: 40, ok: false }, { delay: Infinity }]);
    const result = await settle(probeHost(web, { fetchImpl, now, timeoutMs: 3000 }), 7000);
    expect(result).toMatchObject({ outcome: "timeout", attempt: 2, t_ms: 3000, hint: "silent_drop" });
  });

  it("derives the timeout from R0", async () => {
    const fetchImpl = fakeFetch([{ delay: Infinity }]);
    const result = await settle(probeHost(web, { fetchImpl, now, r0: 1000, retry: false }), 7000);
    expect(result).toMatchObject({ outcome: "timeout", t_ms: 6000, attempt: 1 });
  });

  it("does not retry when retry is false", async () => {
    const fetchImpl = fakeFetch([{ delay: 10, ok: false }]);
    const result = await settle(probeHost(web, { fetchImpl, now, timeoutMs: 3000, retry: false }), 1000);
    expect(result).toMatchObject({ outcome: "fail", attempt: 1 });
    expect(fetchImpl.calls).toHaveLength(1);
  });

  it("stops with AbortError when the run is stopped", async () => {
    const controller = new AbortController();
    const fetchImpl = fakeFetch([{ delay: Infinity }]);
    const run = probeHost(web, { fetchImpl, now, timeoutMs: 3000, signal: controller.signal });
    const check = expect(run).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await check;
    expect(fetchImpl.calls[0].init.signal.aborted).toBe(true);
  });

  it("rejects an unknown probe type", async () => {
    await expect(probeHost({ host: "x.test", type: "http" })).rejects.toThrow(TypeError);
  });
});

describe("probeHost over wss", () => {
  const target = { host: "ws.example.com", plane: "realtime", type: "ws" };

  it("passes on open and closes the socket", async () => {
    const WebSocketImpl = fakeWebSocket({ delay: 90, ok: true });
    const result = await settle(probeHost(target, { WebSocketImpl, now, timeoutMs: 3000 }), 200);
    expect(result).toMatchObject({ type: "ws", outcome: "ok", t_ms: 90, attempt: 1 });
    expect(WebSocketImpl.sockets[0].url).toMatch(/^wss:\/\//);
    expect(WebSocketImpl.sockets[0].closed).toBe(true);
  });

  it("fails after error on both attempts", async () => {
    const WebSocketImpl = fakeWebSocket({ delay: 30, ok: false });
    const result = await settle(probeHost(target, { WebSocketImpl, now, timeoutMs: 3000 }), 1000);
    expect(result).toMatchObject({ outcome: "fail", attempt: 2, hint: "fast_fail" });
    expect(WebSocketImpl.sockets).toHaveLength(2);
  });

  it("fails when the constructor throws", async () => {
    const WebSocketImpl = fakeWebSocket({ throws: true });
    const result = await settle(probeHost(target, { WebSocketImpl, now, timeoutMs: 3000 }), 1000);
    expect(result).toMatchObject({ outcome: "fail", attempt: 2 });
  });

  it("times out once and closes a silent socket", async () => {
    const WebSocketImpl = fakeWebSocket({ delay: Infinity });
    const result = await settle(probeHost(target, { WebSocketImpl, now, timeoutMs: 3000 }), 7000);
    expect(result).toMatchObject({ outcome: "timeout", attempt: 1, hint: "silent_drop" });
    expect(WebSocketImpl.sockets).toHaveLength(1);
    expect(WebSocketImpl.sockets.every((s) => s.closed)).toBe(true);
  });

  it("passes subprotocol and omits it when not set", async () => {
    const WebSocketImpl = fakeWebSocket({ delay: 20, ok: true });
    await settle(probeHost({ ...target, path: "/apiws", port: 8443, subprotocol: "binary" }, { WebSocketImpl, now, timeoutMs: 3000 }), 100);
    expect(WebSocketImpl.sockets[0].url).toBe("wss://ws.example.com:8443/apiws");
    expect(WebSocketImpl.sockets[0].subprotocol).toBe("binary");
    expect(WebSocketImpl.sockets[0].argCount).toBe(2);

    const PlainSocket = fakeWebSocket({ delay: 20, ok: true });
    await settle(probeHost(target, { WebSocketImpl: PlainSocket, now, timeoutMs: 3000 }), 100);
    expect(PlainSocket.sockets[0].argCount).toBe(1);
  });
});

describe("probeUdp", () => {
  const [A, B] = ["stun:a.test:3478", "stun:b.test:3478"];

  it("reads srflx candidates in both forms", () => {
    expect(isSrflx({ type: "srflx" })).toBe(true);
    expect(isSrflx({ candidate: "candidate:2 1 udp 1 1.2.3.4 5 typ srflx raddr 0.0.0.0 rport 0" })).toBe(true);
    expect(isSrflx({ candidate: "candidate:1 1 udp 1 10.0.0.2 5 typ host" })).toBe(false);
    expect(isSrflx(null)).toBe(false);
  });

  it("passes as soon as one server gives srflx", async () => {
    const Peer = fakePeerConnection({ [A]: {}, [B]: { srflxAt: 150 } });
    const result = await settle(probeUdp({ RTCPeerConnectionImpl: Peer, now, timeoutMs: 3000, stunServers: [A, B] }), 200);
    expect(result).toMatchObject({ type: "stun", plane: "realtime", outcome: "ok", t_ms: 150, hint: null });
    expect(result.servers).toEqual([{ server: A, outcome: "timeout" }, { server: B, outcome: "ok" }]);
    expect(Peer.peers.every((p) => p.closed)).toBe(true);
  });

  it("uses two different default servers", async () => {
    const Peer = fakePeerConnection({});
    const run = probeUdp({ RTCPeerConnectionImpl: Peer, now, timeoutMs: 3000 });
    await settle(run, 3000);
    expect(Peer.peers).toHaveLength(2);
    expect(Peer.peers[0].server).not.toBe(Peer.peers[1].server);
  });

  it("fails when gathering ends with no srflx on both servers", async () => {
    const Peer = fakePeerConnection({ [A]: { completeAt: 400 }, [B]: { completeAt: 500 } });
    const result = await settle(probeUdp({ RTCPeerConnectionImpl: Peer, now, timeoutMs: 3000, stunServers: [A, B] }), 1000);
    expect(result).toMatchObject({ outcome: "fail", t_ms: 500 });
  });

  it("times out when no server answers", async () => {
    const Peer = fakePeerConnection({});
    const result = await settle(probeUdp({ RTCPeerConnectionImpl: Peer, now, timeoutMs: 3000, stunServers: [A, B] }), 3000);
    expect(result).toMatchObject({ outcome: "timeout", t_ms: 3000 });
  });

  it("gives srflx after the timeout no credit", async () => {
    const Peer = fakePeerConnection({ [A]: { srflxAt: 5000 }, [B]: {} });
    const result = await settle(probeUdp({ RTCPeerConnectionImpl: Peer, now, timeoutMs: 3000, stunServers: [A, B] }), 6000);
    expect(result.outcome).toBe("timeout");
  });

  it("returns null without WebRTC", async () => {
    expect(await probeUdp({ RTCPeerConnectionImpl: null })).toBeNull();
  });

  it("stops with AbortError when the run is stopped", async () => {
    const controller = new AbortController();
    const Peer = fakePeerConnection({});
    const run = probeUdp({ RTCPeerConnectionImpl: Peer, now, timeoutMs: 3000, stunServers: [A, B], signal: controller.signal });
    const check = expect(run).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await check;
  });
});

describe("probeAltPorts", () => {
  it("exports Cloudflare 2053 and 2096 favicon URLs", () => {
    expect(ALT_PORT_URLS).toEqual([
      "https://www.cloudflare.com:2053/favicon.ico",
      "https://www.cloudflare.com:2096/favicon.ico",
    ]);
  });

  it("passes as soon as one non-443 port answers and cancels pending siblings", async () => {
    const urls = ["https://a.test:2053/favicon.ico", "https://b.test:2096/favicon.ico"];
    const fetchImpl = (url, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      if (url === urls[0]) setTimeout(() => resolve({ ok: false, status: 0, type: "opaque" }), 60);
    });
    const result = await settle(probeAltPorts({ fetchImpl, now, timeoutMs: 3000, altPortUrls: urls }), 200);
    expect(result).toMatchObject({
      host: "ports:2053,2096",
      plane: "realtime",
      type: "alt_ports",
      outcome: "ok",
      t_ms: 60,
      attempt: 1,
      hint: null,
    });
    expect(result.ports).toEqual([
      { url: urls[0], port: 2053, outcome: "ok", t_ms: 60 },
      { url: urls[1], port: 2096, outcome: "timeout", t_ms: 60 },
    ]);
  });

  it("recovers on /robots.txt when /favicon.ico fails on every port", async () => {
    const fetchImpl = (url, init) => new Promise((resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      const parsed = new URL(url);
      if (parsed.pathname === "/favicon.ico") setTimeout(() => reject(new TypeError("Failed to fetch")), 10);
      else setTimeout(() => resolve({ ok: false, status: 0, type: "opaque" }), 30);
    });
    const result = await settle(probeAltPorts({ fetchImpl, now, timeoutMs: 3000 }), 1000);
    expect(result).toMatchObject({
      host: "ports:2053,2096",
      plane: "realtime",
      type: "alt_ports",
      outcome: "ok",
      t_ms: 30,
      attempt: 2,
      hint: null,
    });
    expect(result.ports.every((p) => new URL(p.url).pathname === "/robots.txt")).toBe(true);
  });

  it("reports fail with fast_fail when every port fails", async () => {
    const fetchImpl = fakeFetch([{ delay: 25, ok: false }, { delay: 45, ok: false }]);
    const result = await settle(probeAltPorts({ fetchImpl, now, timeoutMs: 3000 }), 1000);
    expect(result).toMatchObject({
      host: "ports:2053,2096",
      plane: "realtime",
      type: "alt_ports",
      outcome: "fail",
      t_ms: 45,
      attempt: 2,
      hint: "fast_fail",
    });
    expect(result.ports.map((p) => [p.port, p.outcome])).toEqual([[2053, "fail"], [2096, "fail"]]);
    expect(fetchImpl.calls[0].init).toMatchObject({ method: "GET", mode: "no-cors" });
    expect(fetchImpl.calls.map((c) => new URL(c.url).pathname)).toEqual([
      "/favicon.ico", "/favicon.ico", "/robots.txt", "/robots.txt",
    ]);
  });

  it("reports timeout with silent_drop when every port hangs", async () => {
    const fetchImpl = fakeFetch([{ delay: Infinity }]);
    const result = await settle(probeAltPorts({ fetchImpl, now, timeoutMs: 3000 }), 3500);
    expect(result).toMatchObject({ outcome: "timeout", t_ms: 3000, hint: "silent_drop" });
  });

  it("stops with AbortError when the run is stopped", async () => {
    const controller = new AbortController();
    const fetchImpl = fakeFetch([{ delay: Infinity }]);
    const run = probeAltPorts({ fetchImpl, now, timeoutMs: 3000, signal: controller.signal });
    const check = expect(run).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await check;
  });
});

describe("probeWsBaseline", () => {
  it("exports echo.websocket.org baseline URL", () => {
    expect(WS_BASELINE_URLS).toEqual(["wss://echo.websocket.org/"]);
  });

  it("returns null when WebSocket is unavailable", async () => {
    expect(await probeWsBaseline({ WebSocketImpl: null })).toBeNull();
  });

  it("reports ok when a baseline WebSocket opens", async () => {
    const WebSocketImpl = fakeWebSocket({ delay: 80, ok: true });
    const result = await settle(probeWsBaseline({ WebSocketImpl, now, timeoutMs: 3000 }), 200);
    expect(result).toMatchObject({
      host: "wss",
      plane: "realtime",
      type: "ws",
      outcome: "ok",
      t_ms: 80,
      attempt: 1,
      hint: null,
    });
    expect(WebSocketImpl.sockets[0].url).toBe("wss://echo.websocket.org/");
    expect(WebSocketImpl.sockets[0].closed).toBe(true);
  });

  it("reports fail and timeout accurately", async () => {
    const FailWs = fakeWebSocket({ delay: 30, ok: false });
    const failed = await settle(probeWsBaseline({ WebSocketImpl: FailWs, now, timeoutMs: 3000 }), 200);
    expect(failed).toMatchObject({ host: "wss", plane: "realtime", type: "ws", outcome: "fail", t_ms: 30, hint: "fast_fail" });

    const HangWs = fakeWebSocket({ delay: Infinity });
    const timedOut = await settle(probeWsBaseline({ WebSocketImpl: HangWs, now, timeoutMs: 3000 }), 3500);
    expect(timedOut).toMatchObject({ outcome: "timeout", t_ms: 3000, hint: "silent_drop" });
  });

  it("stops with AbortError when the run is stopped", async () => {
    const controller = new AbortController();
    const WebSocketImpl = fakeWebSocket({ delay: Infinity });
    const run = probeWsBaseline({ WebSocketImpl, now, timeoutMs: 3000, signal: controller.signal });
    const check = expect(run).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await check;
  });
});
