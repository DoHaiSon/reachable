// The check flow on the demo engine: immediate full check on load, IP strip,
// results that fill in step by step, a category sheet and a service's details.
// Each project runs it at its own size and colour scheme, so 320 px and dark are covered.
import { expect, test } from "@playwright/test";

/**
 * Collect console errors and page errors while a test runs.
 *
 * Parameters
 * ----------
 * page
 *     The Playwright page.
 *
 * Returns
 * -------
 * Array that fills with error messages.
 */
function watchErrors(page) {
  const errors = [];
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

/**
 * How far the page scrolls sideways.
 *
 * Parameters
 * ----------
 * page
 *     The Playwright page.
 *
 * Returns
 * -------
 * Pixels of sideways scroll, 0 or less when there is none.
 */
function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

test("auto-starts full check with IP strip and fills results without sideways scroll", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("?demo&fake-speed=0.05");
  await expect(page.locator("#home")).toHaveCount(0);
  await expect(page.locator("#custom-host")).toHaveCount(0);

  await expect(page.locator("canvas.bg-canvas")).toBeVisible();
  await expect(page.locator(".ip-bar")).toBeVisible();
  await expect(page.locator(".ip-addr")).toHaveText("203.0.113.42");
  await expect(page.locator(".ip-bar")).toContainText("IPv4");
  await expect(page.locator(".ip-bar")).toContainText("Ho Chi Minh City");
  await expect(page.locator(".ip-bar")).toContainText("Example ISP");
  await expect(page.locator(".ip-bar")).toContainText("AS7552");
  await expect(page.locator(".ip-bar")).toContainText("Asia/Ho_Chi_Minh");
  await expect(page.locator(".cat-card")).toHaveCount(18);
  await expect(page.locator(".cat-card .cat-icon")).toHaveCount(18);
  await expect(page.locator(".worker-anim .worker-svg")).toHaveCount(1);
  await expect(page.locator(".loading-stage")).toHaveCount(0);
  await expect(page.locator("#splash")).toBeHidden({ timeout: 25000 });
  await expect(page.locator(".summary-line")).not.toHaveText("Checking your network…", { timeout: 25000 });
  await expect(page.locator('.cat-card[data-label="waiting"], .cat-card[data-label="checking"]')).toHaveCount(0, { timeout: 25000 });
  await expect(page.locator('.summary-actions .btn.primary:has-text("Check again")')).toBeVisible({ timeout: 25000 });
  await expect(page.locator(".summary-line")).toHaveText(/^\d+ of \d+ services reachable, \d+ blocked$/);
  await expect(page.locator(".summary-stats .badge").first()).toBeVisible();
  expect(await overflow(page), "results").toBeLessThanOrEqual(0);

  const viewport = page.viewportSize();
  await page.locator('.cat-card[data-cat="social"]').click();
  const panel = page.locator("dialog.panel");
  await expect(panel).toBeVisible();
  await expect(panel.locator(".sheet-cat-icon")).toBeVisible();

  const tiles = panel.locator(".tile");
  await expect(tiles.first()).toBeVisible();
  if (viewport.width <= 640) {
    // Mobile bottom sheet must not collapse: sheet body and visible tiles have positive height inside the viewport.
    const sheetCheck = await page.evaluate(() => {
      const body = document.querySelector("dialog.panel .sheet-body");
      const bodyBox = body.getBoundingClientRect();
      const tileBoxes = [...document.querySelectorAll("dialog.panel .tile")].map((t) => {
        const b = t.getBoundingClientRect();
        return { height: b.height, y: b.y, bottom: b.y + b.height };
      });
      return {
        vh: window.innerHeight,
        bodyHeight: bodyBox.height,
        bodyBottom: bodyBox.y + bodyBox.height,
        tileBoxes,
      };
    });
    expect(sheetCheck.bodyHeight, "mobile sheet-body height").toBeGreaterThanOrEqual(180);
    expect(sheetCheck.bodyBottom, "mobile sheet-body inside viewport").toBeLessThanOrEqual(sheetCheck.vh + 1);
    expect(sheetCheck.tileBoxes.length, "mobile tiles rendered").toBeGreaterThan(0);
    expect(sheetCheck.tileBoxes[0].height, "first mobile tile height").toBeGreaterThan(0);
    expect(sheetCheck.tileBoxes[0].bottom, "first mobile tile inside viewport").toBeLessThanOrEqual(sheetCheck.vh);
  } else {
    // Tablet & desktop modal renders multiple columns responsively.
    const cols = await page.evaluate(() => {
      const xs = [...document.querySelectorAll("dialog.panel .tile")].map((t) => Math.round(t.getBoundingClientRect().x));
      return new Set(xs).size;
    });
    expect(cols, "desktop/tablet modal column count").toBeGreaterThanOrEqual(2);
    if (viewport.width >= 1200) {
      expect(cols, "wide PC modal renders 3 columns").toBeGreaterThanOrEqual(3);
    }
  }

  // No service badge may overflow its tile link at any viewport width.
  const overflowingBadges = await page.evaluate(() => [...document.querySelectorAll("dialog.panel .tile")]
    .map((tile) => {
      const link = tile.querySelector(".tile-link");
      const badge = tile.querySelector(".badge");
      if (!link || !badge) return null;
      const lb = link.getBoundingClientRect();
      const bb = badge.getBoundingClientRect();
      if (bb.width === 0 || bb.height === 0) return null;
      const overflows = bb.left < lb.left - 1 || bb.right > lb.right + 1;
      return overflows ? { service: tile.dataset.service, badge: badge.textContent.trim(), badgeRight: bb.right, linkRight: lb.right } : null;
    })
    .filter(Boolean));
  expect(overflowingBadges, "badges stay inside tile-link").toEqual([]);

  const link = panel.locator('.tile[data-service="facebook"] .tile-link');
  await expect(link).toHaveAttribute("target", "_blank");
  await panel.locator('.tile[data-service="facebook"] .tile-info').click();
  await expect(panel.locator(".sheet-title")).toHaveText("Facebook");
  await expect(panel.locator(".plane")).not.toHaveCount(0);
  await expect(panel.locator(".plane-host").first()).toBeVisible();
  expect(await overflow(page), "panel").toBeLessThanOrEqual(0);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();

  expect(errors).toEqual([]);
});

