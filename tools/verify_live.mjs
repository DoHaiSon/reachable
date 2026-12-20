/**
 * Live accuracy verification against Playwright Chromium.
 *
 * Runs four checks using the real engine (src/engine/run.js) and the built
 * site (dist/ under /reachable/):
 *   (a) Real-network sweep across all 181 services (prints verdict counts).
 *   (b) Simulated network block (connectionrefused) -> reports "blocked".
 *   (c) Simulated adblocker (CDP Network.setBlockedURLs) on Facebook, X,
 *       TikTok and Reddit -> reports "unknown" with reason "client_blocked".
 *   (d) Simulated captive portal (all requests return 200 including .invalid)
 *       -> baseline.intercepted === true.
 *
 * Usage: npm run build && npm run verify:live
 */
import assert from "node:assert/strict";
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

const DOH_HOSTS = new Set(["cloudflare-dns.com", "dns.google", "dns.alidns.com"]);
const ADBLOCK_TARGETS = ["facebook", "x", "tiktok", "reddit"];
const NETBLOCK_TARGETS = ["facebook", "x", "tiktok", "reddit"];

const VERIFY_HTML = `<!doctype html>
<meta charset="utf-8">
<title>Reachable verify</title>
<script type="module">
  import { createEngine } from "/__verify/src/engine/run.js";
  const registry = await fetch("/__verify/registry.json").then((r) => r.json());
  window.__registry = registry;
  window.__runVerify = (options = {}, engineOptions = {}) => new Promise((resolve, reject) => {
    const engine = createEngine({ registry, ...engineOptions });
    const services = {};
    let baseline = null;
    let end = null;
    const handle = engine.start(options, (event) => {
      if (event.type === "baseline") baseline = event;
      else if (event.type === "service") services[event.service] = event;
      else if (event.type === "end") end = event;
    });
    handle.done.then(() => {
      const counts = { ok: 0, likely_ok: 0, partial: 0, blocked: 0, unknown: 0, provider_rejects: 0 };
      for (const entry of Object.values(services)) {
        const v = entry.verdict?.verdict || "unknown";
        counts[v] = (counts[v] || 0) + 1;
      }
      const resourceCount = globalThis.performance?.getEntriesByType?.("resource")?.length ?? null;
      resolve({ baseline, end, services, counts, total: Object.keys(services).length, resourceCount });
    }, reject);
  });
  window.__ready = true;
</script>`;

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
 * Start a local HTTP server for dist/ (under /reachable/) and /__verify/.
 *
 * Returns
 * -------
 * Promise of {server, origin}.
 */
