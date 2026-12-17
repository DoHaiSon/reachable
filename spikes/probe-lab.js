/**
 * Probe lab for real devices and networks (spikes S1, S2, S6, S7).
 * Runs the same probes as the local harness against public hosts and
 * known dead targets, one request at a time, and shows JSON to copy.
 */
import { bust, probeFetch, resourceEntry, summarize } from './probe-core.js';

const REPEATS = 3;
const TIMEOUT = 12000;
const rnd = () => Math.random().toString(36).slice(2, 10);

// Hosts that should answer on most networks: they set the baseline R0.
const CONTROLS = {
  cloudflare: () => 'https://www.cloudflare.com/favicon.ico',
  gstatic: () => 'https://connectivitycheck.gstatic.com/generate_204',
  wikipedia: () => 'https://www.wikipedia.org/favicon.ico',
  github: () => 'https://github.com/favicon.ico',
};
// Targets with a known kind of failure.
const DEAD = {
  dns_nxdomain: () => `https://nx-${rnd()}.example.com/`,
  bad_port_in_browser: () => 'https://www.cloudflare.com:6000/',
  testnet_192_0_2_1: () => 'https://192.0.2.1/',
  testnet_198_51_100_1: () => 'https://198.51.100.1/',
  ip_cert_mismatch: () => 'https://185.199.108.153/',
  ip_cert_valid: () => 'https://1.1.1.1/favicon.ico',
  mixed_content_http: () => 'http://neverssl.com/',
};

/**
 * Probe each target a few times, one request at a time.
 *
 * Parameters
 * ----------
 * targets
 *     Object of name to a function that returns a fresh address.
 * show
 *     Called with a progress line.
 *
 * Returns
 * -------
 * A promise of an object of name to raw probe records.
 */
async function probeAll(targets, show) {
  const raw = {};
  for (const [name, make] of Object.entries(targets)) {
    raw[name] = [];
    for (let i = 0; i < REPEATS; i++) {
      show(`${name} ${i + 1}/${REPEATS}`);
      raw[name].push(await probeFetch(bust(make()), TIMEOUT));
    }
  }
  return raw;
}

/**
 * Download two sizes from Cloudflare's speed endpoint and read Resource
 * Timing, with and without a Range header.
 *
 * Parameters
 * ----------
 * show
 *     Called with a progress line.
 *
 * Returns
 * -------
 * A promise of per-download records with the Mbps estimate from duration.
 */
async function speed(show) {
  const out = [];
  for (const [bytes, range] of [[1000000, null], [5000000, null], [1000000, 'bytes=0-1023']]) {
    show(`speed ${bytes}${range ? ' with Range' : ''}`);
    const url = bust(`https://speed.cloudflare.com/__down?bytes=${bytes}`);
    const extra = range ? { headers: { Range: range } } : {};
    const probe = await probeFetch(url, 30000, extra);
    const entry = await resourceEntry(url, 30000);
    out.push({ bytes, range, outcome: probe.outcome, fetch_resolved_ms: probe.t_ms, entry,
      est_mbps_from_duration: entry && entry.duration > 0 ? Math.round((bytes * 8) / (entry.duration * 10)) / 100 : null });
  }
  return out;
}

/**
 * Median of the successful control probes, the R0 baseline of plan 6.2.
 *
 * Parameters
 * ----------
 * raw
 *     Object of name to probe records for the control hosts.
 *
 * Returns
 * -------
 * The median time in ms, or null when no control answered.
 */
function baseline(raw) {
  const ts = Object.values(raw).flat().filter((r) => r.outcome === 'ok').map((r) => r.t_ms).sort((a, b) => a - b);
  return ts.length ? ts[Math.floor(ts.length / 2)] : null;
}

/**
 * Run everything and show the JSON result.
 */
async function run() {
  const state = document.getElementById('state');
  const show = (text) => { state.textContent = text; };
  document.getElementById('run').disabled = true;
  const conn = navigator.connection || {};
  const result = { tool: 'reachable-probe-lab-1', ua: navigator.userAgent, at: new Date().toISOString(),
    effective_type: conn.effectiveType || null, page_secure: window.isSecureContext };
  const controls = await probeAll(CONTROLS, show);
  const dead = await probeAll(DEAD, show);
  const r0 = baseline(controls);
  result.r0_ms = r0;
  result.summary = {};
  for (const [name, recs] of Object.entries({ ...controls, ...dead })) {
    const s = summarize(recs);
    for (const v of Object.values(s)) v.tau_median = r0 ? Math.round((v.median / r0) * 100) / 100 : null;
    result.summary[name] = { ...s, errors: [...new Set(recs.map((r) => r.error || r.type))] };
  }
  if (document.getElementById('speed').checked) result.speed = await speed(show);
  result.raw = { ...controls, ...dead };
  document.getElementById('out').textContent = JSON.stringify(result, null, 1);
  document.getElementById('copy').disabled = false;
  document.getElementById('run').disabled = false;
  show('done');
}

document.getElementById('run').addEventListener('click', () => {
  run().catch((err) => { document.getElementById('state').textContent = `error: ${err}`; });
});
document.getElementById('copy').addEventListener('click', async () => {
  const text = document.getElementById('out').textContent;
  try {
    await navigator.clipboard.writeText(text);
    document.getElementById('state').textContent = 'copied';
  } catch (err) {
    getSelection().selectAllChildren(document.getElementById('out'));
    document.getElementById('state').textContent = 'select and copy by hand';
  }
});
