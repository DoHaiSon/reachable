/**
 * Probe primitives (plan section 5): HTTPS, WebSocket and UDP through STUN.
 *
 * No DOM access. Everything the probes touch (fetch, WebSocket,
 * RTCPeerConnection, clocks, sleep, the run's abort signal) comes in through a
 * context object so the logic runs under unit tests with fakes.
 *
 * HTTPS: an opaque no-cors response means TCP, TLS and HTTP all passed, any
 * HTTP status counts. Requests use cache: "no-store" without a random query
 * string so WAFs do not challenge them. When an HTTPS attempt fails before
 * the timeout, fallback paths, HEAD no-cors, and GET cors are tried after
 * 120 ms pauses so CORP headers, method filters, or WAF rules do not cause
 * false failures. A ws target is retried once on the same path. A timeout is
 * only retried once with HEAD no-cors when retryTimeout is enabled.
 * Plain http and port 80 are never probed (spike S2).
 */

import { CLIENT_BLOCK_MS, MAX_TIMEOUT_MS, RETRY_DELAY_MS, hintFor, timeoutFor } from "./timing.js";

export const DEFAULT_PATH = "/favicon.ico";
export const FALLBACK_PATHS = ["/robots.txt", "/"];
// run.js raises the browser PerformanceResourceTiming buffer to 2000 entries;
// below this limit a missing entry means the request did not finish normally.
const RESOURCE_BUFFER_SAFE_LIMIT = 1500;
export const STUN_SERVERS = ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"];
export const ALT_PORT_URLS = [
  "https://www.cloudflare.com:2053/favicon.ico",
  "https://www.cloudflare.com:2096/favicon.ico",
];
export const WS_BASELINE_URLS = ["wss://echo.websocket.org/"];

/**
 * Fill a probe context with the browser defaults.
 *
 * Parameters
 * ----------
 * ctx
 *     Partial context. Keys: fetchImpl, WebSocketImpl, RTCPeerConnectionImpl,
 *     now (monotonic milliseconds), clock (wall time in epoch milliseconds),
 *     sleep (milliseconds to a promise), signal (AbortSignal of the whole run),
 *     random (numbers in [0, 1)).
 *
 * Returns
 * -------
 * A full context, ctx values first, globals for the rest.
 */
export function engineContext(ctx = {}) {
  // Only inspect global ResourceTiming automatically when using the real fetch;
  // unit tests passing a fake fetchImpl can pass getResourceEntries explicitly.
  const useDefaultPerf = !ctx.fetchImpl
    && ctx.getResourceEntries === undefined
    && typeof globalThis.performance?.getEntriesByName === "function";
  return {
    fetchImpl: ctx.fetchImpl || ((url, init) => globalThis.fetch(url, init)),
    WebSocketImpl: ctx.WebSocketImpl !== undefined ? ctx.WebSocketImpl : globalThis.WebSocket,
    RTCPeerConnectionImpl: ctx.RTCPeerConnectionImpl !== undefined
      ? ctx.RTCPeerConnectionImpl
      : globalThis.RTCPeerConnection,
    now: ctx.now || (() => performance.now()),
    clock: ctx.clock || (() => Date.now()),
    sleep: ctx.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
    signal: ctx.signal || null,
    random: ctx.random || Math.random,
    getResourceEntries: ctx.getResourceEntries !== undefined
      ? ctx.getResourceEntries
      : (useDefaultPerf ? (url) => globalThis.performance.getEntriesByName(url, "resource") : null),
    getResourceCount: ctx.getResourceCount !== undefined
      ? ctx.getResourceCount
      : (useDefaultPerf && typeof globalThis.performance?.getEntriesByType === "function"
        ? () => globalThis.performance.getEntriesByType("resource").length
        : null),
  };
}

/**
 * Error thrown when the run's signal aborts a probe.
 *
 * Returns
 * -------
 * A DOMException named "AbortError".
 */
export function abortError() {
  return new DOMException("The run was stopped", "AbortError");
}

