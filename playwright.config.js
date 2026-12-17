/**
 * End to end tests of the built site against ``vite preview``.
 *
 * Default (pull requests): a smoke run in Chromium only, at 320 x 568 and
 * 1280 x 800, light and dark. ``E2E_FULL=1`` (Build site run by hand with full_e2e): Chromium,
 * Firefox and WebKit at the four viewports of plan 11.3, light and dark.
 * ``E2E_BROWSERS=chromium,firefox`` picks the browsers for a local run.
 */
import { defineConfig } from "@playwright/test";

const PORT = 4173;
const BASE_PATH = "/reachable/";
const PREVIEW = `npx vite preview --port ${PORT} --strictPort`;
const FULL = process.env.E2E_FULL === "1";

const VIEWPORTS = FULL
  ? [[320, 568], [390, 844], [768, 1024], [1280, 800]]
  : [[320, 568], [1280, 800]];
const BROWSERS = process.env.E2E_BROWSERS
  ? process.env.E2E_BROWSERS.split(",").map((name) => name.trim()).filter(Boolean)
  : FULL ? ["chromium", "firefox", "webkit"] : ["chromium"];
const SCHEMES = ["light", "dark"];

const projects = [];
for (const browserName of BROWSERS) {
  for (const [width, height] of VIEWPORTS) {
    for (const colorScheme of SCHEMES) {
      projects.push({
        name: `${browserName}-${width}x${height}-${colorScheme}`,
        use: { browserName, viewport: { width, height }, colorScheme },
      });
    }
  }
}

export default defineConfig({
  testDir: "test/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}${BASE_PATH}`,
    locale: "en-US",
    trace: "retain-on-failure",
  },
  projects,
  webServer: {
    command: process.env.CI ? PREVIEW : `npx vite build && ${PREVIEW}`,
    url: `http://localhost:${PORT}${BASE_PATH}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120000,
  },
});
