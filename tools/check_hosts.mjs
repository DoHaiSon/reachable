/**
 * Audit registry probe hosts inside real Playwright Chromium.
 *
 * Serves src/engine/ and public/registry/registry.json from an ephemeral local
 * HTTP server (plus dist/ when present) so probeHost runs directly in Chromium
 * with requestfailed tracking.
 *
 * Usage:
 *   node tools/check_hosts.mjs
 *   node tools/check_hosts.mjs --service ieee,openreview,epicgames,udemy,wechat
 */
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const DIST_DIR = join(ROOT, "dist");
const SRC_ENGINE_DIR = join(ROOT, "src", "engine");
const REGISTRY_PATH = join(ROOT, "public", "registry", "registry.json");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const HARD_ERROR_RE = /ERR_BLOCKED_BY_RESPONSE|ERR_BLOCKED_BY_ORB|ERR_NAME_NOT_RESOLVED/;
const CERT_ERROR_RE = /ERR_CERT_AUTHORITY_INVALID/;
const PROBE_TIMEOUT_MS = 6000;
const CONCURRENCY = 8;

const AUDIT_HTML = `<!doctype html>
<meta charset="utf-8">
<title>Reachable host audit</title>
<script type="module">
  import { probeHost, probeUdp } from "/__check/src/engine/probe.js";
  import { targetsOf } from "/__check/src/engine/run.js";
  window.__probeTarget = async (row, timeoutMs) => {
    const [target] = targetsOf([row]);
    if (target.type === "stun") {
      const res = await probeUdp({
        timeoutMs: Math.min(timeoutMs, 3500),
        stunServers: [\`stun:\${target.host}:\${target.port || 3478}\`],
      });
      if (!res) {
        return {
          host: target.host,
          plane: target.plane,
          type: "stun",
          outcome: "unknown",
          hint: "no_webrtc",
          attempt: 0,
          t_ms: 0,
        };
      }
      return { ...res, host: target.host, plane: target.plane };
    }
    return probeHost(target, { timeoutMs });
  };
  window.__ready = true;
</script>`;

/**
 * Parse --service filter flags from CLI arguments.
 *
 * Parameters
 * ----------
 * argv
 *     Command-line arguments after the script path.
 *
 * Returns
 * -------
 * Array of requested service IDs, or null to audit every service.
 */
function parseArgs(argv) {
  let raw = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--service" && i + 1 < argv.length) {
      raw = argv[i + 1];
      i += 1;
    } else if (arg.startsWith("--service=")) {
      raw = arg.slice("--service=".length);
    }
  }
  if (raw === null) return null;
  const ids = raw.split(",").map((part) => part.trim()).filter(Boolean);
  return ids.length ? [...new Set(ids)] : null;
}

/**
 * Safely resolve a file path inside baseDir, rejecting path traversal.
 *
 * Parameters
 * ----------
 * baseDir
 *     Allowed root directory.
 * relPath
 *     URL path relative to baseDir.
 *
 * Returns
 * -------
 * Absolute path inside baseDir, or null if invalid or missing.
 */
function safeFile(baseDir, relPath) {
  const clean = decodeURIComponent(relPath.split("?")[0]).replace(/^\/+/, "");
  const full = resolve(baseDir, clean);
  if (!full.startsWith(baseDir + "/") && full !== baseDir) return null;
  return existsSync(full) ? full : null;
}

/**
 * Start an ephemeral local HTTP server for src/engine/, registry, and dist/.
 *
 * Returns
 * -------
 * Promise of {server, origin}.
 */
async function startServer() {
  const server = createServer((req, res) => {
    const urlPath = (req.url || "/").split("?")[0];
    if (urlPath === "/__check/" || urlPath === "/__check") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(AUDIT_HTML);
      return;
    }
    if (urlPath === "/__check/registry.json") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end(readFileSync(REGISTRY_PATH));
      return;
    }
    if (urlPath.startsWith("/__check/src/engine/")) {
      const file = safeFile(SRC_ENGINE_DIR, urlPath.slice("/__check/src/engine/".length));
      if (!file) { res.writeHead(404); res.end("Not found"); return; }
      res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
      res.end(readFileSync(file));
      return;
    }
    if (existsSync(DIST_DIR) && urlPath.startsWith("/reachable/")) {
      const sub = urlPath.slice("/reachable/".length) || "index.html";
      const file = safeFile(DIST_DIR, sub);
      if (!file) { res.writeHead(404); res.end("Not found"); return; }
      res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
      res.end(readFileSync(file));
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  });
  await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const { port } = server.address();
  return { server, origin: `http://127.0.0.1:${port}` };
}

/**
 * Detect whether a host belongs to GitHub for VM proxy cert warnings.
 *
 * Parameters
 * ----------
 * serviceId
 *     Service identifier from the registry.
 * host
 *     Hostname being audited.
 *
 * Returns
 * -------
 * True for GitHub service hosts.
 */
function isGithubHost(serviceId, host) {
  return serviceId === "github"
    || host === "github.com"
    || host.endsWith(".github.com")
    || host.endsWith(".githubusercontent.com")
    || host.endsWith(".githubassets.com");
}

