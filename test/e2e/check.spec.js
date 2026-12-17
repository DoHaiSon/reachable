// The check flow on the demo engine: home, the confirmation sheet, results that
// fill in step by step, a category sheet and a service's details. Each project
// runs it at its own size and colour scheme, so 320 px and dark are covered.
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

test("home, confirm, then results fill in without sideways scroll", async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto("?demo&fake-speed=0.05");
  const quick = page.locator('[data-run="quick"]');
  await expect(quick).toBeEnabled();
  expect(await overflow(page), "home").toBeLessThanOrEqual(0);

  await quick.click();
  const confirm = page.locator("dialog.confirm");
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText("IP address");
  await confirm.locator("[data-start]").click();
  await expect(confirm).toBeHidden();

  await expect(page.locator("#home")).toBeHidden();
  await expect(page.locator(".cat-card")).toHaveCount(18);
  await expect(page.locator(".summary-line")).not.toHaveText("Checking your network…", { timeout: 15000 });
  await expect(page.locator('.cat-card[data-label="waiting"], .cat-card[data-label="checking"]')).toHaveCount(0);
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

test("touch targets on the home screen are at least 44 px", async ({ page }) => {
  await page.goto("");
  await expect(page.locator('[data-run="quick"]')).toBeEnabled();
  await page.locator("details.choose summary").click();
  const small = await page.evaluate(() => [...document.querySelectorAll("#home button, #home summary, #home input")]
    .filter((node) => node.offsetParent !== null)
    .map((node) => ({ name: node.textContent.trim() || node.id, box: node.getBoundingClientRect() }))
    .filter(({ box }) => box.height < 44)
    .map(({ name }) => name));
  expect(small).toEqual([]);
});
