/**
 * DNS over HTTPS adapter chain (plan sections 8.3 and 9.4, spike DoH table).
 *
 * Sources in order: Cloudflare JSON (needs the accept header), Google
 * /resolve, AliDNS /resolve. A source that cannot be reached or answers with
 * something other than DoH JSON is skipped for this name. A source that fails
 * twice in a row is dropped for the rest of the run. When no source is left the
 * feature is off: resolve answers "unavailable" and the page says so.
 *
 * DoH only shows whether a name exists and which addresses it has. It cannot
 * see the local resolver's answer, so it never proves local DNS tampering.
 */

import { abortError, engineContext } from "./probe.js";

export const DOH_TIMEOUT_MS = 5000;
export const DEAD_AFTER_FAILURES = 2;

const RECORD_TYPES = { A: 1, AAAA: 28 };

/** DoH JSON sources, tried in this order. */
export const DOH_SOURCES = [
  {
    id: "cloudflare",
    url: (name, type) => `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}`,
    headers: { accept: "application/dns-json" },
  },
  {
    id: "google",
    url: (name, type) => `https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}`,
    headers: null,
  },
  {
    id: "alidns",
    url: (name, type) => `https://dns.alidns.com/resolve?name=${encodeURIComponent(name)}&type=${RECORD_TYPES[type]}`,
    headers: null,
  },
];

const HOSTNAME = /^(?=.{1,253}\.?$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.?$/i;

/**
 * Whether a string is a DNS host name.
 *
 * Parameters
 * ----------
 * name
 *     The string to check.
 *
 * Returns
 * -------
 * true for a syntactically valid host name.
 */
export function isHostname(name) {
  return typeof name === "string" && HOSTNAME.test(name);
}

/**
 * Fresh state for one run, shared by every resolve call of that run.
 *
 * Returns
 * -------
 * An object that counts transport failures per source.
 */
export function createDohState() {
  return { failures: {} };
}

/**
 * Whether any DoH source is still usable in this run.
 *
 * Parameters
 * ----------
 * state
 *     State from createDohState.
 * sources
 *     The source list, DOH_SOURCES by default.
 *
 * Returns
 * -------
 * false once every source has been dropped.
 */
export function dohAvailable(state, sources = DOH_SOURCES) {
  return sources.some((source) => (state.failures[source.id] || 0) < DEAD_AFTER_FAILURES);
}

/**
 * Read a DoH JSON body.
 *
 * Parameters
 * ----------
 * body
 *     Parsed JSON from a source.
 * type
 *     Record type asked for, "A" or "AAAA".
 *
 * Returns
 * -------
 * {status, answers} with status "ok" (DNS Status 0), "nxdomain" (Status 3) or
 * "error" (any other Status), answers the addresses of the asked type. null
 * when the body is not DoH JSON.
 */
export function parseDohJson(body, type = "A") {
  if (!body || typeof body !== "object" || !Number.isInteger(body.Status)) return null;
  if (body.Status === 3) return { status: "nxdomain", answers: [] };
  if (body.Status !== 0) return { status: "error", answers: [] };
  const wanted = RECORD_TYPES[type];
  const records = Array.isArray(body.Answer) ? body.Answer : [];
  const answers = records
    .filter((record) => record && record.type === wanted && typeof record.data === "string")
    .map((record) => record.data);
  return { status: "ok", answers };
}

/**
 * Ask one source.
 *
 * Parameters
 * ----------
 * source
 *     Entry of DOH_SOURCES.
 * name
 *     Host name to resolve.
 * type
 *     "A" or "AAAA".
 * timeoutMs
 *     Milliseconds before giving up on this source.
 * env
 *     Full probe context.
 *
 * Returns
 * -------
 * A promise of {status, answers}, or null when the source could not be
 * reached, timed out, or did not answer with DoH JSON.
 */
async function querySource(source, name, type, timeoutMs, env) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (env.signal) env.signal.addEventListener("abort", onAbort, { once: true });
  try {
    const init = {
      mode: "cors",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    };
    if (source.headers) init.headers = source.headers;
    const response = await env.fetchImpl(source.url(name, type), init);
    if (!response || !response.ok) return null;
    return parseDohJson(await response.json(), type);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (env.signal) env.signal.removeEventListener("abort", onAbort);
  }
}

/**
 * Resolve a name through the DoH chain.
 *
 * Parameters
 * ----------
 * name
 *     Host name to resolve.
 * ctx
 *     Probe context (see engineContext in probe.js) plus state (from
 *     createDohState, shared across the run), type ("A" by default, or
 *     "AAAA"), timeoutMs per source (5000 by default) and sources (DOH_SOURCES
 *     by default).
 *
 * Returns
 * -------
 * A promise of a DohResult {status, answers, source}. status is "ok" or
 * "nxdomain" from the first source that answered, "error" when the sources
 * that answered all gave another DNS error or the name is not valid,
 * "unavailable" when no source could be reached. source is the id of the
 * source that answered, or null. Rejects with an AbortError when the run's
 * signal fires.
 */
export async function resolve(name, ctx = {}) {
  const env = engineContext(ctx);
  const state = ctx.state || createDohState();
  const type = ctx.type === "AAAA" ? "AAAA" : "A";
  const timeoutMs = Number.isFinite(ctx.timeoutMs) ? ctx.timeoutMs : DOH_TIMEOUT_MS;
  const sources = ctx.sources || DOH_SOURCES;
  if (!isHostname(name)) return { status: "error", answers: [], source: null };

  let dnsError = null;
  for (const source of sources) {
    if ((state.failures[source.id] || 0) >= DEAD_AFTER_FAILURES) continue;
    if (env.signal && env.signal.aborted) throw abortError();
    const answer = await querySource(source, name, type, timeoutMs, env);
    if (env.signal && env.signal.aborted) throw abortError();
    if (!answer) {
      state.failures[source.id] = (state.failures[source.id] || 0) + 1;
      continue;
    }
    state.failures[source.id] = 0;
    if (answer.status === "error") {
      dnsError = dnsError || { ...answer, source: source.id };
      continue;
    }
    return { ...answer, source: source.id };
  }
  return dnsError || { status: "unavailable", answers: [], source: null };
}
