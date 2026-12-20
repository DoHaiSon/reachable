/**
 * Probe timeout and failure hint (plan section 6, timing rule from spike S1).
 *
 * The browser hides why a probe failed. Only the time to failure is left, and
 * spike S1 showed it splits into three bands at most: an answer that came fast
 * (refused, NXDOMAIN, bad certificate, reset), a silent DNS resolver (about 10 s
 * in Firefox and WebKit) and a silent drop (our own timeout). A hint is low
 * confidence and never changes a verdict.
 */

export const MIN_TIMEOUT_MS = 3000;
export const MAX_TIMEOUT_MS = 12000;
export const TIMEOUT_FACTOR = 6;
export const DNS_SILENT_MS = 8000;
export const CLIENT_BLOCK_MS = 50;
export const RETRY_DELAY_MS = 120;

/**
 * Timeout for one probe on this network.
 *
 * Parameters
 * ----------
 * r0
 *     Baseline round trip in milliseconds (median of the control probes), or
 *     null when it is not known yet.
 *
 * Returns
 * -------
 * clamp(max(3000, 6 * r0), 3000, 12000) in milliseconds, and the upper bound
 * when r0 is not known.
 */
export function timeoutFor(r0) {
  if (!Number.isFinite(r0) || r0 < 0) return MAX_TIMEOUT_MS;
  const raw = Math.max(MIN_TIMEOUT_MS, TIMEOUT_FACTOR * r0);
  return Math.round(Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, raw)));
}

/**
 * Low confidence hint on why a probe failed.
 *
 * Parameters
 * ----------
 * result
 *     Probe result with outcome ("ok", "fail" or "timeout"), t_ms and optional
 *     client_blocked flag.
 * timeout
 *     Timeout the probe ran with, in milliseconds. A failure reported at or
 *     after it is read as a timeout.
 *
 * Returns
 * -------
 * "silent_drop" for a timeout, "dns_silent" for a failure at 8000 ms or later,
 * "client_blocked" when flagged as blocked inside the browser, "fast_fail"
 * for any earlier failure, null when the probe passed.
 */
export function hintFor(result, timeout) {
  if (!result || result.outcome === "ok") return null;
  if (result.outcome === "timeout") return "silent_drop";
  if (Number.isFinite(timeout) && result.t_ms >= timeout) return "silent_drop";
  if (result.t_ms >= DNS_SILENT_MS) return "dns_silent";
  if (result.client_blocked) return "client_blocked";
  return "fast_fail";
}
