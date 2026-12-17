/**
 * Probe primitives (plan section 5): HTTPS, WebSocket and UDP through STUN.
 *
 * No DOM access. Everything the probes touch (fetch, WebSocket,
 * RTCPeerConnection, clocks, sleep, the run's abort signal) comes in through a
 * context object so the logic runs under unit tests with fakes.
 *
 * HTTPS: an opaque no-cors response means TCP, TLS and HTTP all passed, any
 * HTTP status counts. A failure (an error before the timeout) is retried once
 * after 300 ms with a fresh address and is a failure only when both attempts
 * fail. A timeout is not retried, a silent drop already costs up to 12 s.
 * Plain http and port 80 are never probed (spike S2).
 */

import { RETRY_DELAY_MS, hintFor, timeoutFor } from "./timing.js";

export const DEFAULT_PATH = "/favicon.ico";
export const STUN_SERVERS = ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"];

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
  return {
    fetchImpl: ctx.fetchImpl || ((url, init) => globalThis.fetch(url, init)),
    WebSocketImpl: ctx.WebSocketImpl || globalThis.WebSocket,
    RTCPeerConnectionImpl: ctx.RTCPeerConnectionImpl || globalThis.RTCPeerConnection,
    now: ctx.now || (() => performance.now()),
    clock: ctx.clock || (() => Date.now()),
    sleep: ctx.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
    signal: ctx.signal || null,
    random: ctx.random || Math.random,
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
 *     ProbeTarget with host, type ("https" or "ws") and an optional path.
 * random
 *     Random number source for the cache-busting parameter.
 *
 * Returns
 * -------
 * An https:// or wss:// address with a fresh "r" query parameter. The path
 * defaults to /favicon.ico for https and / for ws.
 */
export function probeUrl(target, random = Math.random) {
  const scheme = target.type === "ws" ? "wss" : "https";
  let path = target.path || (target.type === "ws" ? "/" : DEFAULT_PATH);
  if (!path.startsWith("/")) path = "/" + path;
  const url = new URL(`${scheme}://${target.host}${path}`);
  url.searchParams.set("r", random().toString(36).slice(2, 10) || "0");
  return url.href;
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
 * One no-cors fetch attempt.
 *
 * Parameters
 * ----------
 * url
 *     The https address, already cache-busted.
 * env
 *     Full probe context.
 *
 * Returns
 * -------
 * A function for timedAttempt: it gets an AbortSignal and resolves to "ok"
 * when any response arrives, or rejects when the fetch fails.
 */
function httpsAttempt(url, env) {
  return (signal) => env.fetchImpl(url, {
    mode: "no-cors",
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
 *
 * Returns
 * -------
 * A function for timedAttempt: it gets an AbortSignal and resolves to "ok"
 * on open and "fail" on error or close before open. The socket is closed in
 * every case.
 */
function wsAttempt(url, env) {
  return (signal) => new Promise((resolve) => {
    let socket;
    try {
      socket = new env.WebSocketImpl(url);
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
 *     ProbeTarget {host, plane, type, path}.
 * ctx
 *     Probe context (see engineContext) plus timeoutMs, or r0 to derive it
 *     with timeoutFor, and retry (default true).
 *
 * Returns
 * -------
 * A promise of a ProbeResult {host, plane, type, outcome, t_ms, attempt,
 * started_at, hint}. Only a "fail" is retried, a "timeout" stays at attempt
 * 1. outcome and t_ms come from the last attempt. It rejects
 * with an AbortError when the run's signal fires.
 */
export async function probeHost(target, ctx = {}) {
  if (target.type !== "https" && target.type !== "ws") {
    throw new TypeError(`Unknown probe type: ${target.type}`);
  }
  const env = engineContext(ctx);
  const timeoutMs = Number.isFinite(ctx.timeoutMs) ? ctx.timeoutMs : timeoutFor(ctx.r0);
  const makeAttempt = target.type === "ws" ? wsAttempt : httpsAttempt;
  const startedAt = env.clock();
  let result = await timedAttempt(makeAttempt(probeUrl(target, env.random), env), timeoutMs, env);
  let attempt = 1;
  if (result.outcome === "fail" && ctx.retry !== false) {
    await env.sleep(RETRY_DELAY_MS);
    if (env.signal && env.signal.aborted) throw abortError();
    result = await timedAttempt(makeAttempt(probeUrl(target, env.random), env), timeoutMs, env);
    attempt = 2;
  }
  return {
    host: target.host,
    plane: target.plane,
    type: target.type,
    outcome: result.outcome,
    t_ms: result.t_ms,
    attempt,
    started_at: startedAt,
    hint: hintFor(result, timeoutMs),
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
