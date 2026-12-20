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

  await expect(page.locator(".ip-bar")).toBeVisible();
  await expect(page.locator(".ip-addr")).toHaveText("203.0.113.42");
  await expect(page.locator(".cat-card")).toHaveCount(18);
  await expect(page.locator(".summary-line")).not.toHaveText("Checking your network…", { timeout: 25000 });
  await expect(page.locator('.cat-card[data-label="waiting"], .cat-card[data-label="checking"]')).toHaveCount(0, { timeout: 25000 });
  await expect(page.locator('.summary-actions .btn.primary:has-text("Check again")')).toBeVisible({ timeout: 25000 });
  expect(await overflow(page), "results").toBeLessThanOrEqual(0);

  await page.locator('.cat-card[data-cat="social"]').click();
  const panel = page.locator("dialog.panel");
  await expect(panel).toBeVisible();
  const link = panel.locator('.tile[data-service="facebook"] .tile-link');
  await expect(link).toHaveAttribute("target", "_blank");
  await panel.locator('.tile[data-service="facebook"] .tile-info').click();
  await expect(panel.locator(".sheet-title")).toHaveText("Facebook");
  await expect(panel.locator(".plane")).not.toHaveCount(0);
  expect(await overflow(page), "panel").toBeLessThanOrEqual(0);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();

  expect(errors).toEqual([]);
});

test("touch targets on the check screen are at least 44 px", async ({ page }) => {
  await page.goto("?demo&fake-speed=0.05");
  await expect(page.locator('.summary-actions .btn.primary:has-text("Check again")')).toBeVisible({ timeout: 25000 });
  const small = await page.evaluate(() => [...document.querySelectorAll(".results button, .results .cat-card")]
    .filter((node) => node.offsetParent !== null)
    .map((node) => ({ name: node.textContent.trim() || node.getAttribute("aria-label"), box: node.getBoundingClientRect() }))
    .filter(({ box }) => box.height < 44)
    .map(({ name }) => name));
  expect(small).toEqual([]);
});