/**
 * Address for one cold probe of a target.
 *
 * Parameters
 * ----------
 * target
 *     ProbeTarget with host, type ("https" or "ws"), optional path and optional port.
 * random
 *     Random number source for the cache-busting parameter when bust is true.
 * options
 *     Optional {path, bust}. path overrides target.path. bust defaults to
 *     true for ws without an explicit target.path and false otherwise (https
 *     relies on cache: "no-store" and explicit WebSocket paths reject extra queries).
 *
 * Returns
 * -------
 * An https:// or wss:// address. The path defaults to /favicon.ico for https
 * and / for ws.
 */
export function probeUrl(target, random = Math.random, { path, bust } = {}) {
  const scheme = target.type === "ws" ? "wss" : "https";
  let chosen = path ?? target.path ?? (target.type === "ws" ? "/" : DEFAULT_PATH);
  if (!chosen.startsWith("/")) chosen = "/" + chosen;
  const authority = Number.isInteger(target.port) ? `${target.host}:${target.port}` : target.host;
  const url = new URL(`${scheme}://${authority}${chosen}`);
  const shouldBust = bust ?? (target.type === "ws" && !target.path);
  if (shouldBust) {
    url.searchParams.set("r", random().toString(36).slice(2, 10) || "0");
  }
  return url.href;
}

/**
 * Safely read ResourceTiming entries for a URL.
 *
 * Parameters
 * ----------
 * fn
 *     getResourceEntries helper or null.
 * url
 *     Probed URL.
 *
 * Returns
 * -------
 * Matching entries array, or null when unavailable.
 */
function readEntries(fn, url) {
  if (typeof fn !== "function") return null;
  try {
    const entries = fn(url);
    return Array.isArray(entries) ? entries : null;
  } catch {
    return null;
  }
}

/**
 * Whether a fast HTTPS failure looks blocked inside the browser (ad blocker or
 * tracking protection) rather than by the network.
 *
 * Parameters
 * ----------
 * tMs
 *     Attempt duration in milliseconds.
 * beforeCount
 *     Matching ResourceTiming entry count before the attempt, or null.
 * totalBefore
 *     Total ResourceTiming entry count before the attempt, or null.
 * url
 *     Probed URL.
 * env
 *     Full probe context.
 * r0
 *     Network baseline round trip in milliseconds, or null/undefined.
 *
 * Returns
 * -------
 * true when tMs < CLIENT_BLOCK_MS and any of: no new ResourceTiming entry was
 * recorded (while below the buffer safe limit), the new entry has
 * duration === 0, or r0 >= 15 and entry.duration < min(8, r0 * 0.25).
 */
function isClientBlocked(tMs, beforeCount, totalBefore, url, env, r0 = null) {
  if (beforeCount === null || !Number.isFinite(tMs) || tMs >= CLIENT_BLOCK_MS) return false;
  const after = readEntries(env.getResourceEntries, url);
  if (!after) return false;
  const added = after.slice(beforeCount);
  if (added.length === 0) {
    return totalBefore === null || totalBefore < RESOURCE_BUFFER_SAFE_LIMIT;
  }
  const entry = added[added.length - 1];
  if (!entry) return false;
  if (entry.duration === 0) return true;
  return Number.isFinite(r0)
    && r0 >= 15
    && Number.isFinite(entry.duration)
    && entry.duration < Math.min(8, r0 * 0.25);
}

/**
 * Snapshot ResourceTiming counts before one HTTPS attempt.
 *
 * Parameters
 * ----------
 * url
 *     Probed URL.
 * env
 *     Full probe context.
 *
 * Returns
 * -------
 * Object with checkPerf, beforeCount and totalBefore.
 */
