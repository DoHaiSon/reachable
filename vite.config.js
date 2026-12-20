import { defineConfig } from "vite";
import { renderShell } from "./src/shell.js";
import { seo } from "./tools/og/plugin.js";

// The site lives at https://dohaison.github.io/reachable/.
const BASE = "/reachable/";

// Content Security Policy (plan section 14). Only the built pages get it, so the
// dev server's own live-reload socket keeps working. connect-src stays open to
// any https and wss host because the probes reach hundreds of services, and to
// the page's own origin for the registry.
export const CSP = [
  "default-src 'self'",
  "script-src 'self' https://www.googletagmanager.com",
  "style-src 'self'",
  "img-src 'self' data: https://*.google-analytics.com https://*.googletagmanager.com",
  "connect-src 'self' https: wss:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const PAGES = ["index.html", "how.html", "about.html"];

export default defineConfig({
  base: BASE,
  build: {
    target: "es2022",
    sourcemap: false,
    rollupOptions: {
      input: PAGES.map((file) => new URL("./" + file, import.meta.url).pathname),
    },
  },
  plugins: [{
    // The shell is static HTML in every page, so it shows before any script runs.
    name: "shell",
    transformIndexHtml: { order: "pre", handler: (html) => renderShell(html) },
  }, seo(), {
    name: "csp",
    apply: "build",
    transformIndexHtml: (html) => html.replace(
      '<meta charset="utf-8">',
      `<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="${CSP}">`,
    ),
  }],
  test: {
    include: ["test/unit/**/*.test.js"],
    environment: "node",
  },
});
