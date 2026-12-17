/**
 * Lab page for spikes S1, S2, S6, S7. Served by server.mjs over https at
 * lab.test:8443, it probes the local failure endpoints and posts the
 * results back to the server. Query: engine, n (repeats), timeout (ms).
 */
import { bust, probeFetch, probeWebSocket, resourceEntry, summarize } from './probe-core.js';

const params = new URLSearchParams(location.search);
const ENGINE = params.get('engine') || 'unknown';
const N = Number(params.get('n') || 8);
const TIMEOUT = Number(params.get('timeout') || 12000);
const rnd = () => Math.random().toString(36).slice(2, 10);

// Each kind maps to a function so every attempt gets a fresh address.
const FAST_KINDS = {
  ok: () => 'https://ok.test:8443/ok',
  ok_http404: () => 'https://ok.test:8443/missing',
  slow_1500ms: () => 'https://slow.test:8443/slow?ms=1500',
  refused: () => 'https://lab.test:9001/',
  rst_after_accept: () => 'https://lab.test:9102/',
  fin_after_accept: () => 'https://lab.test:9104/',
  rst_after_clienthello: () => 'https://lab.test:9103/',
  wrong_name_cert: () => 'https://wrong.test:9444/',
  bad_port_6000: () => 'https://lab.test:6000/',
  dns_nxdomain: () => `https://${rnd()}.nx.test/`,
  ip_cert_mismatch: () => 'https://127.0.0.2:8443/',
  ip_refused: () => 'https://127.0.0.1:9001/',
};
const SLOW_KINDS = {
  syn_drop: () => 'https://lab.test:9100/',
  accept_then_silent: () => 'https://lab.test:9101/',
  dns_no_answer: () => `https://${rnd()}.nr.test/`,
  ip_drop: () => 'https://127.0.0.3:9443/',
};

/**
 * Run every kind N times, fast kinds interleaved one at a time, slow kinds
 * in parallel with each other but sequential within a kind.
 *
 * Returns
 * -------
 * A promise of an object keyed by kind with the raw records.
 */
async function runS1() {
  const raw = {};
  for (let i = 0; i < N; i++) {
    for (const [kind, make] of Object.entries(FAST_KINDS)) {
      (raw[kind] ||= []).push(await probeFetch(bust(make()), TIMEOUT));
    }
  }
  await Promise.all(Object.entries(SLOW_KINDS).map(async ([kind, make]) => {
    raw[kind] = [];
    for (let i = 0; i < N; i++) raw[kind].push(await probeFetch(bust(make()), TIMEOUT));
  }));
  return raw;
}

/**
 * Check whether plain http requests leave an https page (mixed content).
 *
 * Returns
 * -------
 * A promise of the fetch, WebSocket and image results plus the requests
 * the http server actually saw.
 */
async function runS2() {
  const since = Date.now();
  const fetches = [];
  for (let i = 0; i < 3; i++) fetches.push(await probeFetch(bust('http://mixed.test:8080/s2-fetch'), 5000));
  const ws = await probeWebSocket('ws://mixed.test:8080/s2-ws', 5000);
  const img = await new Promise((resolve) => {
    const el = new Image();
    const t0 = performance.now();
    el.onload = () => resolve({ outcome: 'ok', t_ms: Math.round(performance.now() - t0) });
    el.onerror = () => resolve({ outcome: 'fail', t_ms: Math.round(performance.now() - t0) });
    el.src = bust('http://mixed.test:8080/s2-img');
  });
  const control = await probeFetch(bust('https://ok.test:8443/s2-control'), 5000);
  await new Promise((r) => setTimeout(r, 500));
  const seen = await (await fetch(`/log?since=${since}`)).json();
  return {
    fetches, ws, img, control,
    server_saw: seen.filter((e) => e.path && e.path.startsWith('/s2')).map((e) => `${e.port} ${e.path}`),
  };
}

/**
 * Check Resource Timing for cross-origin no-cors downloads with and
 * without Timing-Allow-Origin, and whether a Range header survives no-cors.
 *
 * Returns
 * -------
 * A promise of per-download timing records and the Range check.
 */
async function runS6() {
  const rate = 1048576; // the server sends 1 MiB per second
  const downloads = [];
  for (const tao of [0, 1]) {
    for (const bytes of [262144, 1048576, 4194304]) {
      const url = bust(`https://cdn.test:8443/blob?bytes=${bytes}&rate=${rate}&tao=${tao}`);
      const t0 = performance.now();
      const probe = await probeFetch(url, 20000);
      const entry = await resourceEntry(url, 15000);
      const entrySeenMs = Math.round(performance.now() - t0);
      const span = entry && entry.responseStart > 0 ? entry.responseEnd - entry.responseStart : null;
      downloads.push({
        tao, bytes, expected_ms: Math.round((bytes / rate) * 1000), fetch_resolved_ms: probe.t_ms,
        entry_seen_ms: entrySeenMs, entry,
        est_mbps_from_duration: entry && entry.duration > 0 ? round2((bytes * 8) / (entry.duration * 1000)) : null,
        est_mbps_from_body_span: span ? round2((bytes * 8) / (span * 1000)) : null,
      });
    }
  }
  const since = Date.now();
  const rangeUrl = bust('https://cdn.test:8443/blob?bytes=1048576&rate=104857600&tao=1');
  let rangeThrew = null;
  let rangeProbe = null;
  try {
    rangeProbe = await probeFetch(rangeUrl, 10000, { headers: { Range: 'bytes=0-1023' } });
  } catch (err) {
    rangeThrew = err.name;
  }
  const rangeEntry = await resourceEntry(rangeUrl, 5000);
  const seen = await (await fetch(`/log?since=${since}`)).json();
  const hit = seen.find((e) => e.path === '/blob');
  return {
    rate_mbps: round2((rate * 8) / 1e6), downloads,
    range_no_cors: { threw: rangeThrew, probe: rangeProbe, server_saw_range: hit ? hit.range : 'no request seen',
      encodedBodySize: rangeEntry ? rangeEntry.encodedBodySize : null },
  };
}

/**
 * Round to two decimals.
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
function round2(x) {
  return Math.round(x * 100) / 100;
}

/**
 * Run all spikes, show the JSON and post it to the lab server.
 */
async function main() {
  const result = {
    engine: ENGINE, ua: navigator.userAgent, secure: window.isSecureContext,
    started: new Date().toISOString(), n: N, timeout_ms: TIMEOUT,
  };
  result.s2 = await runS2();
  result.s6 = await runS6();
  const raw = await runS1();
  result.s1_summary = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, summarize(v)]));
  result.s1_errors = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, [...new Set(v.map((r) => r.error || r.type))]]));
  result.s1_raw = raw;
  document.getElementById('out').textContent = JSON.stringify(result, null, 1);
  await fetch('/results', { method: 'POST', body: JSON.stringify(result) });
  document.getElementById('state').textContent = 'done';
  document.title = 'DONE';
}

main().catch((err) => {
  document.getElementById('state').textContent = `error: ${err}`;
  fetch('/results', { method: 'POST', body: JSON.stringify({ engine: ENGINE, fatal: String(err) }) });
});