function readResourceSnapshot(url, env) {
  const checkPerf = typeof env.getResourceEntries === "function";
  if (!checkPerf) return { checkPerf: false, beforeCount: null, totalBefore: null };
  const beforeEntries = readEntries(env.getResourceEntries, url);
  const beforeCount = beforeEntries ? beforeEntries.length : null;
  let totalBefore = null;
  if (typeof env.getResourceCount === "function") {
    try {
      const count = env.getResourceCount();
      totalBefore = Number.isFinite(count) ? count : null;
    } catch {
      totalBefore = null;
    }
  }
  return { checkPerf: true, beforeCount, totalBefore };
}

/**
 * Race a probe against its timeout and the run's abort signal.
 *
 * Parameters
 * ----------
 * start
 *     Function that gets an AbortSignal and returns a promise resolving to
 *     "ok" or "fail".
 * timeoutMs
 *     Milliseconds before the attempt counts as a timeout.
 * env
 *     Full probe context.
 *
 * Returns
 * -------
 * A promise of {outcome, t_ms}. It rejects with an AbortError when the run's
 * signal fires first.
 */
async function timedAttempt(start, timeoutMs, env) {
  if (env.signal && env.signal.aborted) throw abortError();
  const controller = new AbortController();
  const started = env.now();
  let timer = null;
  let onAbort = null;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve("timeout"), timeoutMs);
  });
  const stopped = new Promise((resolve) => {
    if (!env.signal) return;
    onAbort = () => resolve("aborted");
    env.signal.addEventListener("abort", onAbort, { once: true });
  });
  let work;
  try {
    work = Promise.resolve(start(controller.signal)).then((value) => value, () => "fail");
  } catch {
    work = Promise.resolve("fail");
  }
  try {
    const outcome = await Promise.race([work, timeout, stopped]);
    const t_ms = Math.round((env.now() - started) * 10) / 10;
    if (outcome === "aborted") throw abortError();
    return { outcome, t_ms };
  } finally {
    clearTimeout(timer);
    if (onAbort) env.signal.removeEventListener("abort", onAbort);
    controller.abort();
  }
}

/**
 * Build the ordered HTTPS fallback strategies for a target.
 *
 * Parameters
 * ----------
 * target
 *     ProbeTarget with an optional path.
 * retry
 *     When false, only return the single initial GET no-cors strategy.
 *
 * Returns
 * -------
 * Ordered list of {path, method, mode} objects without duplicates in the
 * fallback path list.
 */
export function buildHttpsStrategies(target, retry = true) {
  const basePath = target.path || DEFAULT_PATH;
  if (retry === false) {
    return [{ path: basePath, method: "GET", mode: "no-cors" }];
  }
  const seen = new Set();
  const paths = [];
  for (const candidate of [basePath, DEFAULT_PATH, ...FALLBACK_PATHS]) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    paths.push(candidate);
  }
  const strategies = [{ path: paths[0], method: "GET", mode: "no-cors" }];
  if (paths[1]) strategies.push({ path: paths[1], method: "GET", mode: "no-cors" });
  strategies.push({ path: paths[0], method: "HEAD", mode: "no-cors" });
  if (paths[2]) strategies.push({ path: paths[2], method: "GET", mode: "no-cors" });
  strategies.push({ path: paths[0], method: "GET", mode: "cors" });
  return strategies;
}

/**
 * One HTTPS fetch attempt.
 *
 * Parameters
 * ----------
 * url
 *     The https address, already cache-busted when requested.
 * env
 *     Full probe context.
 * options
 *     Optional {method, mode}, defaulting to GET and no-cors.
 *
 * Returns
 * -------
 * A function for timedAttempt: it gets an AbortSignal and resolves to "ok"
 * when any response arrives, or rejects when the fetch fails.
 */
function httpsAttempt(url, env, { method = "GET", mode = "no-cors" } = {}) {
  return (signal) => env.fetchImpl(url, {
    method,
    mode,
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal,
  }).then(() => "ok");
}

/**
 * One WebSocket open attempt.
 *
 * Parameters
 * ----------
 * url
 *     The wss address, already cache-busted.
 * env
 *     Full probe context.
 * subprotocol
 *     Optional WebSocket subprotocol string.
 *
 * Returns
 * -------
 * A function for timedAttempt: it gets an AbortSignal and resolves to "ok"
 * on open and "fail" on error or close before open. The socket is closed in
 * every case.
 */
