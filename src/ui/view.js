/**
 * View logic of the check page, kept apart from the DOM so it can be tested:
 * the results model fed by engine events, the summary sentence, the interval
 * band, tile monograms and the custom host field.
 */

/** Look of each verdict: icon in the page sprite and colour tone (plan 11.1 item 8). */
export const VERDICT_LOOK = {
  ok: { icon: "ok", tone: "ok" },
  likely_ok: { icon: "likely", tone: "ok" },
  partial: { icon: "partial", tone: "partial" },
  blocked: { icon: "blocked", tone: "blocked" },
  provider_rejects: { icon: "region", tone: "region" },
  unknown: { icon: "unknown", tone: "unknown" },
  untested: { icon: "pending", tone: "muted" },
};

/** Look of each category label. */
export const LABEL_LOOK = {
  all_connected: { icon: "ok", tone: "ok" },
  partial_connected: { icon: "partial", tone: "partial" },
  mostly_blocked: { icon: "blocked", tone: "blocked" },
  mostly_open: { icon: "ok", tone: "ok" },
  mixed: { icon: "partial", tone: "partial" },
  insufficient: { icon: "unknown", tone: "unknown" },
  waiting: { icon: "pending", tone: "muted" },
  checking: { icon: "pending", tone: "muted" },
};

/** Planes in display order. */
export const PLANES = ["web", "auth", "api", "data", "realtime"];

/** Most custom hosts in one run. */
export const MAX_HOSTS = 10;

/**
 * Empty results of a run.
 *
 * Parameters
 * ----------
 * categories
 *     Category ids of the run, in order.
 * total
 *     Number of services the run will test.
 *
 * Returns
 * -------
 * Results object: categories (Map of id to CategoryState or null), services
 * (Map of service id to {category, planes, verdict}), custom (ids of custom
 * hosts in order), checked, total, ended, stopped.
 */
export function createResults(categories, total) {
  return {
    categories: new Map(categories.map((id) => [id, null])),
    services: new Map(),
    custom: [],
    checked: 0,
    total,
    r0: null,
    intercepted: false,
    udp: null,
    altPorts: null,
    ws: null,
    ended: false,
    stopped: false,
  };
}

/**
 * Apply one engine event to the results.
 *
 * Parameters
 * ----------
 * results
 *     Results object, changed in place.
 * event
 *     Engine event: category, service or end.
 *
 * Returns
 * -------
 * What changed: {kind: "category", id} or {kind: "service", id, category} or {kind: "end"}, or null.
 */
export function applyEvent(results, event) {
  if (event.type === "baseline") {
    results.r0 = Number.isFinite(event.r0) ? event.r0 : null;
    results.intercepted = Boolean(event.intercepted);
    results.udp = typeof event.udp === "string" ? event.udp : null;
    results.altPorts = typeof event.altPorts === "string" ? event.altPorts : null;
    results.ws = typeof event.ws === "string" ? event.ws : null;
    return { kind: "baseline" };
  }
  if (event.type === "category") {
    if (!results.categories.has(event.state.id)) return null;
    results.categories.set(event.state.id, event.state);
    return { kind: "category", id: event.state.id };
  }
  if (event.type === "service") {
    if (!results.services.has(event.service)) results.checked += 1;
    // Quick runs sample, so the planned total is an estimate.
    if (results.checked > results.total) results.total = results.checked;
    results.services.set(event.service, { category: event.category, planes: event.planes, verdict: event.verdict });
    if (event.category === "custom" && !results.custom.includes(event.service)) results.custom.push(event.service);
    return { kind: "service", id: event.service, category: event.category };
  }
  if (event.type === "end") {
    results.ended = true;
    results.stopped = Boolean(event.stopped);
    results.offline = Boolean(event.offline);
    return { kind: "end" };
  }
  return null;
}

const RESULTS_VERSION = 1;

/**
 * Convert a results object into a plain JSON-safe snapshot.
 *
 * Parameters
 * ----------
 * results
 *     Results object created by ``createResults``.
 *
 * Returns
 * -------
 * Versioned plain object (``{ v: 1, ... }``) with Maps stored as entry arrays,
 * or null when ``results`` is invalid.
 */
