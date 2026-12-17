/**
 * Serve the spike files to a Playwright page from disk, under any https
 * origin, so no server runs and the page can pose as the live host.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

/**
 * Answer requests to an origin with the files of the spikes folder.
 *
 * Parameters
 * ----------
 * page
 *     Playwright page.
 * origin
 *     Origin to serve, such as ``https://dohaison.github.io``.
 * base
 *     Path on that origin that maps to the spikes folder, such as
 *     ``/reachable/spikes/``.
 */
export async function serveSpikes(page, origin, base) {
  await page.route(`${origin}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith(base)) return route.fulfill({ status: 404, body: "" });
    let file = path.join(ROOT, decodeURIComponent(url.pathname.slice(base.length)));
    if (!file.startsWith(ROOT)) return route.fulfill({ status: 403, body: "" });
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({
      status: 200,
      contentType: TYPES[path.extname(file)] || "application/octet-stream",
      body: fs.readFileSync(file),
    });
  });
}