function wsAttempt(url, env, subprotocol) {
  return (signal) => new Promise((resolve) => {
    let socket;
    try {
      socket = subprotocol
        ? new env.WebSocketImpl(url, subprotocol)
        : new env.WebSocketImpl(url);
    } catch {
      resolve("fail");
      return;
    }
    const done = (outcome) => {
      try { socket.close(); } catch { /* already closed */ }
      resolve(outcome);
    };
    socket.onopen = () => done("ok");
    socket.onerror = () => done("fail");
    socket.onclose = () => done("fail");
    signal.addEventListener("abort", () => done("fail"), { once: true });
  });
}

/**
 * Probe one host over https or wss.
 *
 * Parameters
 * ----------
 * target
 *     ProbeTarget {host, plane, type, path, port, subprotocol}.
 * ctx
 *     Probe context (see engineContext) plus timeoutMs, or r0 to derive it
 *     with timeoutFor, retry (default true), and retryTimeout (default false).
 *
 * Returns
 * -------
 * A promise of a ProbeResult {host, plane, type, outcome, t_ms, attempt,
 * started_at, hint}. A "fail" steps through fallback strategies unless two
 * consecutive attempts are flagged client_blocked. A "timeout" on attempt 1 is
 * retried once over HTTPS with HEAD no-cors when retryTimeout is true.
 * outcome and t_ms come from the last attempt. It rejects with an AbortError
 * when the run's signal fires.
 */
export async function probeHost(target, ctx = {}) {
  if (target.type !== "https" && target.type !== "ws") {
    throw new TypeError(`Unknown probe type: ${target.type}`);
  }
  const env = engineContext(ctx);
  const timeoutMs = Number.isFinite(ctx.timeoutMs) ? ctx.timeoutMs : timeoutFor(ctx.r0);
  const startedAt = env.clock();
  const basePath = target.path || (target.type === "ws" ? "/" : DEFAULT_PATH);
  const allowRetry = ctx.retry !== false;
  const strategies = target.type === "https"
    ? buildHttpsStrategies(target, allowRetry)
    : (allowRetry ? [{ path: basePath }, { path: basePath }] : [{ path: basePath }]);

  let result;
  let attempt = 0;
  let finalTimeoutMs = timeoutMs;
  let clientBlockedStreak = 0;
  for (let i = 0; i < strategies.length; i++) {
    if (i > 0) {
      await env.sleep(RETRY_DELAY_MS);
      if (env.signal && env.signal.aborted) throw abortError();
    }
    const strategy = strategies[i];
    const url = probeUrl(target, env.random, { path: strategy.path });
    const snapshot = target.type === "https"
      ? readResourceSnapshot(url, env)
      : { checkPerf: false, beforeCount: null, totalBefore: null };
    const attemptStart = target.type === "ws"
      ? wsAttempt(url, env, target.subprotocol)
      : httpsAttempt(url, env, strategy);
    result = await timedAttempt(attemptStart, timeoutMs, env);
    attempt = i + 1;
    if (result.outcome === "fail" && snapshot.checkPerf) {
      result.client_blocked = isClientBlocked(
        result.t_ms,
        snapshot.beforeCount,
        snapshot.totalBefore,
        url,
        env,
        ctx.r0,
      );
    }
    if (result.outcome === "fail" && result.client_blocked) {
      clientBlockedStreak += 1;
      if (clientBlockedStreak >= 2) break;
    } else {
      clientBlockedStreak = 0;
    }
    if (result.outcome !== "fail") break;
  }

  if (
    target.type === "https"
    && result.outcome === "timeout"
    && attempt === 1
    && allowRetry
    && ctx.retryTimeout === true
  ) {
    await env.sleep(RETRY_DELAY_MS);
    if (env.signal && env.signal.aborted) throw abortError();
    const retryTimeoutMs = Math.min(MAX_TIMEOUT_MS, Math.round(timeoutMs * 1.5));
    const url = probeUrl(target, env.random, { path: basePath });
    const snapshot = readResourceSnapshot(url, env);
    result = await timedAttempt(
      httpsAttempt(url, env, { method: "HEAD", mode: "no-cors" }),
      retryTimeoutMs,
      env,
    );
    attempt += 1;
    finalTimeoutMs = retryTimeoutMs;
    if (result.outcome === "fail" && snapshot.checkPerf) {
      result.client_blocked = isClientBlocked(
        result.t_ms,
        snapshot.beforeCount,
        snapshot.totalBefore,
        url,
        env,
        ctx.r0,
      );
    }
  }

  return {
    host: target.host,
    plane: target.plane,
    type: target.type,
    outcome: result.outcome,
    t_ms: result.t_ms,
    attempt,
    started_at: startedAt,
    hint: hintFor(result, finalTimeoutMs),
  };
}

