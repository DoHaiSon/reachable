// Network simulation on the real engine (plan 10.3): every request to another
// site is answered by page.route, so a network that blocks categories, drops
// packets, blocks public DNS or is offline can be played back. It checks the
// category labels and that no service is called blocked unless its probes
// were failed. One viewport per browser, the logic does not depend on size.
import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";

const registry = JSON.parse(readFileSync(new URL("../../public/registry/registry.json", import.meta.url), "utf8"));
const DOH = new Set(["cloudflare-dns.com", "dns.google", "dns.alidns.com"]);
const CATS = ["games", "dev", "search"];

test.skip(({ viewport, colorScheme }) => viewport.width !== 1280 || colorScheme !== "light", "one size is enough");
test.describe.configure({ timeout: 60000 });

/**
 * Host names of the services of some categories.
 *
 * Parameters
 * ----------
 * categories
 *     Category ids.
 *
 * Returns
 * -------
 * Set of host names.
 */
function hostsOf(categories) {
  const ids = new Set(registry.services.filter((s) => categories.includes(s.category)).map((s) => s.id));
  return new Set(registry.hosts.filter((h) => ids.has(h.service)).map((h) => h.host));
}

/**
 * Answer every request to another site by a rule.
 *
 * Parameters
 * ----------
 * page
 *     The Playwright page.
 * rule
 *     Function(host) returning "ok", "fail" or "hang".
 *
 * Returns
 * -------
 * Set that fills with the hosts that were failed or dropped.
 */
async function simulate(page, rule) {
  const failed = new Set();
  await page.route((url) => url.hostname !== "localhost", (route) => {
    const parsed = new URL(route.request().url());
    const host = parsed.hostname;
    const answer = rule(host);
    if (answer === "hang") {
      failed.add(host);
      return;
    }
    if (answer === "fail") {
      failed.add(host);
      return route.abort("connectionrefused");
    }
    if (host === "speed.cloudflare.com" && parsed.pathname === "/meta") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({ clientIp: "203.0.113.10", country: "US", city: "Testville", asn: 64496, asOrganization: "TestNet" }),
      });
    }
    if (host === "api.db-ip.com" && parsed.pathname.startsWith("/v2/free/self")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify({ ipAddress: "203.0.113.10", countryCode: "US", city: "Testville" }),
      });
    }
    if (host === "www.cloudflare.com" && parsed.pathname === "/cdn-cgi/trace") {
      return route.fulfill({
        status: 200,
        contentType: "text/plain",
        headers: { "access-control-allow-origin": "*" },
        body: "ip=203.0.113.10\nloc=US\n",
      });
    }
    if (DOH.has(host)) {
      return route.fulfill({ status: 200, contentType: "application/dns-json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ Status: 0, Answer: [{ type: 1, data: "192.0.2.1" }] }) });
    }
    return route.fulfill({ status: 204 });
  });
  return failed;
}

/**
 * Open the check page with targeted categories (auto-starting full check) and
 * wait for it to finish.
 *
 * Parameters
 * ----------
 * page
 *     The Playwright page.
 * query
 *     Extra address query (without leading ?).
 */
async function runFull(page, query = "") {
  const qs = ["categories=" + CATS.join(","), query].filter(Boolean).join("&");
  await page.goto("?" + qs);
  await expect(page.locator('.summary-actions .btn.primary:has-text("Check again")')).toBeVisible({ timeout: 45000 });
  await expect(page.locator("#splash")).toBeHidden({ timeout: 5000 });
}

/**
 * Check every tile of a category: blocked only when one of its hosts was failed.
 *
 * Parameters
 * ----------
 * page
 *     The Playwright page.
 * id
 *     Category id.
 * failed
 *     Hosts the simulation failed.
 */