/**
 * Build a key matching requestfailed events to a specific probe row.
 *
 * Parameters
 * ----------
 * row
 *     Registry host row.
 *
 * Returns
 * -------
 * Key containing scheme, hostname and optional port.
 */
function failureKeyForRow(row) {
  const scheme = (row.protocol || (row.plane === "realtime" ? "ws" : "https")) === "ws" ? "ws" : "https";
  return `${scheme}://${row.host}${Number.isInteger(row.port) ? `:${row.port}` : ""}`;
}

/**
 * Run probeHost on a list of host rows with bounded concurrency.
 *
 * Parameters
 * ----------
 * page
 *     Playwright Page running AUDIT_HTML.
 * items
 *     Array of {service, row} entries.
 * failedByHost
 *     Map from hostname to recorded Chromium error strings.
 *
 * Returns
 * -------
 * Array of audit result records.
 */
async function runAudit(page, items, failedByHost) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      const { service, row } = items[idx];
      const failKey = failureKeyForRow(row);
      const beforeLen = (failedByHost.get(failKey) || []).length;
      const probe = await page.evaluate(
        ([targetRow, timeoutMs]) => window.__probeTarget(targetRow, timeoutMs),
        [row, PROBE_TIMEOUT_MS],
      );
      const errors = (failedByHost.get(failKey) || []).slice(beforeLen);
      results[idx] = {
        serviceId: service.id,
        geoRestricted: Boolean(service.geo_restricted),
        host: row.host,
        plane: row.plane,
        type: probe.type,
        port: row.port || null,
        subprotocol: row.subprotocol || null,
        outcome: probe.outcome,
        hint: probe.hint,
        attempt: probe.attempt,
        t_ms: probe.t_ms,
        errors: [...new Set(errors)],
      };
    }
  }

  const workers = Array.from({ length: Math.min(CONCURRENCY, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

/**
 * Main CLI entrypoint for auditing registry probe hosts.
 */
async function main() {
  const filterIds = parseArgs(process.argv.slice(2));
  const registry = JSON.parse(readFileSync(REGISTRY_PATH, "utf8"));
  const serviceMap = new Map(registry.services.map((s) => [s.id, s]));

  let services = registry.services;
  if (filterIds) {
    const missing = filterIds.filter((id) => !serviceMap.has(id));
    if (missing.length) {
      console.error(`Unknown service id(s): ${missing.join(", ")}`);
      process.exit(1);
    }
    services = filterIds.map((id) => serviceMap.get(id));
  }

  const wanted = new Set(services.map((s) => s.id));
  const items = registry.hosts
    .filter((row) => wanted.has(row.service))
    .map((row) => ({ service: serviceMap.get(row.service), row }));

  const { server, origin } = await startServer();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const failedByHost = new Map();
    page.on("requestfailed", (req) => {
      const errorText = req.failure()?.errorText;
      if (!errorText) return;
      try {
        const u = new URL(req.url());
        const scheme = u.protocol === "wss:" ? "ws" : "https";
        const key = `${scheme}://${u.hostname}${u.port ? `:${u.port}` : ""}`;
        if (!failedByHost.has(key)) failedByHost.set(key, []);
        failedByHost.get(key).push(errorText);
      } catch {
        // Ignore non-URL failures.
      }
    });

    await page.goto(`${origin}/__check/`);
    await page.waitForFunction(() => window.__ready === true);
    const results = await runAudit(page, items, failedByHost);

    const okCount = results.filter((r) => r.outcome === "ok").length;
    const hardFailures = [];
    const warnings = [];
    const notes = [];

    for (const r of results) {
      if (r.outcome === "ok") continue;
      const errSummary = r.errors.length ? r.errors.join(", ") : "no requestfailed error";
      const portSuffix = r.port ? `:${r.port}` : "";
      const subSuffix = r.subprotocol ? `(${r.subprotocol})` : "";
      const line = `${r.serviceId} ${r.host} [${r.plane}/${r.type}${portSuffix}${subSuffix}] outcome=${r.outcome} hint=${r.hint} attempt=${r.attempt} t=${r.t_ms}ms (${errSummary})`;
      const hasHardError = r.errors.some((err) => HARD_ERROR_RE.test(err));
      const hasCertWarn = isGithubHost(r.serviceId, r.host) && r.errors.some((err) => CERT_ERROR_RE.test(err));
      if (hasCertWarn) {
        warnings.push(`WARN [vm-proxy-cert]: ${line}`);
      } else if (hasHardError && !r.geoRestricted) {
        hardFailures.push(`FAIL: ${line}`);
      } else if (r.geoRestricted) {
        notes.push(`GEO: ${line}`);
      } else {
        notes.push(`INFO: ${line}`);
      }
    }

    console.log(
      `Host audit: services=${services.length} hosts=${results.length} ok=${okCount} `
      + `non_ok=${results.length - okCount} hard_fail=${hardFailures.length} warn=${warnings.length}`,
    );
    for (const line of warnings) console.warn(line);
    for (const line of notes) console.log(line);
    for (const line of hardFailures) console.error(line);

    await context.close();
    if (hardFailures.length > 0) process.exit(1);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
