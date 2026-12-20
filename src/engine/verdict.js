/**
 * Service verdict from three sources (plan section 8).
 *
 * B is what the user's browser saw, R the runner snapshot from a fixed region,
 * D the public DNS-over-HTTPS answer. The decision table is plan 8.2. D only
 * says whether a name exists publicly. The browser never sees the local DNS
 * answer, so no verdict claims local DNS tampering (plan 8.3).
 *
 * Probe hints are low confidence timing labels and never change a verdict,
 * except ``client_blocked`` which marks browser-blocked probes so they are
 * not misreported as network blocks.
 */

/** Snapshots older than this many days are treated as unknown (plan 8.2). */
export const SNAPSHOT_MAX_AGE_DAYS = 3;

/** Every reason a verdict can carry. The UI shows them through ``reason.<id>``. */
export const REASONS = [
  "not_tested",
  "reachable",
  "runner_blocked",
  "some_planes_fail",
  "blocked_here",
  "blocked_here_doh_failed",
  "blocked_no_reference",
  "geo_ip_blocked",
  "service_down",
  "domain_gone",
  "domain_not_found",
  "client_blocked",
  "provider_rejects",
  "udp_blocked",
  "alt_ports_blocked",
  "ws_blocked",
];

/**
 * Outcome of one plane, or of a whole set of results.
 *
 * A host counts as reachable when any of its results is ``ok`` (the probe
 * engine already retries once before it reports a failure).
 *
 * Parameters
 * ----------
 * results
 *     List of ProbeResult objects, possibly for several hosts.
 *
 * Returns
 * -------
 * ``"ok"`` when every host answered, ``"fail"`` when none did, ``"partial"``
 * when some did, ``"unknown"`` when the list is empty.
 */
export function planeOutcome(results) {
  const hosts = new Map();
  for (const result of results || []) {
    const seen = hosts.get(result.host) || false;
    hosts.set(result.host, seen || result.outcome === "ok");
  }
  if (hosts.size === 0) return "unknown";
  const okCount = [...hosts.values()].filter(Boolean).length;
  if (okCount === hosts.size) return "ok";
  if (okCount === 0) return "fail";
  return "partial";
}

/**
 * Browser outcome for a service from its planes.
 *
 * Parameters
 * ----------
 * planes
 *     Object mapping a plane name (web, auth, api, data, realtime) to a list of
 *     ProbeResult objects.
 *
 * Returns
 * -------
 * Object with ``outcome`` (``"ok"``, ``"partial"``, ``"fail"`` or
 * ``"unknown"``) and ``byPlane``, the outcome of each measured plane.
 */
export function browserOutcome(planes) {
  const byPlane = {};
  for (const [plane, results] of Object.entries(planes || {})) {
    const outcome = planeOutcome(results);
    if (outcome !== "unknown") byPlane[plane] = outcome;
  }
  const outcomes = Object.values(byPlane);
  let outcome = "unknown";
  if (outcomes.length > 0) {
    if (outcomes.every((value) => value === "ok")) outcome = "ok";
    else if (outcomes.every((value) => value === "fail")) outcome = "fail";
    else outcome = "partial";
  }
  return { outcome, byPlane };
}

/**
 * Runner reference for a service, after the age and geo rules.
 *
 * Parameters
 * ----------
 * r
 *     Snapshot entry with ``outcome`` ``"ok"`` or ``"fail"``, or null.
 * snapshotAgeDays
 *     Age of the snapshot in days, or null when unknown.
 * geoRestricted
 *     Country code when the service filters by IP region (DECISIONS 6), else
 *     null. The runner sits outside that country, so its view is not a
 *     reference for such services.
 *
 * Returns
 * -------
 * ``"ok"``, ``"fail"`` or ``"unknown"``.
 */
export function runnerReference(r, snapshotAgeDays, geoRestricted) {
  if (!r || geoRestricted) return "unknown";
  if (typeof snapshotAgeDays !== "number" || !(snapshotAgeDays >= 0)) return "unknown";
  if (snapshotAgeDays > SNAPSHOT_MAX_AGE_DAYS) return "unknown";
  if (r.outcome === "ok" || r.outcome === "fail") return r.outcome;
  return "unknown";
}

/**
 * Combined public DNS answer.
 *
 * Parameters
 * ----------
 * d
 *     One DohResult, a list of them (one per resolver), or null.
 *
 * Returns
 * -------
 * ``"ok"`` when any resolver returned addresses, else ``"nxdomain"`` when any
 * said the name does not exist, else ``"fail"`` when a lookup was tried and
 * failed, else ``"unknown"``.
 */
