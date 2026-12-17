/**
 * Local network lab for the browser spikes S1, S2, S6, S7.
 *
 * Starts every endpoint the lab page probes, a DNS stub, and a results
 * collector. Run setup-net.sh first (hosts file, DNS, packet drops).
 * Usage: node server.mjs [--expect N] (exit after N result posts)
 */
import https from 'node:https';
import http from 'node:http';
import net from 'node:net';
import dgram from 'node:dgram';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SPIKES = path.dirname(HERE);
const CERTS = path.join(HERE, 'certs');
const RESULTS = path.join(HERE, 'results');
const expect = Number(process.argv[process.argv.indexOf('--expect') + 1]) || 0;
const log = [];
let received = 0;

const labTls = { key: fs.readFileSync(path.join(CERTS, 'lab.key')), cert: fs.readFileSync(path.join(CERTS, 'lab.crt')) };
const otherTls = { key: fs.readFileSync(path.join(CERTS, 'other.key')), cert: fs.readFileSync(path.join(CERTS, 'other.crt')) };
const STATIC = {
  '/': [path.join(HERE, 'lab.html'), 'text/html'],
  '/lab.html': [path.join(HERE, 'lab.html'), 'text/html'],
  '/lab.js': [path.join(HERE, 'lab.js'), 'text/javascript'],
  '/probe-core.js': [path.join(SPIKES, 'probe-core.js'), 'text/javascript'],
  '/probe-lab.html': [path.join(SPIKES, 'probe-lab.html'), 'text/html'],
  '/probe-lab.js': [path.join(SPIKES, 'probe-lab.js'), 'text/javascript'],
};

/**
 * Handle one HTTP request on any lab web server.
 *
 * Parameters
 * ----------
 * req
 *     The incoming request.
 * res
 *     The response to write.
 * port
 *     The local port the request arrived on, for the log.
 */
function handle(req, res, port) {
  const u = new URL(req.url, `http://${req.headers.host || 'lab.test'}`);
  log.push({ at: Date.now(), host: u.hostname, port, path: u.pathname, range: req.headers.range || null });
  if (log.length > 500) log.shift();
  res.setHeader('Connection', 'close');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'POST' && u.pathname === '/results') return saveResults(req, res);
  if (STATIC[u.pathname]) {
    const [file, type] = STATIC[u.pathname];
    res.writeHead(200, { 'Content-Type': type });
    return res.end(fs.readFileSync(file));
  }
  if (u.pathname === '/log') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(log.filter((e) => e.at >= Number(u.searchParams.get('since') || 0))));
  }
  if (u.pathname === '/slow') {
    return setTimeout(() => { res.writeHead(200); res.end('slow'); }, Number(u.searchParams.get('ms') || 1500));
  }
  if (u.pathname === '/blob') return sendBlob(req, res, u);
  if (u.pathname === '/missing') { res.writeHead(404); return res.end('nope'); }
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('ok');
}

/**
 * Stream a body of a given size at a fixed rate, honouring a Range header.
 *
 * Parameters
 * ----------
 * req
 *     The incoming request.
 * res
 *     The response to write.
 * u
 *     The parsed request address with bytes, rate (bytes per second) and tao.
 */
function sendBlob(req, res, u) {
  let size = Number(u.searchParams.get('bytes') || 1048576);
  const rate = Number(u.searchParams.get('rate') || 2097152);
  const headers = { 'Content-Type': 'application/octet-stream' };
  if (u.searchParams.get('tao') === '1') headers['Timing-Allow-Origin'] = '*';
  const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
  let status = 200;
  if (m) {
    const end = Math.min(Number(m[2]), size - 1);
    headers['Content-Range'] = `bytes ${m[1]}-${end}/${size}`;
    size = end - Number(m[1]) + 1;
    status = 206;
  }
  headers['Content-Length'] = size;
  res.writeHead(status, headers);
  const chunk = 16384;
  let sent = 0;
  const tick = () => {
    if (sent >= size) return res.end();
    const n = Math.min(chunk, size - sent);
    sent += n;
    res.write(Buffer.alloc(n, 120));
    setTimeout(tick, (n / rate) * 1000);
  };
  tick();
}

/**
 * Store a posted result file under results/ and exit when all are in.
 *
 * Parameters
 * ----------
 * req
 *     The POST request whose body is the JSON result.
 * res
 *     The response to write.
 */
function saveResults(req, res) {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    const data = JSON.parse(body);
    const name = String(data.engine || 'unknown').replace(/[^a-z0-9_-]/gi, '_');
    fs.mkdirSync(RESULTS, { recursive: true });
    fs.writeFileSync(path.join(RESULTS, `${name}.json`), JSON.stringify(data, null, 1));
    res.writeHead(200);
    res.end('saved');
    console.log(`results saved: ${name}`);
    received += 1;
    if (expect && received >= expect) setTimeout(() => process.exit(0), 300);
  });
}

/**
 * Start a raw TCP listener with a given behaviour on accept.
 *
 * Parameters
 * ----------
 * host
 *     Address to bind.
 * port
 *     Port to bind.
 * onSocket
 *     Called with each accepted socket.
 */
function rawServer(host, port, onSocket) {
  net.createServer(onSocket).listen(port, host);
}

/**
 * Answer DNS queries: NXDOMAIN under nx.test, silence under nr.test,
 * NXDOMAIN for anything else so the lab never leaks lookups.
 *
 * Parameters
 * ----------
 * msg
 *     The raw query packet.
 * rinfo
 *     Sender address and port.
 * sock
 *     The UDP socket to answer on.
 */
function dnsAnswer(msg, rinfo, sock) {
  let i = 12;
  const labels = [];
  while (i < msg.length && msg[i] !== 0) { labels.push(msg.subarray(i + 1, i + 1 + msg[i]).toString()); i += msg[i] + 1; }
  const name = labels.join('.').toLowerCase();
  log.push({ at: Date.now(), dns: name });
  if (name === 'nr.test' || name.endsWith('.nr.test')) return;
  const qEnd = i + 5;
  const out = Buffer.from(msg.subarray(0, qEnd));
  out[2] = 0x81; out[3] = 0x83; // response, recursion available, NXDOMAIN
  out.writeUInt16BE(0, 6); out.writeUInt16BE(0, 8); out.writeUInt16BE(0, 10);
  sock.send(out, rinfo.port, rinfo.address);
}

const onReq = (port) => (req, res) => handle(req, res, port);
https.createServer(labTls, onReq(8443)).listen(8443, '127.0.0.1');
https.createServer(labTls, onReq(8443)).listen(8443, '127.0.0.2'); // S7: IP literal, name mismatch
https.createServer(otherTls, onReq(9444)).listen(9444, '127.0.0.1'); // certificate for other.test
http.createServer(onReq(8080)).listen(8080, '127.0.0.1'); // S2: plain http
rawServer('127.0.0.1', 9100, () => {}); // dropped by iptables before it gets here
rawServer('127.0.0.3', 9443, () => {}); // S7: IP literal, dropped by iptables
rawServer('127.0.0.1', 9101, () => {}); // accepts, never answers
rawServer('127.0.0.1', 9102, (s) => s.resetAndDestroy()); // RST right after accept
rawServer('127.0.0.1', 9104, (s) => s.end()); // FIN right after accept
rawServer('127.0.0.1', 9103, (s) => s.once('data', () => s.resetAndDestroy())); // RST after ClientHello
if (process.argv.includes('--dns')) {
  const sock = dgram.createSocket('udp4');
  sock.on('message', (m, r) => dnsAnswer(m, r, sock));
  sock.bind(53, '127.0.0.1');
}
console.log('lab up');