export function serializeResults(results) {
  if (!results || !(results.categories instanceof Map) || !(results.services instanceof Map)) return null;
  return {
    v: RESULTS_VERSION,
    categories: [...results.categories.entries()],
    services: [...results.services.entries()],
    custom: Array.isArray(results.custom) ? [...results.custom] : [],
    checked: Number.isFinite(results.checked) ? results.checked : 0,
    total: Number.isFinite(results.total) ? results.total : 0,
    r0: Number.isFinite(results.r0) ? results.r0 : null,
    intercepted: Boolean(results.intercepted),
    udp: typeof results.udp === "string" ? results.udp : null,
    altPorts: typeof results.altPorts === "string" ? results.altPorts : null,
    ws: typeof results.ws === "string" ? results.ws : null,
    ended: Boolean(results.ended),
    stopped: Boolean(results.stopped),
    offline: Boolean(results.offline),
  };
}

/**
 * Rebuild a results object from a serialized snapshot.
 *
 * Parameters
 * ----------
 * data
 *     Parsed snapshot previously produced by ``serializeResults``.
 *
 * Returns
 * -------
 * Restored results object with ``categories`` and ``services`` Maps, or null
 * when ``data`` is malformed or has an unsupported version.
 */
export function deserializeResults(data) {
  if (!data || typeof data !== "object" || Array.isArray(data) || data.v !== RESULTS_VERSION) return null;
  if (!Array.isArray(data.categories) || !Array.isArray(data.services)) return null;
  if (!Number.isFinite(data.checked) || data.checked < 0 || !Number.isFinite(data.total) || data.total < 0) return null;
  if (data.custom !== undefined && (!Array.isArray(data.custom) || !data.custom.every((c) => typeof c === "string"))) return null;

  const categories = new Map();
  for (const pair of data.categories) {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string") return null;
    const state = pair[1];
    if (state !== null && (
      !state || typeof state !== "object" || Array.isArray(state)
      || typeof state.label !== "string" || !Object.hasOwn(LABEL_LOOK, state.label)
      || !Number.isFinite(state.n) || !Number.isFinite(state.k)
      || !Number.isFinite(state.lo) || !Number.isFinite(state.hi)
    )) return null;
    categories.set(pair[0], state ? { ...state } : null);
  }

  const services = new Map();
  for (const pair of data.services) {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string") return null;
    const entry = pair[1];
    if (
      !entry || typeof entry !== "object" || Array.isArray(entry)
      || typeof entry.category !== "string"
      || !Array.isArray(entry.planes)
      || !entry.verdict || typeof entry.verdict !== "object" || Array.isArray(entry.verdict)
      || typeof entry.verdict.verdict !== "string" || !Object.hasOwn(VERDICT_LOOK, entry.verdict.verdict)
    ) return null;
    services.set(pair[0], { ...entry, planes: [...entry.planes], verdict: { ...entry.verdict } });
  }

  return {
    categories,
    services,
    custom: data.custom ? [...data.custom] : [],
    checked: data.checked,
    total: data.total,
    r0: Number.isFinite(data.r0) ? data.r0 : null,
    intercepted: Boolean(data.intercepted),
    udp: typeof data.udp === "string" ? data.udp : null,
    altPorts: typeof data.altPorts === "string" ? data.altPorts : null,
    ws: typeof data.ws === "string" ? data.ws : null,
    ended: Boolean(data.ended),
    stopped: Boolean(data.stopped),
    offline: Boolean(data.offline),
  };
}

/**
 * Display state of a category card.
 *
 * Parameters
 * ----------
 * state
 *     CategoryState, or null before the first event.
 *
 * Returns
 * -------
 * One of the CategoryState labels once the category is done or decided,
 * "checking" while it runs, "waiting" before it starts.
 */
export function cardLabel(state) {
  if (!state) return "waiting";
  if (state.done || state.label === "mostly_blocked" || state.label === "mostly_open") return state.label;
  return state.n > 0 ? "checking" : "waiting";
}

/**
 * Connected percentage and display label for one category.
 *
 * Parameters
 * ----------
 * results
 *     Results object created by ``createResults``, or null.
 * categoryId
 *     Category id to summarize.
 *
 * Returns
 * -------
 * Object with ``ok``, ``total``, ``pct`` (0 to 100 rounded, or null before
 * any decided result) and ``label`` (``"all_connected"``,
 * ``"partial_connected"``, ``"mostly_blocked"``, ``"checking"`` or
 * ``"waiting"``).
 */