async function expectNoFalseBlock(page, id, failed) {
  await page.locator(`.cat-card[data-cat="${id}"]`).click();
  const panel = page.locator("dialog.panel");
  await expect(panel).toBeVisible();
  const blocked = await panel.locator('.tile[data-tone="blocked"]').evaluateAll((nodes) => nodes.map((n) => n.dataset.service));
  for (const service of blocked) {
    const hosts = registry.hosts.filter((h) => h.service === service).map((h) => h.host);
    expect(hosts.some((h) => failed.has(h)), service).toBe(true);
  }
  await page.keyboard.press("Escape");
  return blocked;
}

const label = (page, id) => page.locator(`.cat-card[data-cat="${id}"]`);

test("all open: every category mostly open, IP info and local icons load", async ({ page }) => {
  const errors = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(error.message));
  const failed = await simulate(page, () => "ok");
  await runFull(page);
  await expect(page.locator(".ip-addr")).toHaveText("203.0.113.10");
  await expect(page.locator(".ip-bar")).toContainText("Testville, US");
  await expect(page.locator(".ip-bar")).toContainText("TestNet");
  await expect(page.locator(".ip-bar")).toContainText("AS64496");
  await expect(page.locator(".ip-ping-val")).toHaveText(/^\d+ ms$/);
  await expect(page.locator(".summary-line")).toHaveText(/^All \d+ checked services are reachable$/);
  for (const id of CATS) await expect(label(page, id)).toHaveAttribute("data-label", "all_connected");
  // Verify bundled local icons render without broken images.
  await page.locator('.cat-card[data-cat="games"]').click();
  const panel = page.locator("dialog.panel");
  await expect(panel.locator("img.plate-img").first()).toBeVisible();
  const broken = await panel.locator("img.plate-img").evaluateAll(async (imgs) => {
    await Promise.all(imgs.map((img) => img.complete ? Promise.resolve() : new Promise((r) => { img.onload = r; img.onerror = r; })));
    return imgs.filter((img) => img.naturalWidth === 0).map((img) => img.getAttribute("src"));
  });
  expect(broken).toEqual([]);
  await page.keyboard.press("Escape");
  for (const id of CATS) expect(await expectNoFalseBlock(page, id, failed)).toEqual([]);
  expect(errors).toEqual([]);
});

test("games blocked and public DNS blocked: only games mostly blocked", async ({ page }) => {
  const games = hostsOf(["games"]);
  const failed = await simulate(page, (host) => (games.has(host) || DOH.has(host) ? "fail" : "ok"));
  await runFull(page);
  await expect(page.locator(".summary-line")).toHaveText(/^\d+ of \d+ services reachable, \d+ blocked$/);
  await expect(label(page, "games")).toHaveAttribute("data-label", "mostly_blocked");
  await expect(label(page, "dev")).toHaveAttribute("data-label", "all_connected");
  await expect(label(page, "search")).toHaveAttribute("data-label", "all_connected");
  for (const id of CATS) await expectNoFalseBlock(page, id, failed);
});

test("silent drop: games hang until the probe timeout", async ({ page }) => {
  const games = hostsOf(["games"]);
  const failed = await simulate(page, (host) => (games.has(host) ? "hang" : "ok"));
  await runFull(page, "probe-timeout=400");
  await expect(label(page, "games")).toHaveAttribute("data-label", "mostly_blocked");
  await expect(label(page, "dev")).toHaveAttribute("data-label", "all_connected");
  for (const id of CATS) await expectNoFalseBlock(page, id, failed);
});

test("offline: no connection, nothing blocked, IP unavailable", async ({ page }) => {
  await simulate(page, () => "fail");
  await runFull(page);
  await expect(page.locator(".summary-line")).toContainText("No connection");
  await expect(page.locator(".ip-bar")).toContainText("IP info unavailable");
  await expect(page.locator(".cat-grid")).toBeHidden();
  await expect(page.locator('.tile[data-tone="blocked"]')).toHaveCount(0);
});

test("demo runs say so", async ({ page }) => {
  await page.goto("?demo&fake-speed=0.05");
  await expect(page.locator("[data-demo]")).toContainText("Demo data");
});