/**
 * Whether an ICE candidate is server reflexive.
 *
 * Parameters
 * ----------
 * candidate
 *     RTCIceCandidate or a plain object with type or candidate.
 *
 * Returns
 * -------
 * true for a srflx candidate.
 */
export function isSrflx(candidate) {
  if (!candidate) return false;
  if (candidate.type === "srflx") return true;
  return / typ srflx( |$)/.test(String(candidate.candidate || ""));
}

/**
 * Gather candidates against one STUN server.
 *
 * Parameters
 * ----------
 * server
 *     STUN address such as stun:stun.l.google.com:19302.
 * env
 *     Full probe context.
 *
 * Returns
 * -------
 * {promise, stop}. promise resolves to {server, outcome} with "ok" on the first
 * srflx candidate and "fail" when gathering ends without one. stop closes the
 * connection and resolves the promise as "timeout" if it is still open.
 */
function gatherSrflx(server, env) {
  let finish = () => {};
  const promise = new Promise((resolve) => {
    let pc;
    let settled = false;
    finish = (outcome) => {
      if (settled) return;
      settled = true;
      try { pc && pc.close(); } catch { /* already closed */ }
      resolve({ server, outcome });
    };
    try {
      pc = new env.RTCPeerConnectionImpl({ iceServers: [{ urls: server }] });
      pc.onicecandidate = (event) => {
        if (!event || !event.candidate) finish("fail");
        else if (isSrflx(event.candidate)) finish("ok");
      };
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === "complete") finish("fail");
      };
      pc.createDataChannel("probe");
      Promise.resolve(pc.createOffer())
        .then((offer) => pc.setLocalDescription(offer))
        .catch(() => finish("fail"));
    } catch {
      finish("fail");
    }
  });
  return { promise, stop: () => finish("timeout") };
}

/**
 * Probe outgoing UDP with STUN against two different servers (main thread
 * only, RTCPeerConnection does not exist in workers).
 *
 * Parameters
 * ----------
 * ctx
 *     Probe context (see engineContext) plus timeoutMs or r0, and stunServers
 *     to replace the default pair.
 *
 * Returns
 * -------
 * A promise of a ProbeResult with type "stun", host "stun", plane "realtime"
 * and a servers list of {server, outcome}. outcome is "ok" as soon as one
 * server gives a srflx candidate, "fail" when every server finished without
 * one, "timeout" when none finished in time. Resolves to null when the
 * browser has no RTCPeerConnection. Rejects with an AbortError when the run's
 * signal fires.
 */