export function categoryMetrics(results, categoryId) {
  const state = results?.categories?.get(categoryId) || null;
  let hasEntries = false;
  let ok = 0;
  let total = 0;
  if (results?.services) {
    for (const entry of results.services.values()) {
      if (entry.category !== categoryId) continue;
      hasEntries = true;
      const verdict = entry.verdict?.verdict;
      if (verdict === "unknown") continue;
      total += 1;
      if (verdict === "ok" || verdict === "likely_ok") ok += 1;
    }
  }
  if (!hasEntries && state && state.n > 0) {
    total = state.n;
    ok = Math.max(0, state.n - state.k);
  }
  if (total === 0) {
    return { ok: 0, total: 0, pct: null, label: state?.n > 0 ? "checking" : "waiting" };
  }
  const pct = Math.round((ok / total) * 100);
  const label = ok === total ? "all_connected" : pct >= 25 ? "partial_connected" : "mostly_blocked";
  return { ok, total, pct, label };
}

/**
 * Sort the categories of a run for the summary.
 *
 * Parameters
 * ----------
 * results
 *     Results object.
 *
 * Returns
 * -------
 * Object with phase ("running", "done", "stopped"), blocked, open, mixed and
 * unclear (category ids, in run order), checked and total.
 */
export function summarize(results) {
  const out = { blocked: [], open: [], mixed: [], unclear: [] };
  for (const [id, state] of results.categories) {
    const label = state ? state.label : "insufficient";
    if (label === "mostly_blocked") out.blocked.push(id);
    else if (label === "mostly_open") out.open.push(id);
    else if (label === "mixed" && state.done) out.mixed.push(id);
    else out.unclear.push(id);
  }
  const counts = { ok: 0, partial: 0, blocked: 0, unknown: 0, total: 0 };
  for (const entry of results.services.values()) {
    const v = entry.verdict?.verdict;
    if (v === "ok" || v === "likely_ok") counts.ok += 1;
    else if (v === "partial" || v === "provider_rejects") counts.partial += 1;
    else if (v === "blocked") counts.blocked += 1;
    else counts.unknown += 1;
    counts.total += 1;
  }
  const phase = results.ended ? (results.stopped ? "stopped" : "done") : "running";
  return { phase, ...out, counts, offline: Boolean(results.offline), checked: results.checked, total: results.total };
}

/**
 * Translation key of the summary headline.
 *
 * Parameters
 * ----------
 * summary
 *     Output of ``summarize``.
 *
 * Returns
 * -------
 * The key: summary.offline, summary.checking, summary.all_open,
 * summary.all_blocked, summary.some_blocked or summary.unclear.
 */
export function summaryKey(summary) {
  if (summary.offline) return "summary.offline";
  if (summary.phase === "running") return "summary.checking";
  const counts = summary.counts;
  if (!counts || counts.total === 0) return "summary.unclear";
  if (counts.blocked === counts.total) return "summary.all_blocked";
  if (counts.blocked === 0 && counts.ok > 0 && counts.ok === counts.total) return "summary.all_open";
  return "summary.some_blocked";
}

/**
 * Join names into one phrase, such as "Games, Social and 2 more".
 *
 * Parameters
 * ----------
 * names
 *     Display names.
 * lang
 *     Language code for the list format.
 * more
 *     Function that gives the "N more" text for a count.
 * max
 *     Most names shown before "N more".
 *
 * Returns
 * -------
 * The phrase.
 */
export function joinNames(names, lang, more, max = 3) {
  const shown = names.length > max ? [...names.slice(0, max - 1), more(names.length - max + 1)] : names;
  try {
    return new Intl.ListFormat(lang, { style: "long", type: "conjunction" }).format(shown);
  } catch {
    return shown.join(", ");
  }
}

/**
 * Positions of the connected percentage bar, in percent of the track.
 *
 * Parameters
 * ----------
 * state
 *     CategoryState, or null.
 * metrics
 *     Output of ``categoryMetrics``, or null.
 *
 * Returns
 * -------
 * Object with lo (0), hi (connected percent, whole number) and mark (null).
 */
export function band(state, metrics = null) {
  if (metrics && metrics.pct !== null) return { lo: 0, hi: metrics.pct, mark: null };
  if (state && state.n > 0) return { lo: 0, hi: Math.round((Math.max(0, state.n - state.k) / state.n) * 100), mark: null };
  return { lo: 0, hi: 0, mark: null };
}

/**
 * Small stable hash of a text (FNV-1a).
 *
 * Parameters
 * ----------
 * text
 *     Any string.
 *
 * Returns
 * -------
 * A non negative integer below 2 ** 32.
 */
export function hash(text) {
  let value = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 16777619) >>> 0;
  }
  return value;
}