test("shows full-screen splash on initial load and dismisses smoothly when skipped", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("?demo&fake-speed=1");
  await expect(page.locator("#splash")).toBeVisible();
  await expect(page.locator("#splash .stage-worker-svg")).toBeVisible();
  await expect(page.locator("#splash-status")).toHaveText(/\S+/);
  expect(await overflow(page), "splash").toBeLessThanOrEqual(0);
  await page.locator("#splash-skip").click();
  await expect(page.locator("#splash")).toBeHidden({ timeout: 5000 });
  await expect(page.locator(".ip-bar")).toBeVisible();
  await expect(page.locator(".summary")).toBeVisible();
  await expect(page.locator(".cat-grid")).toBeVisible();
  await expect(page.locator(".summary-line")).toHaveText("Checking your network…");
  await page.locator('.summary-actions .btn:has-text("Stop")').click();
  await expect(page.locator(".stopped-note")).toBeVisible();
  expect(errors).toEqual([]);
});

test("touch targets on the check screen are at least 44 px", async ({ page }) => {
  await page.goto("?demo&fake-speed=0.05");
  await expect(page.locator("#splash")).toBeHidden({ timeout: 25000 });
  await expect(page.locator('.summary-actions .btn.primary:has-text("Check again")')).toBeVisible({ timeout: 25000 });
  const small = await page.evaluate(() => [...document.querySelectorAll(".results button, .results .cat-card")]
    .filter((node) => node.offsetParent !== null)
    .map((node) => ({ name: node.textContent.trim() || node.getAttribute("aria-label"), box: node.getBoundingClientRect() }))
    .filter(({ box }) => box.height < 44)
    .map(({ name }) => name));
  expect(small).toEqual([]);
});

test("reuses finished check results across navigation and reruns on Check again", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("?demo&fake-speed=0.05");
  await expect(page.locator("#splash")).toBeHidden({ timeout: 25000 });
  await expect(page.locator('.summary-actions .btn.primary:has-text("Check again")')).toBeVisible({ timeout: 25000 });
  const summaryText = await page.locator(".summary-line").textContent();
  await expect(page.locator(".ip-addr")).toHaveText("203.0.113.42");

  await page.goto("how.html");
  await expect(page.locator("#main h1")).toBeVisible();

  await page.goto("?demo&fake-speed=0.05");
  await expect(page.locator("#splash")).toBeHidden({ timeout: 1000 });
  await expect(page.locator(".results")).toHaveAttribute("data-phase", "done");
  await expect(page.locator('.summary-actions .btn.primary:has-text("Check again")')).toBeVisible();
  await expect(page.locator(".summary-line")).toHaveText(summaryText);
  await expect(page.locator(".cat-card")).toHaveCount(18);
  await expect(page.locator(".ip-addr")).toHaveText("203.0.113.42");

  // Clicking Check again clears the cached run and starts a fresh check.
  await page.locator('.summary-actions .btn.primary:has-text("Check again")').click();
  await expect(page.locator(".results")).toHaveAttribute("data-phase", "running");
  await expect(page.locator(".summary-line")).toHaveText("Checking your network…");
  await expect(page.locator('.summary-actions .btn.primary:has-text("Check again")')).toBeVisible({ timeout: 25000 });
  expect(errors).toEqual([]);
});