export async function probeUdp(ctx = {}) {
  const env = engineContext(ctx);
  if (typeof env.RTCPeerConnectionImpl !== "function") return null;
  if (env.signal && env.signal.aborted) throw abortError();
  const timeoutMs = Number.isFinite(ctx.timeoutMs) ? ctx.timeoutMs : timeoutFor(ctx.r0);
  const servers = ctx.stunServers || STUN_SERVERS;
  const startedAt = env.clock();
  const started = env.now();
  const gathers = servers.map((server) => gatherSrflx(server, env));
  const stopAll = () => gathers.forEach((gather) => gather.stop());

  let onAbort = null;
  const timer = setTimeout(stopAll, timeoutMs);
  if (env.signal) {
    onAbort = stopAll;
    env.signal.addEventListener("abort", onAbort, { once: true });
  }
  const firstOk = new Promise((resolve) => {
    gathers.forEach((gather) => gather.promise.then((r) => r.outcome === "ok" && resolve()));
  });
  const allDone = Promise.all(gathers.map((gather) => gather.promise));
  try {
    await Promise.race([firstOk, allDone]);
    const t_ms = Math.round((env.now() - started) * 10) / 10;
    stopAll();
    const results = await allDone;
    if (env.signal && env.signal.aborted) throw abortError();
    let outcome = "fail";
    if (results.some((r) => r.outcome === "ok")) outcome = "ok";
    else if (results.every((r) => r.outcome === "timeout")) outcome = "timeout";
    return {
      host: "stun",
      plane: "realtime",
      type: "stun",
      outcome,
      t_ms,
      attempt: 1,
      started_at: startedAt,
      hint: null,
      servers: results,
    };
  } finally {
    clearTimeout(timer);
    if (onAbort) env.signal.removeEventListener("abort", onAbort);
  }
}

/**
 * Probe multiple URLs in parallel and finish as soon as one succeeds.
 *
 * Parameters
 * ----------
 * urls
 *     List of target URLs.
 * startFor
 *     Function mapping a URL to a timedAttempt start callback.
 * timeoutMs
 *     Timeout in milliseconds for each attempt.
 * env
 *     Full probe context.
 *
 * Returns
 * -------
 * Object with startedAt, t_ms, outcome ("ok", "fail" or "timeout") and
 * entries (list of {url, outcome, t_ms}). Rejects with an AbortError when the
 * run's signal fires.
 */
async function probeFirstOk(urls, startFor, timeoutMs, env) {
  if (env.signal && env.signal.aborted) throw abortError();
  const startedAt = env.clock();
  const started = env.now();
  if (!urls.length) {
    return { startedAt, t_ms: 0, outcome: "fail", entries: [] };
  }
  const local = new AbortController();
  let onParentAbort = null;
  if (env.signal) {
    onParentAbort = () => local.abort();
    env.signal.addEventListener("abort", onParentAbort, { once: true });
  }
  const localEnv = { ...env, signal: local.signal };
  try {
    const entries = await Promise.all(urls.map(async (url) => {
      try {
        const res = await timedAttempt(startFor(url), timeoutMs, localEnv);
        if (res.outcome === "ok") local.abort();
        return { url, outcome: res.outcome, t_ms: res.t_ms };
      } catch (error) {
        if (env.signal && env.signal.aborted) throw abortError();
        if (error && error.name === "AbortError") {
          const t_ms = Math.round((env.now() - started) * 10) / 10;
          return { url, outcome: "timeout", t_ms };
        }
        throw error;
      }
    }));
    if (env.signal && env.signal.aborted) throw abortError();
    const t_ms = Math.round((env.now() - started) * 10) / 10;
    let outcome = "fail";
    if (entries.some((item) => item.outcome === "ok")) outcome = "ok";
    else if (entries.every((item) => item.outcome === "timeout")) outcome = "timeout";
    return { startedAt, t_ms, outcome, entries };
  } finally {
    if (onParentAbort) env.signal.removeEventListener("abort", onParentAbort);
    local.abort();
  }
}

/**
 * Build fallback URLs by replacing /favicon.ico with /robots.txt.
 *
 * Parameters
 * ----------
 * urls
 *     Initial target URLs.
 *
 * Returns
 * -------
 * Fallback URLs when any entry uses /favicon.ico, else an empty list.
 */