async function startServer() {
  const server = createServer((req, res) => {
    const urlPath = (req.url || "/").split("?")[0];
    if (urlPath === "/__verify/" || urlPath === "/__verify") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(VERIFY_HTML);
      return;
    }
    if (urlPath === "/__verify/registry.json") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      res.end(readFileSync(REGISTRY_PATH));
      return;
    }
    if (urlPath.startsWith("/__verify/src/engine/")) {
      const file = safeFile(SRC_ENGINE_DIR, urlPath.slice("/__verify/src/engine/".length));
      if (!file) { res.writeHead(404); res.end("Not found"); return; }
      res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" });
      res.end(readFileSync(file));
      return;
    }
    if (urlPath.startsWith("/reachable/")) {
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
 * Open a fresh verify page in Chromium.
 *
 * Parameters
 * ----------
 * browser
 *     Playwright Browser.
 * origin
 *     Local server origin.
 * setup
 *     Optional async callback receiving {context, page}.
 *
 * Returns
 * -------
 * Promise of {context, page}.
 */
async function openVerifyPage(browser, origin, setup) {
  const context = await browser.newContext();
  const page = await context.newPage();
  if (setup) await setup({ context, page });
  await page.goto(`${origin}/__verify/`);
  await page.waitForFunction(() => window.__ready === true);
  return { context, page };
}

/**
 * Answer a route as a healthy DNS or HTTPS probe response.
 *
 * Parameters
 * ----------
 * route
 *     Playwright Route.
 */
function fulfillOk(route) {
  const host = new URL(route.request().url()).hostname;
  if (DOH_HOSTS.has(host)) {
    return route.fulfill({
      status: 200,
      contentType: "application/dns-json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ Status: 0, Answer: [{ type: 1, data: "192.0.2.1" }] }),
    });
  }
  return route.fulfill({ status: 204 });
}

/**
 * Collect all registry hostnames belonging to the given service ids.
 *
 * Parameters
 * ----------
 * registry
 *     Parsed registry JSON.
 * ids
 *     Service id list.
 *
 * Returns
 * -------
 * Array of hostnames.
 */
function hostsFor(registry, ids) {
  const wanted = new Set(ids);
  return [...new Set(registry.hosts.filter((h) => wanted.has(h.service)).map((h) => h.host))];
}

/**
 * Run all four live verification checks.
 */
async function main() {
  assert.ok(existsSync(join(DIST_DIR, "index.html")), "dist/index.html missing; run npm run build first");
  const registry = JSON.parse(readFileSync(REGISTRY_PATH, "utf8"));
  const { server, origin } = await startServer();
  const browser = await chromium.launch();
  let failed = false;

  const check = async (name, fn) => {
    try {
      await fn();
    } catch (error) {
      failed = true;
      console.error(`FAIL [${name}]: ${error.message}`);
    }
  };

  try {
    // Quick smoke check that the built site renders 18 category cards cleanly.
    await check("dist smoke", async () => {
      const context = await browser.newContext();
      const page = await context.newPage();
      const pageErrors = [];
      page.on("pageerror", (err) => pageErrors.push(err.message));
      try {
        await page.goto(`${origin}/reachable/?demo&fake-speed=0.05`);
        await page.locator(".cat-card").nth(17).waitFor({ timeout: 15000 });
        const count = await page.locator(".cat-card").count();
        assert.equal(count, 18, `expected 18 category cards, got ${count}`);
        assert.deepEqual(pageErrors, [], `unexpected page errors: ${pageErrors.join("; ")}`);
        console.log(`PASS [dist smoke]: built site renders ${count} category cards with 0 page errors`);
      } finally {
        await context.close();
      }
    });

    // (a) Real-network sweep across all 181 services.
    await check("(a) real-network sweep", async () => {
      const { context, page } = await openVerifyPage(browser, origin);
      try {
        const res = await page.evaluate(() => window.__runVerify({ mode: "full" }));
        console.log(
          `INFO [(a) real-network sweep]: offline=${res.end.offline} baseline_r0=${res.baseline?.r0 ?? "n/a"}ms `
          + `intercepted=${res.baseline?.intercepted ?? "n/a"} total=${res.total} `
          + `resourceEntries=${res.resourceCount} counts=${JSON.stringify(res.counts)}`,
        );
        if (res.end.offline) {
          console.log("INFO [(a) real-network sweep]: environment appears offline (no outbound network)");
          return;
        }
        assert.equal(res.total, registry.services.length, `expected ${registry.services.length} services, got ${res.total}`);
        assert.equal(res.baseline?.intercepted, false, "expected intercepted=false on real network");
        const nonOk = Object.entries(res.services)
          .filter(([, entry]) => entry.verdict.verdict !== "ok")
          .map(([id, entry]) => `${id}:${entry.verdict.verdict}(${entry.verdict.reason})`);
        if (nonOk.length) console.log(`INFO [(a) non-ok]: ${nonOk.join(", ")}`);
        console.log(`PASS [(a) real-network sweep]: swept all ${res.total} services`);
      } finally {
        await context.close();
      }
    });

    // (b) Simulated network block (connectionrefused) -> reports "blocked".
    await check("(b) simulated network block", async () => {
      const blockedHosts = new Set(hostsFor(registry, NETBLOCK_TARGETS));
      const { context, page } = await openVerifyPage(browser, origin, async ({ page: p }) => {
        await p.route((url) => url.hostname !== "127.0.0.1", (route) => {
          const host = new URL(route.request().url()).hostname;
          if (blockedHosts.has(host) || host.endsWith(".invalid")) return route.abort("connectionrefused");
          return fulfillOk(route);
        });
      });
      try {
        const res = await page.evaluate(() => window.__runVerify({ mode: "full", categories: ["social"] }));
        for (const id of NETBLOCK_TARGETS) {
          const entry = res.services[id];
          assert.ok(entry, `missing service result for ${id}`);
          assert.equal(
            entry.verdict.verdict,
            "blocked",
            `${id} expected "blocked" on connectionrefused, got ${JSON.stringify(entry.verdict)} hints=${JSON.stringify(entry.planes.map((p) => p.hint))}`,
          );
        }
        const falseBlocked = Object.entries(res.services)
          .filter(([id, entry]) => !NETBLOCK_TARGETS.includes(id) && entry.verdict.verdict === "blocked")
          .map(([id]) => id);
        assert.deepEqual(falseBlocked, [], `unexpected blocked services: ${falseBlocked.join(", ")}`);
        console.log(`PASS [(b) simulated network block]: ${NETBLOCK_TARGETS.join(", ")} reported "blocked"`);
      } finally {
        await context.close();
      }
    });

    // (c) Simulated adblocker (CDP Network.setBlockedURLs) -> unknown / client_blocked.
    await check("(c) simulated adblocker", async () => {
      const blockedHosts = hostsFor(registry, ADBLOCK_TARGETS);
      const { context, page } = await openVerifyPage(browser, origin, async ({ context: ctx, page: p }) => {
        await p.route((url) => url.hostname !== "127.0.0.1", (route) => {
          const host = new URL(route.request().url()).hostname;
          if (host.endsWith(".invalid")) return route.abort("connectionrefused");
          return fulfillOk(route);
        });
        const cdp = await ctx.newCDPSession(p);
        await cdp.send("Network.enable");
        await cdp.send("Network.setBlockedURLs", { urls: blockedHosts.map((h) => `*://${h}/*`) });
      });
      try {
        const res = await page.evaluate(() => window.__runVerify({ mode: "full", categories: ["social"] }));
        for (const id of ADBLOCK_TARGETS) {
          const entry = res.services[id];
          assert.ok(entry, `missing service result for ${id}`);
          assert.equal(
            entry.verdict.verdict,
            "unknown",
            `${id} expected "unknown", got ${JSON.stringify(entry.verdict)} planes=${JSON.stringify(entry.planes)}`,
          );
          assert.equal(entry.verdict.reason, "client_blocked", `${id} expected reason "client_blocked"`);
          assert.equal(entry.verdict.excluded, true, `${id} expected excluded=true`);
        }
        console.log(`PASS [(c) simulated adblocker]: ${ADBLOCK_TARGETS.join(", ")} reported unknown/client_blocked`);
      } finally {
        await context.close();
      }
    });

    // (d) Simulated captive portal (all requests return 200 including .invalid).
    await check("(d) simulated captive portal", async () => {
      const { context, page } = await openVerifyPage(browser, origin, async ({ page: p }) => {
        await p.route((url) => url.hostname !== "127.0.0.1", (route) => (
          route.fulfill({ status: 200, contentType: "text/html", body: "portal" })
        ));
      });
      try {
        const res = await page.evaluate(() => window.__runVerify({ mode: "full", categories: ["search"] }));
        assert.equal(res.baseline?.intercepted, true, `expected intercepted=true, got ${JSON.stringify(res.baseline)}`);
        console.log(`PASS [(d) simulated captive portal]: baseline intercepted=${res.baseline.intercepted} r0=${res.baseline.r0}ms`);
      } finally {
        await context.close();
      }
    });
  } finally {
    await browser.close();
    server.close();
  }

  if (failed) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