/**
 * Monogram of a service: its first letter on a plate whose hue comes from the id (plan 11.5 step 4).
 *
 * Parameters
 * ----------
 * name
 *     Service name.
 * id
 *     Service id.
 *
 * Returns
 * -------
 * Object with letter and hue (0 to 359).
 */
export function monogram(name, id) {
  const first = [...String(name).trim()].find((c) => /[\p{L}\p{N}]/u.test(c)) || "?";
  return { letter: first.toLocaleUpperCase(), hue: hash(String(id)) % 360 };
}

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/**
 * Check one host name.
 *
 * Parameters
 * ----------
 * host
 *     Host name in lower case.
 *
 * Returns
 * -------
 * True for a dotted host name with a letter top level label, or an IPv4 address.
 */
export function isHost(host) {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return host.split(".").every((n) => Number(n) <= 255);
  if (host.length > 253) return false;
  const labels = host.split(".");
  return labels.length >= 2 && labels.every((l) => LABEL.test(l)) && /^[a-z]{2,63}$|^xn--[a-z0-9-]+$/.test(labels.at(-1));
}

/**
 * Read the custom host field.
 *
 * Parameters
 * ----------
 * text
 *     What the user typed: host names or https addresses, split by spaces, commas or new lines.
 *
 * Returns
 * -------
 * Object with hosts (valid, unique, lower case, at most MAX_HOSTS) and invalid (the rest as typed).
 */
export function parseHosts(text) {
  const hosts = [];
  const invalid = [];
  for (const raw of String(text || "").split(/[\s,]+/).filter(Boolean)) {
    let host = raw.toLowerCase().replace(/^https?:\/\//, "").replace(/[/?#].*$/, "").replace(/\.$/, "");
    try {
      if (/[^\x00-\x7f]/.test(host)) host = new URL("https://" + host).hostname;
    } catch {
      host = "";
    }
    if (!isHost(host)) invalid.push(raw);
    else if (!hosts.includes(host)) hosts.push(host);
  }
  if (hosts.length > MAX_HOSTS) invalid.push(...hosts.splice(MAX_HOSTS));
  return { hosts, invalid };
}

/**
 * Services of one category, most popular first.
 *
 * Parameters
 * ----------
 * registry
 *     The registry.
 * category
 *     Category id.
 *
 * Returns
 * -------
 * Array of service objects.
 */
export function servicesOf(registry, category) {
  return registry.services.filter((s) => s.category === category).sort((a, b) => a.popularity_rank - b.popularity_rank);
}

/**
 * Plane results of a service in display order.
 *
 * Parameters
 * ----------
 * planes
 *     ProbeResult objects.
 *
 * Returns
 * -------
 * The same objects sorted by plane.
 */
export function sortPlanes(planes) {
  return [...planes].sort((a, b) => PLANES.indexOf(a.plane) - PLANES.indexOf(b.plane));
}

/**
 * Whether any probed service has a plane suspected of being blocked by a
 * browser extension or tracking protection.
 *
 * Parameters
 * ----------
 * results
 *     Results object, or null.
 *
 * Returns
 * -------
 * True when at least one plane has ``hint === "client_blocked"``.
 */
export function hasClientBlocked(results) {
  if (!results) return false;
  for (const entry of results.services.values()) {
    if (entry.planes?.some((p) => p.hint === "client_blocked")) return true;
  }
  return false;
}

/**
 * Convert a 2-letter ISO country code into its Unicode flag emoji.
 *
 * Parameters
 * ----------
 * code
 *     Two-letter country code such as "VN" or "au".
 *
 * Returns
 * -------
 * Flag emoji string, or an empty string when invalid.
 */
export function countryFlag(code) {
  if (typeof code !== "string" || !/^[A-Za-z]{2}$/.test(code.trim())) return "";
  const upper = code.trim().toUpperCase();
  return String.fromCodePoint(0x1f1e6 + upper.charCodeAt(0) - 65, 0x1f1e6 + upper.charCodeAt(1) - 65);
}

/**
 * Format city, region and country into one location line without duplicates.
 *
 * Parameters
 * ----------
 * info
 *     IP info object with optional city, region, countryName and country.
 *
 * Returns
 * -------
 * Comma-separated location string.
 */
export function formatLocation(info) {
  if (!info) return "";
  const seen = new Set();
  const parts = [];
  for (const raw of [info.city, info.region, info.countryName || info.country]) {
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push(value);
  }
  return parts.join(", ");
}
