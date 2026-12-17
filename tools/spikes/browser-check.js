import { runAll } from './probe.js'

const output = document.getElementById('out')
const status = document.getElementById('status')
const only = new URLSearchParams(location.search).getAll('only')
const probes = (await (await fetch('./endpoints.json', { cache: 'no-store' })).json())
  .filter(probe => probe.browser !== false && (!only.length || only.includes(probe.id)))
const lines = []
status.textContent = `origin ${location.origin}, ${probes.length} probes`
await runAll(probes, result => {
  lines.push(`${result.verdict.padEnd(13)} ${String(result.status).padEnd(4)} ${result.id}`)
  output.textContent = lines.join('\n')
}).then(results => {
  status.textContent = `done, origin ${location.origin}, ${navigator.userAgent}`
  document.getElementById('json').textContent = JSON.stringify(results, null, 1)
})
