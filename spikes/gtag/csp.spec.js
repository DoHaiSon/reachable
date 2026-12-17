/**
 * Spike S14: the cfp style Google tag module under the planned CSP.
 *
 * The page is served from disk as if it were on the live host, so the
 * module takes its live path. Requests to Google never leave the browser:
 * the tag script is answered with stub-gtag.js (or, with ``REAL_GTAG`` set
 * to a saved copy of the real gtag.js, with that file), and every hit to
 * Google Analytics is recorded and aborted.
 *
 * A script from a host the CSP does not list is added last, as a control:
 * its violation shows the policy is on and the listener works.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { serveSpikes } from "../serve.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LIVE = "https://dohaison.github.io";
const BASE = "/reachable/spikes/";
const GOOGLE = /googletagmanager\.com|google-analytics\.com|analytics\.google\.com/;

/**
 * Open the page on a host, recording CSP violations, console lines and hits.
 *
 * Parameters
 * ----------
 * page
 *     Playwright page.
 * origin
 *     Origin to pose as.
 *
 * Returns
 * -------
 * ``{ hits, consoleLines }``, filled as the page runs.
 */
async function openPage(page, origin) {
  const hits = [];
  const consoleLines = [];
  page.on("console", (message) => consoleLines.push(`${message.type()}: ${message.text()}`));
  await page.addInitScript(() => {
    window.__violations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.__violations.push({ directive: event.effectiveDirective, blocked: event.blockedURI });
    });
  });
  await serveSpikes(page, origin, BASE);
  const tagBody = process.env.REAL_GTAG
    ? fs.readFileSync(process.env.REAL_GTAG)
    : fs.readFileSync(path.join(HERE, "stub-gtag.js"));
  await page.route("https://www.googletagmanager.com/gtag/js**", (route) => {
    hits.push(route.request().url());
    return route.fulfill({ status: 200, contentType: "text/javascript", body: tagBody });
  });
  await page.route(/^https:\/\/([a-z0-9-]+\.)*(google-analytics\.com|analytics\.google\.com|googletagmanager\.com)\/(?!gtag\/js)/, (route) => {
    hits.push(route.request().url());
    return route.abort();
  });
  await page.goto(`${origin}${BASE}gtag/`);
  return { hits, consoleLines };
}

test("the tag loads on the live host with no CSP violation", async ({ page, browserName }) => {
  test.setTimeout(30000);
  const { hits, consoleLines } = await openPage(page, LIVE);
  await page.waitForFunction(() => document.querySelector("script[src*='googletagmanager.com/gtag/js']"), null, { timeout: 8000 });
  if (!process.env.REAL_GTAG) await page.waitForFunction(() => window.__stubRan === true, null, { timeout: 5000 });
  await page.waitForTimeout(1500);

  // Control: a host the CSP does not list must be refused.
  await page.evaluate(() => {
    const script = document.createElement("script");
    script.src = "https://cdn.example.org/control.js";
    document.head.append(script);
  });
  await page.waitForFunction(() => window.__violations.some((item) => item.blocked.includes("example.org")), null, { timeout: 5000 });

  const violations = await page.evaluate(() => window.__violations);
  const dataLayer = await page.evaluate(() => (window.dataLayer || []).map((entry) => Array.from(entry)));
  const report = { browserName, hits, violations, dataLayer, consoleLines: consoleLines.filter((line) => /policy|refused|csp/i.test(line)) };
  fs.mkdirSync(path.join("test-results", "s14"), { recursive: true });
  fs.writeFileSync(path.join("test-results", "s14", `${browserName}.json`), JSON.stringify(report, null, 2));
  console.log(`s14 ${browserName} ${JSON.stringify(report)}`);

  expect(violations.filter((item) => GOOGLE.test(item.blocked))).toEqual([]);
  // A refused Google load names a Google host as the blocked address. The
  // control's line names the policy, which lists googletagmanager.com too.
  expect(consoleLines.filter((line) => /policy|refused/i.test(line) && !line.includes("example.org"))).toEqual([]);
  expect(hits.some((url) => url.includes("/gtag/js?id=G-F4TYWWTYBS"))).toBe(true);
  if (!process.env.REAL_GTAG) {
    expect(hits.some((url) => url.startsWith("https://region1.google-analytics.com/"))).toBe(true);
    expect(hits.some((url) => url.startsWith("https://www.google-analytics.com/collect"))).toBe(true);
  }
  const config = dataLayer.find((entry) => entry[0] === "config");
  expect(config[1]).toBe("G-F4TYWWTYBS");
  expect(config[2]).toEqual({ allow_google_signals: false, allow_ad_personalization_signals: false });
});

test("nothing loads off the live host", async ({ page }) => {
  const { hits } = await openPage(page, "https://preview.reachable.test");
  await page.waitForTimeout(2500);
  expect(hits).toEqual([]);
  expect(await page.evaluate(() => window.dataLayer)).toBeUndefined();
});
