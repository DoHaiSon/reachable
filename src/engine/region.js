/**
 * AI provider region-refusal detection.
 *
 * Some AI services answer HTTPS probes with 200/403 from unsupported regions
 * while refusing actual API calls from the user's country. This module checks
 * both static country policy (blocked_regions on a service) and live CORS API
 * endpoints for OpenAI, Gemini, and Claude. No DOM access; fetchImpl and
 * signal arrive via ctx for unit testing.
 */

import { abortError, engineContext } from "./probe.js";

export const REGION_TIMEOUT_MS = 3000;

/** Live CORS probes for AI providers that signal region refusal in API errors. */
export const REGION_PROBES = {
  openai: {
    url: "https://api.openai.com/v1/models",
    headers: null,
    statuses: [403],
    patterns: [/unsupported_country_region_territory/i, /not available in your country/i],
  },
  gemini: {
    url: "https://generativelanguage.googleapis.com/v1beta/models",
    headers: null,
    statuses: [400, 403],
    patterns: [/user location is not supported/i, /FAILED_PRECONDITION/i],
  },
  claude: {
    url: "https://api.anthropic.com/v1/models",
    headers: { "anthropic-dangerous-direct-browser-access": "true" },
    statuses: [403],
    patterns: [/country/i, /region/i, /not available/i],
  },
};

/**
 * Whether a service lists the user's country in its blocked_regions policy.
 *
 * Parameters
 * ----------
 * service
 *     Registry service object with optional ``blocked_regions`` array.
 * userCountry
 *     Two-letter ISO country code, or null/undefined.
 *
 * Returns
 * -------
 * true when the normalized uppercase two-letter code is in
 * ``service.blocked_regions``.
 */
export function isRegionBlocked(service, userCountry) {
  if (!service || !Array.isArray(service.blocked_regions) || !service.blocked_regions.length) return false;
  if (typeof userCountry !== "string") return false;
  const code = userCountry.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return false;
  return service.blocked_regions.some((entry) => typeof entry === "string" && entry.trim().toUpperCase() === code);
}

/**
 * Check a provider's live CORS API endpoint for a region-refusal response.
 *
 * Parameters
 * ----------
 * serviceId
 *     Registry service id (``openai``, ``gemini`` or ``claude``).
 * ctx
 *     Probe context (see engineContext in probe.js) plus optional timeoutMs
 *     (3000 by default) and probes (REGION_PROBES by default).
 *
 * Returns
 * -------
 * A promise of ``{rejected, source}``. ``rejected`` is true with
 * ``source: "live_api"`` when the endpoint returns a matching status and error
 * message, otherwise ``{rejected: false, source: null}``. Rejects with an
 * AbortError only when the run's signal fires.
 */
export async function checkRegionRefusal(serviceId, ctx = {}) {
  const probe = (ctx.probes || REGION_PROBES)[serviceId];
  if (!probe) return { rejected: false, source: null };
  const env = engineContext(ctx);
  if (env.signal && env.signal.aborted) throw abortError();
  const timeoutMs = Number.isFinite(ctx.timeoutMs) ? ctx.timeoutMs : REGION_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => controller.abort();
  if (env.signal) env.signal.addEventListener("abort", onAbort, { once: true });
  try {
    const init = {
      method: "GET",
      mode: "cors",
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    };
    if (probe.headers) init.headers = probe.headers;
    const response = await env.fetchImpl(probe.url, init);
    if (env.signal && env.signal.aborted) throw abortError();
    if (!response || !probe.statuses.includes(response.status)) {
      return { rejected: false, source: null };
    }
    const raw = typeof response.text === "function"
      ? await response.text()
      : (typeof response.json === "function" ? JSON.stringify(await response.json()) : "");
    if (env.signal && env.signal.aborted) throw abortError();
    const body = String(raw || "");
    const rejected = probe.patterns.some((pattern) => pattern.test(body));
    return rejected ? { rejected: true, source: "live_api" } : { rejected: false, source: null };
  } catch (error) {
    if (env.signal && env.signal.aborted) throw abortError();
    if (error && error.name === "AbortError" && !controller.signal.aborted) throw error;
    return { rejected: false, source: null };
  } finally {
    clearTimeout(timer);
    if (env.signal) env.signal.removeEventListener("abort", onAbort);
  }
}
