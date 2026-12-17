/**
 * Probe helpers shared by the lab harness and probe-lab.html.
 * Plain ES module, no dependencies, no DOM access.
 */

/**
 * Add a random cache-busting parameter to an address.
 *
 * Parameters
 * ----------
 * url
 *     The address to change.
 *
 * Returns
 * -------
 * The address with a fresh `r` query parameter.
 */
export function bust(url) {
  const u = new URL(url);
  u.searchParams.set('r', Math.random().toString(36).slice(2, 10));
  return u.href;
}

/**
 * Time one no-cors fetch, the probe the plan uses for HTTPS reachability.
 *
 * Parameters
 * ----------
 * url
 *     The address to fetch, used as given (call bust() first for a cold probe).
 * timeoutMs
 *     Abort after this many milliseconds and report a timeout.
 * extra
 *     Fetch options merged over the probe defaults.
 *
 * Returns
 * -------
 * A promise of a record with url, outcome ('ok', 'fail' or 'timeout'),
 * t_ms, the response type when ok, and the error name and message when not.
 */
export async function probeFetch(url, timeoutMs, extra = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const started = performance.now();
  try {
    const res = await fetch(url, {
      mode: 'no-cors', cache: 'no-store', credentials: 'omit',
      referrerPolicy: 'no-referrer', signal: ctrl.signal, ...extra,
    });
    return { url, outcome: 'ok', t_ms: round(performance.now() - started), type: res.type };
  } catch (err) {
    const t = round(performance.now() - started);
    const outcome = ctrl.signal.aborted ? 'timeout' : 'fail';
    return { url, outcome, t_ms: t, error: err.name, message: String(err.message).slice(0, 160) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Time one WebSocket open attempt.
 *
 * Parameters
 * ----------
 * url
 *     The ws:// or wss:// address.
 * timeoutMs
 *     Give up after this many milliseconds.
 *
 * Returns
 * -------
 * A promise of a record with url, outcome ('ok', 'fail', 'timeout' or
 * 'throw' when the constructor itself refused) and t_ms.
 */
export function probeWebSocket(url, timeoutMs) {
  const started = performance.now();
  return new Promise((resolve) => {
    let ws;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      resolve({ url, outcome: 'throw', t_ms: round(performance.now() - started), error: err.name });
      return;
    }
    const done = (outcome) => {
      clearTimeout(timer);
      try { ws.close(); } catch (e) { /* already closed */ }
      resolve({ url, outcome, t_ms: round(performance.now() - started) });
    };
    const timer = setTimeout(() => done('timeout'), timeoutMs);
    ws.onopen = () => done('ok');
    ws.onerror = () => done('fail');
  });
}

/**
 * Wait for the Resource Timing entry of an address and copy its fields.
 *
 * Parameters
 * ----------
 * url
 *     The exact address that was fetched.
 * waitMs
 *     How long to wait for the entry, it appears when the body ends.
 *
 * Returns
 * -------
 * A promise of the entry's timing and size fields, or null when no entry
 * appeared in time.
 */
export async function resourceEntry(url, waitMs) {
  const deadline = performance.now() + waitMs;
  while (performance.now() < deadline) {
    const list = performance.getEntriesByName(url, 'resource');
    if (list.length) {
      const e = list[list.length - 1];
      const keys = ['startTime', 'duration', 'fetchStart', 'domainLookupStart', 'connectStart',
        'secureConnectionStart', 'requestStart', 'responseStart', 'responseEnd',
        'transferSize', 'encodedBodySize', 'decodedBodySize', 'responseStatus',
        'nextHopProtocol', 'initiatorType'];
      const out = {};
      for (const k of keys) out[k] = typeof e[k] === 'number' ? round(e[k]) : (e[k] ?? null);
      return out;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  return null;
}

/**
 * Summarize probe times per outcome.
 *
 * Parameters
 * ----------
 * records
 *     Probe records from probeFetch or probeWebSocket.
 *
 * Returns
 * -------
 * An object keyed by outcome with count, min, p10, median, p90 and max of t_ms.
 */
export function summarize(records) {
  const groups = {};
  for (const r of records) (groups[r.outcome] ||= []).push(r.t_ms);
  const out = {};
  for (const [k, ts] of Object.entries(groups)) {
    ts.sort((a, b) => a - b);
    out[k] = { n: ts.length, min: ts[0], p10: pick(ts, 0.1), median: pick(ts, 0.5),
      p90: pick(ts, 0.9), max: ts[ts.length - 1] };
  }
  return out;
}

/**
 * Pick a quantile from sorted numbers by nearest rank.
 *
 * Parameters
 * ----------
 * sorted
 *     Numbers in ascending order.
 * q
 *     Quantile between 0 and 1.
 *
 * Returns
 * -------
 * The value at that quantile.
 */
function pick(sorted, q) {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}

/**
 * Round a millisecond value to 0.1 ms.
 *
 * Parameters
 * ----------
 * x
 *     The value.
 *
 * Returns
 * -------
 * The rounded value.
 */
function round(x) {
  return Math.round(x * 10) / 10;
}
