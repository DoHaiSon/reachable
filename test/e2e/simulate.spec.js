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
    const host = new URL(route.request().url()).hostname;
    const answer = rule(host);
    if (answer === "hang") {
      failed.add(host);
      return;
    }
    if (answer === "fail") {
      failed.add(host);
      return route.abort("connectionrefused");
    }
    if (DOH.has(host)) {
      return route.fulfill({ status: 200, contentType: "application/dns-json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ Status: 0, Answer: [{ type: 1, data: "192.0.2.1" }] }) });
    }
    return route.fulfill({ status: 204 });
  });
  return failed;
}

/**
 * Start a quick check of the given categories and wait for its end.
 *
 * Parameters
 * ----------
 * page
 *     The Playwright page.
 * query
 *     Extra address query.
 */
async function runQuick(page, query = "") {
  await page.goto(query);
  await expect(page.locator('[data-run="quick"]')).toBeEnabled();
  await page.locator("details.choose summary").click();
  await page.locator('[data-cats="none"]').click();
  for (const id of CATS) await page.locator(`.chip[data-cat="${id}"]`).click();
  await page.locator('[data-run="quick"]').click();
  await page.locator("dialog.confirm [data-start]").click();
  await expect(page.locator('.btn.primary:has-text("New check")')).toBeVisible({ timeout: 45000 });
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

test("all open: every category mostly open", async ({ page }) => {
  const failed = await simulate(page, () => "ok");
  await runQuick(page);
  for (const id of CATS) await expect(label(page, id)).toHaveAttribute("data-label", "mostly_open");
  for (const id of CATS) expect(await expectNoFalseBlock(page, id, failed)).toEqual([]);
});

test("games blocked and public DNS blocked: only games mostly blocked", async ({ page }) => {
  const games = hostsOf(["games"]);
  const failed = await simulate(page, (host) => (games.has(host) || DOH.has(host) ? "fail" : "ok"));
  await runQuick(page);
  await expect(label(page, "games")).toHaveAttribute("data-label", "mostly_blocked");
  await expect(label(page, "dev")).toHaveAttribute("data-label", "mostly_open");
  await expect(label(page, "search")).toHaveAttribute("data-label", "mostly_open");
  for (const id of CATS) await expectNoFalseBlock(page, id, failed);
});

test("silent drop: games hang until the probe timeout", async ({ page }) => {
  const games = hostsOf(["games"]);
  const failed = await simulate(page, (host) => (games.has(host) ? "hang" : "ok"));
  await runQuick(page, "?probe-timeout=400");
  await expect(label(page, "games")).toHaveAttribute("data-label", "mostly_blocked");
  await expect(label(page, "dev")).toHaveAttribute("data-label", "mostly_open");
  for (const id of CATS) await expectNoFalseBlock(page, id, failed);
});

test("offline: no connection, nothing blocked", async ({ page }) => {
  await simulate(page, () => "fail");
  await runQuick(page);
  await expect(page.locator(".summary-line")).toContainText("No connection");
  await expect(page.locator(".cat-grid")).toBeHidden();
  await expect(page.locator('.tile[data-tone="blocked"]')).toHaveCount(0);
});

test("demo runs say so", async ({ page }) => {
  await page.goto("?demo&fake-speed=0.05");
  await page.locator('[data-run="quick"]').click();
  await page.locator("dialog.confirm [data-start]").click();
  await expect(page.locator("[data-demo]")).toContainText("Demo data");
});
