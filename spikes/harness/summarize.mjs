/**
 * Print markdown tables from results/*.json.
 * Usage: node summarize.mjs [results dir]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), 'results');
const runs = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && !f.includes('route'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));

/**
 * Format one kind's summary as "outcome n: median (p10 to p90) ms".
 *
 * Parameters
 * ----------
 * s
 *     The summary object from probe-core summarize().
 *
 * Returns
 * -------
 * A short text cell.
 */
function cell(s) {
  if (!s) return '';
  return Object.entries(s).map(([o, v]) => `${o} ${v.n}: ${v.median} (${v.p10}-${v.p90})`).join('<br>');
}

const kinds = [...new Set(runs.flatMap((r) => Object.keys(r.s1_summary || {})))];
console.log(`| kind | ${runs.map((r) => r.engine).join(' | ')} |`);
console.log(`|---|${runs.map(() => '---').join('|')}|`);
for (const k of kinds) console.log(`| ${k} | ${runs.map((r) => cell(r.s1_summary[k])).join(' | ')} |`);
console.log('\nError names per kind');
for (const r of runs) console.log(r.engine, JSON.stringify(r.s1_errors));
console.log('\nS2');
for (const r of runs) {
  const s = r.s2;
  console.log(r.engine, 'fetch', s.fetches.map((f) => `${f.outcome}/${f.t_ms}`).join(','), 'ws', s.ws.outcome,
    'img', s.img.outcome, 'control', s.control.outcome, 'server saw', JSON.stringify(s.server_saw));
}
console.log('\nS6');
console.log('| engine | TAO | bytes | expected ms | fetch resolved ms | duration | responseStart | transferSize | encodedBodySize | Mbps from duration | true Mbps |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|');
for (const r of runs) {
  for (const d of r.s6.downloads) {
    const e = d.entry || {};
    console.log(`| ${r.engine} | ${d.tao} | ${d.bytes} | ${d.expected_ms} | ${d.fetch_resolved_ms} | ${e.duration ?? 'none'} | ${e.responseStart ?? ''} | ${e.transferSize ?? ''} | ${e.encodedBodySize ?? ''} | ${d.est_mbps_from_duration ?? ''} | ${r.s6.rate_mbps} |`);
  }
}
for (const r of runs) console.log(r.engine, 'Range no-cors:', JSON.stringify(r.s6.range_no_cors));
for (const f of fs.readdirSync(dir).filter((x) => x.includes('route'))) {
  console.log(`\n${f}`, fs.readFileSync(path.join(dir, f), 'utf8'));
}