function altPortFallbacks(urls) {
  const next = urls.map((url) => url.replace(/\/favicon\.ico(?=[?#]|$)/, "/robots.txt"));
  return next.some((url, index) => url !== urls[index]) ? next : [];
}

/**
 * Probe non-443 HTTPS ports in parallel to detect port-443-only firewalls.
 *
 * Parameters
 * ----------
 * ctx
 *     Probe context (see engineContext) plus timeoutMs or r0, altPortUrls
 *     to replace the default non-443 URLs, and retry (default true).
 *
 * Returns
 * -------
 * A promise of a ProbeResult with host "ports:2053,2096", plane "realtime",
 * type "alt_ports", outcome ("ok", "fail" or "timeout"), t_ms, attempt (1, or
 * 2 when falling back from /favicon.ico to /robots.txt), started_at, hint and
 * ports (list of {url, port, outcome, t_ms}). outcome is "ok" as soon as one
 * port answers. Rejects with an AbortError when the run's signal fires.
 */
export async function probeAltPorts(ctx = {}) {
  const env = engineContext(ctx);
  if (env.signal && env.signal.aborted) throw abortError();
  const timeoutMs = Number.isFinite(ctx.timeoutMs) ? ctx.timeoutMs : timeoutFor(ctx.r0);
  const urls = ctx.altPortUrls || ALT_PORT_URLS;
  const runBatch = (batch) => probeFirstOk(
    batch,
    (url) => httpsAttempt(url, env, { method: "GET", mode: "no-cors" }),
    timeoutMs,
    env,
  );
  let res = await runBatch(urls);
  const startedAt = res.startedAt;
  let attempt = 1;
  if (res.outcome === "fail" && ctx.retry !== false) {
    const fallbacks = altPortFallbacks(urls);
    if (fallbacks.length) {
      await env.sleep(RETRY_DELAY_MS);
      if (env.signal && env.signal.aborted) throw abortError();
      res = await runBatch(fallbacks);
      attempt = 2;
    }
  }
  const ports = res.entries.map((entry) => {
    let port = null;
    try { port = Number(new URL(entry.url).port) || null; } catch { port = null; }
    return { url: entry.url, port, outcome: entry.outcome, t_ms: entry.t_ms };
  });
  return {
    host: "ports:2053,2096",
    plane: "realtime",
    type: "alt_ports",
    outcome: res.outcome,
    t_ms: res.t_ms,
    attempt,
    started_at: startedAt,
    hint: hintFor({ outcome: res.outcome, t_ms: res.t_ms }, timeoutMs),
    ports,
  };
}

/**
 * Probe WebSocket connectivity against baseline echo endpoints in parallel.
 *
 * Parameters
 * ----------
 * ctx
 *     Probe context (see engineContext) plus timeoutMs or r0, and
 *     wsBaselineUrls to replace the default WebSocket baseline URLs.
 *
 * Returns
 * -------
 * A promise of a ProbeResult with host "wss", plane "realtime", type "ws",
 * outcome ("ok", "fail" or "timeout"), t_ms, attempt 1, started_at and hint.
 * Resolves to null when WebSocket is unavailable. Rejects with an AbortError
 * when the run's signal fires.
 */
export async function probeWsBaseline(ctx = {}) {
  const env = engineContext(ctx);
  if (typeof env.WebSocketImpl !== "function") return null;
  if (env.signal && env.signal.aborted) throw abortError();
  const timeoutMs = Number.isFinite(ctx.timeoutMs) ? ctx.timeoutMs : timeoutFor(ctx.r0);
  const urls = ctx.wsBaselineUrls || WS_BASELINE_URLS;
  const res = await probeFirstOk(urls, (url) => wsAttempt(url, env), timeoutMs, env);
  return {
    host: "wss",
    plane: "realtime",
    type: "ws",
    outcome: res.outcome,
    t_ms: res.t_ms,
    attempt: 1,
    started_at: res.startedAt,
    hint: hintFor({ outcome: res.outcome, t_ms: res.t_ms }, timeoutMs),
  };
}