export function dohOutcome(d) {
  const list = (Array.isArray(d) ? d : [d]).filter(Boolean);
  const statuses = list.map((item) => item.status);
  if (statuses.includes("ok")) return "ok";
  if (statuses.includes("nxdomain")) return "nxdomain";
  if (statuses.includes("error") || statuses.includes("unavailable")) return "fail";
  return "unknown";
}

/**
 * Build a verdict object.
 *
 * Parameters
 * ----------
 * verdict
 *     Verdict value from plan 4.3.
 * reason
 *     One of ``REASONS``.
 * confidence
 *     ``"high"`` or ``"low"``.
 * excluded
 *     Whether the service is left out of category statistics.
 *
 * Returns
 * -------
 * Verdict object as in the phase 1 contracts.
 */
function makeVerdict(verdict, reason, confidence, excluded = false) {
  return { verdict, reason, excluded, confidence };
}

/**
 * Verdict for one service (plan 8.2, DECISIONS 6).
 *
 * Parameters
 * ----------
 * input
 *     Object with ``planes`` (plane name to ProbeResult list), ``r`` (runner
 *     snapshot entry or null), ``d`` (DohResult, list of them, or null),
 *     ``snapshotAgeDays``, ``geoRestricted`` (country code or null),
 *     ``regionRejected`` (boolean), ``udpBlocked`` (boolean),
 *     ``altPortsBlocked`` (boolean) and ``wsBlocked`` (boolean).
 *
 * Returns
 * -------
 * Verdict object ``{verdict, reason, excluded, confidence}``.
 */
export function serviceVerdict(input) {
  const {
    planes,
    r = null,
    d = null,
    snapshotAgeDays = null,
    geoRestricted = null,
    regionRejected = false,
    udpBlocked = false,
    altPortsBlocked = false,
    wsBlocked = false,
  } = input || {};
  const browser = browserOutcome(planes);
  const runner = runnerReference(r, snapshotAgeDays, geoRestricted);
  const doh = dohOutcome(d);

  if (browser.outcome === "unknown") return makeVerdict("unknown", "not_tested", "low");

  if (regionRejected === true && (browser.outcome === "ok" || browser.outcome === "partial")) {
    return makeVerdict("provider_rejects", "provider_rejects", "high");
  }

  if (browser.outcome === "ok") {
    if (altPortsBlocked === true) return makeVerdict("partial", "alt_ports_blocked", "high");
    if (udpBlocked === true) return makeVerdict("partial", "udp_blocked", "high");
    if (wsBlocked === true) return makeVerdict("partial", "ws_blocked", "high");
    return makeVerdict("ok", runner === "fail" ? "runner_blocked" : "reachable", "high");
  }

  const authFailed = browser.byPlane.auth === "fail";
  const allProbes = Object.values(planes || {}).flat().filter(Boolean);
  const failingProbes = allProbes.filter((result) => result.outcome !== "ok");
  const allClientBlocked = failingProbes.length > 0 && failingProbes.every((result) => result.hint === "client_blocked");

  if (browser.outcome === "partial") {
    if (allClientBlocked) return makeVerdict("likely_ok", "client_blocked", "low", false);
    if (geoRestricted && authFailed) return makeVerdict("partial", "geo_ip_blocked", "high");
    return makeVerdict("partial", "some_planes_fail", runner === "ok" ? "high" : "low");
  }

  // Every measured plane failed.
  if (allClientBlocked) return makeVerdict("unknown", "client_blocked", "low", true);
  if (runner === "fail") {
    if (doh === "nxdomain") return makeVerdict("unknown", "domain_gone", "high", true);
    return makeVerdict("unknown", "service_down", doh === "ok" ? "high" : "low", true);
  }
  if (runner === "ok") {
    if (doh === "ok") return makeVerdict("blocked", "blocked_here", "high");
    if (doh === "nxdomain") return makeVerdict("blocked", "blocked_here_doh_failed", "low");
    return makeVerdict("blocked", "blocked_here_doh_failed", "high");
  }
  // No usable runner reference.
  if (doh === "nxdomain") return makeVerdict("unknown", "domain_not_found", "low", true);
  if (geoRestricted) return makeVerdict("blocked", "geo_ip_blocked", authFailed ? "high" : "low");
  return makeVerdict("blocked", "blocked_no_reference", "low");
}
