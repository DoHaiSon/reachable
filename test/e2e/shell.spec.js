// Smoke test of the three pages: header, footer, no sideways scroll, language
// swap in place, theme button, no error in the console (a CSP block shows up
// there), right to left layout, and the static shell without JavaScript.
import { expect, test } from "@playwright/test";

const PAGES = [["", "nav.check"], ["how.html", "nav.how"], ["about.html", "nav.about"]];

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

for (const [path] of PAGES) {
  test(`page /${path || "index.html"} draws the shell without errors`, async ({ page }, info) => {
    const errors = watchErrors(page);
    if (path === "") {
      await page.route((url) => url.hostname !== "localhost", (route) => {
        const parsed = new URL(route.request().url());
        if (parsed.hostname === "speed.cloudflare.com" && parsed.pathname === "/meta") {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            headers: { "access-control-allow-origin": "*" },
            body: JSON.stringify({ clientIp: "203.0.113.10", country: "US", city: "Testville", asn: 64496, asOrganization: "TestNet" }),
          });
        }
        return route.fulfill({ status: 204 });
      });
    }
    await page.goto(path);
    await expect(page.locator("#site-header .brand")).toBeVisible();
    await expect(page.locator("#site-footer .foot-line")).toBeVisible();
    await expect(page.locator("#site-footer .foot-link")).toHaveCount(3);
    await expect(page.locator("canvas.bg-canvas")).toBeVisible();
    await expect(page.locator("#main h1")).toBeVisible();
    if (path === "") {
      await expect(page.locator("#splash")).toHaveCount(1);
      await expect(page.locator(".hero-chips .hero-chip")).toHaveCount(4);
    } else if (path === "how.html") {
      await expect(page.locator("#splash")).toHaveCount(0);
      const heroSvg = page.locator(".visual-stage svg");
      await expect(heroSvg).toBeVisible();
      const heroBox = await heroSvg.boundingBox();
      expect(heroBox.width).toBeGreaterThan(0);
      expect(heroBox.height).toBeGreaterThan(0);
      await expect(page.locator(".steps-grid > li")).toHaveCount(3);
      await expect(page.locator(".step-visual svg")).toHaveCount(3);
      for (const mini of await page.locator(".step-visual svg").all()) {
        const box = await mini.boundingBox();
        expect(box.width).toBeGreaterThan(0);
        expect(box.height).toBeGreaterThan(0);
      }
      await expect(page.locator(".legend-grid > li")).toHaveCount(4);
      await expect(page.locator(".limits-grid > li")).toHaveCount(3);
      expect(await page.evaluate(() => document.body.innerText)).not.toMatch(/filedrop|file drop/i);
    } else if (path === "about.html") {
      await expect(page.locator("#splash")).toHaveCount(0);
      const heroSvg = page.locator(".visual-stage svg");
      await expect(heroSvg).toBeVisible();
      const heroBox = await heroSvg.boundingBox();
      expect(heroBox.width).toBeGreaterThan(0);
      expect(heroBox.height).toBeGreaterThan(0);
      await expect(page.locator(".highlights-grid > li")).toHaveCount(4);
      await expect(page.locator(".credits-card")).toBeVisible();
      await expect(page.locator(".links-grid > a")).toHaveCount(3);
      expect(await page.evaluate(() => document.body.innerText)).not.toMatch(/filedrop|file drop/i);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, "no sideways scroll").toBeLessThanOrEqual(0);
    const phone = info.project.use.viewport.width <= 640;
    if (!phone && info.project.use.viewport.width >= 1024) {
      const barBox = await page.locator("#site-header .bar").boundingBox();
      expect(barBox.width, "compact desktop navbar").toBeLessThan(900);
    }
    await expect(page.locator("#tabbar")).toBeVisible({ visible: phone });
    await expect(page.locator(".mainnav")).toBeVisible({ visible: !phone });
    await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveCount(1);
    expect(errors).toEqual([]);
  });
}

test("language switches between English and Vietnamese without a reload", async ({ page }) => {
  await page.goto("how.html");
  await page.evaluate(() => { window.__sameDocument = true; });
  const title = page.locator("#main h1");
  await expect(title).toHaveText("How it works");
  await page.locator("#lang").selectOption("vi");
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await expect(title).toHaveText("Cách hoạt động");
  await expect(page.locator("#tabbar .tab.active, .mainnav .navlink.active").first()).toHaveText("Cách hoạt động");
  expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem("reachable.lang"))).toBe("vi");
  await page.locator("#lang").selectOption("en");
  await expect(title).toHaveText("How it works");
  expect(await page.evaluate(() => window.__sameDocument)).toBe(true);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("theme button cycles System, Light, Dark and the choice survives a reload", async ({ page }) => {
  await page.goto("?no-splash");
  await expect(page.locator("#splash")).toBeHidden({ timeout: 5000 });
  const button = page.locator(".theme-btn");
  const root = page.locator("html");
  await expect(button).toHaveAttribute("data-mode", "system");
  await expect(root).not.toHaveAttribute("data-theme", /.+/);
  await button.click();
  await expect(root).toHaveAttribute("data-theme", "light");
  await button.click();
  await expect(root).toHaveAttribute("data-theme", "dark");
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute("content", "#000000");
  await page.reload();
  await expect(root).toHaveAttribute("data-theme", "dark");
  await page.locator(".theme-btn").click();
  await expect(root).not.toHaveAttribute("data-theme", /.+/);
  expect(await page.evaluate(() => localStorage.getItem("reachable.theme"))).toBeNull();
});

test("the check page fills its list after the first paint", async ({ page }) => {
  await page.route((url) => url.hostname !== "localhost", (route) => route.fulfill({ status: 204 }));
  await page.goto("");
  const list = page.locator('[data-section="services"]');
  await expect(list).toHaveAttribute("data-state", "ready");
  await expect(list).toHaveAttribute("aria-busy", "false");
});

test("right to left text mirrors the header and footer without sideways scroll", async ({ page }) => {
  await page.goto("about.html");
  await page.evaluate(() => { document.documentElement.dir = "rtl"; });
  const width = page.viewportSize().width;
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, "no sideways scroll").toBeLessThanOrEqual(0);
  const brand = await page.locator("#site-header .brand").boundingBox();
  expect(brand.x + brand.width / 2, "brand on the right").toBeGreaterThan(width / 2);
  // On phones the footer is centred, so only wider screens show a side.
  if (width > 640) {
    const first = await page.locator("#site-footer .foot-line > :first-child").boundingBox();
    expect(first.x + first.width / 2, "footer starts on the right").toBeGreaterThan(width / 2);
  }
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the static shell is already on screen", async ({ page }) => {
    await page.goto("");
    await expect(page.locator("#site-header .brand")).toBeVisible();
    await expect(page.locator("#main h1")).toHaveText(/\S/);
    await expect(page.locator("#site-footer .foot-link")).toHaveCount(3);
    await expect(page.locator('[data-section="services"] .loading')).toBeVisible();
  });
});
