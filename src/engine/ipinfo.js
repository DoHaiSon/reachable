/**
 * Public IP and network info fetcher (spike S5).
 *
 * Sources in order: Cloudflare /meta (JSON with IP, country, city, ASN and
 * organization), DB-IP free API (JSON), Cloudflare /cdn-cgi/trace (plain text).
 * No DOM access; fetchImpl and signal arrive via ctx for unit testing.
 */

import { abortError, engineContext } from "./probe.js";

export const IPINFO_TIMEOUT_MS = 5000;

/**
 * Parse key=value lines from Cloudflare's /cdn-cgi/trace response.
 *
 * Parameters
 * ----------
 * text
 *     Plain text response body.
 *
 * Returns
 * -------
 * Plain object mapping each key to its trimmed value.
 */
export function parseCloudflareTrace(text) {
  const map = {};
  if (typeof text !== "string") return map;
  for (const line of text.split(/\r?\n/)) {
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (key) map[key] = value;
  }
  return map;
}

/** Public CORS-enabled IP info sources, tried in this order. */
export const IP_SOURCES = [
  {
    id: "cloudflare",
    url: "https://speed.cloudflare.com/meta",
    format: "json",
    parse(data) {
      if (!data || typeof data !== "object") return null;
      const ip = typeof data.clientIp === "string" ? data.clientIp.trim() : "";
      if (!ip) return null;
      return {
        ip,
        country: typeof data.country === "string" && data.country.trim() ? data.country.trim() : null,
        city: typeof data.city === "string" && data.city.trim() ? data.city.trim() : null,
        asn: data.asn ? String(data.asn) : null,
        org: typeof data.asOrganization === "string" && data.asOrganization.trim() ? data.asOrganization.trim() : null,
        source: "cloudflare",
      };
    },
  },
  {
    id: "db-ip",
    url: "https://api.db-ip.com/v2/free/self",
    format: "json",
    parse(data) {
      if (!data || typeof data !== "object") return null;
      const ip = typeof data.ipAddress === "string" ? data.ipAddress.trim() : "";
      if (!ip) return null;
      return {
        ip,
        country: typeof data.countryCode === "string" && data.countryCode.trim() ? data.countryCode.trim() : null,
        countryName: typeof data.countryName === "string" && data.countryName.trim() ? data.countryName.trim() : null,
        city: typeof data.city === "string" && data.city.trim() ? data.city.trim() : null,
        asn: null,
        org: null,
        source: "db-ip",
      };
    },
  },
  {
    id: "cloudflare-trace",
    url: "https://www.cloudflare.com/cdn-cgi/trace",
    format: "text",
    parse(text) {
      const map = parseCloudflareTrace(text);
      const ip = typeof map.ip === "string" ? map.ip.trim() : "";
      if (!ip) return null;
      return {
        ip,
        country: typeof map.loc === "string" && map.loc.trim() ? map.loc.trim() : null,
        city: null,
        asn: null,
        org: null,
        source: "cloudflare-trace",
      };
    },
  },
];

/**
 * Query one IP info source with a per-source timeout.
 *
 * Parameters
 * ----------
 * source
 *     Entry of IP_SOURCES.
 * timeoutMs
 *     Milliseconds before giving up on this source.
 * env
 *     Full probe context from engineContext.
 *
 * Returns
 * -------
 * A promise of the parsed source payload, or null when the source failed,
 * timed out, or returned invalid data.
 */
async function querySource(source, timeoutMs, env) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (env.signal) env.signal.addEventListener("abort", onAbort, { once: true });
  try {
    const response = await env.fetchImpl(source.url, {
      mode: "cors",
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
    if (!response || !response.ok) return null;
    const payload = source.format === "text" ? await response.text() : await response.json();
    const parsed = source.parse(payload);
    if (!parsed || typeof parsed.ip !== "string" || !parsed.ip.trim()) return null;
    return parsed;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    if (env.signal) env.signal.removeEventListener("abort", onAbort);
  }
}

/**
 * Fetch the user's current public IP and network metadata.
 *
 * Parameters
 * ----------
 * ctx
 *     Probe context (see engineContext in probe.js) plus optional timeoutMs
 *     per source (5000 by default) and sources (IP_SOURCES by default).
 *
 * Returns
 * -------
 * A promise of {ok, ip, country, city, asn, org, source}. ok is true on the
 * first valid response with a non-empty ip; otherwise ok is false and all
 * metadata fields are null. Rejects with an AbortError when ctx.signal fires.
 */
export async function fetchIpInfo(ctx = {}) {
  const env = engineContext(ctx);
  if (env.signal && env.signal.aborted) throw abortError();
  const timeoutMs = Number.isFinite(ctx.timeoutMs) ? ctx.timeoutMs : IPINFO_TIMEOUT_MS;
  const sources = ctx.sources || IP_SOURCES;

  for (const source of sources) {
    if (env.signal && env.signal.aborted) throw abortError();
    const parsed = await querySource(source, timeoutMs, env);
    if (env.signal && env.signal.aborted) throw abortError();
    if (!parsed) continue;
    return {
      ok: true,
      ip: parsed.ip,
      country: parsed.country || null,
      city: parsed.city || null,
      asn: parsed.asn || null,
      org: parsed.org || null,
      source: parsed.source,
    };
  }

  return {
    ok: false,
    ip: null,
    country: null,
    city: null,
    asn: null,
    org: null,
    source: null,
  };
}
