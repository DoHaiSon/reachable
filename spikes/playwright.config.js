/**
 * Playwright setup of the UI spikes. No server: serve.js answers the page
 * requests from disk. Run from this folder:
 *
 *   npm install && npx playwright install chromium webkit firefox
 *   npx playwright test gtag            (S14)
 *   npx playwright test glass --workers=1   (S13)
 */
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: /\.spec\.js$/,
  workers: 1,
  reporter: [["list"]],
  use: { trace: "off" },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" } },
    { name: "firefox", testMatch: /csp\.spec\.js$/, use: { browserName: "firefox" } },
  ],
});
