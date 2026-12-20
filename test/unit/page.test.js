// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Repository root: vitest runs from it.
const ROOT = process.cwd();

/**
 * Load one of the HTML pages, drawn the way Vite draws it, into the jsdom
 * document and run src/page.js on it.
 *
 * Parameters
 * ----------
 * file
 *     HTML file name at the repository root.
 *
 * Returns
 * -------
 * The page module.
 */
async function loadPage(file) {
  const { renderShell } = await import("../../src/shell.js");
  const html = renderShell(readFileSync(join(ROOT, file), "utf8"));
  document.documentElement.innerHTML = html.replace(/^<!DOCTYPE html>\s*<html[^>]*>/i, "").replace(/<\/html>\s*$/i, "");
  document.documentElement.dataset.page = /data-page="(\w+)"/.exec(html)[1];
  return import("../../src/page.js");
}

describe("page shell", () => {
  let mod;
  beforeAll(async () => {
    localStorage.clear();
    await loadPage("how.html");
    mod = await import("../../src/shell.js");
  });

  it("names the page from data-page", () => {
    expect(mod.pageName("how")).toBe("how");
    expect(mod.pageName("nope")).toBe("check");
    expect(mod.pageName(undefined)).toBe("check");
  });

  it("builds the header with three links and marks the current one", () => {
    const links = [...document.querySelectorAll(".mainnav a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["./", "how.html", "about.html"]);
    expect(links.map((a) => a.textContent)).toEqual(["Check", "How it works", "About"]);
    expect(document.querySelector(".mainnav a.active").getAttribute("aria-current")).toBe("page");
    expect(document.querySelectorAll("#tabbar a.tab")).toHaveLength(3);
  });

  it("builds the one-line footer with links that open in a new tab", () => {
    const pills = [...document.querySelectorAll("#site-footer .foot-link")];
    expect(pills.map((a) => a.getAttribute("href"))).toEqual([mod.AUTHOR_URL, mod.REPO_URL, mod.DISCLAIMER_URL]);
    for (const a of pills) {
      expect(a.getAttribute("target")).toBe("_blank");
      expect(a.getAttribute("rel")).toContain("noopener");
    }
    expect(pills[0].getAttribute("rel")).toBe("author noopener");
    expect(pills[0].textContent).toBe("2026 Do Hai Son");
    expect(document.querySelector("#site-footer .foot-top")).not.toBeNull();
  });

  it("sets the text direction from the language", async () => {
    const { setLang } = await import("../../src/i18n/index.js");
    await setLang("en");
    expect(document.documentElement.dir).toBe("ltr");
  });

  it("swaps the language in place, keeping the same elements", async () => {
    const { setLang } = await import("../../src/i18n/index.js");
    const title = document.querySelector("#main h1");
    await setLang("vi", { save: true });
    expect(document.documentElement.lang).toBe("vi");
    expect(document.querySelector("#main h1")).toBe(title);
    expect(title.textContent).toBe("Cách hoạt động");
    expect(document.querySelector("#lang").value).toBe("vi");
    expect(localStorage.getItem("reachable.lang")).toBe("vi");
    await setLang("en", { save: true });
    expect(title.textContent).toBe("How it works");
  });

  it("cycles the theme button through System, Light and Dark", () => {
    const button = document.querySelector(".theme-btn");
    const root = document.documentElement;
    expect(button.dataset.mode).toBe("system");
    expect(button.getAttribute("aria-label")).toBe("Theme: System");
    button.click();
    expect(root.dataset.theme).toBe("light");
    expect(localStorage.getItem("reachable.theme")).toBe("light");
    button.click();
    expect(root.dataset.theme).toBe("dark");
    expect(button.getAttribute("aria-label")).toBe("Theme: Dark");
    const metas = [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.getAttribute("content"));
    expect(metas).toEqual(["#000000", "#000000"]);
    button.click();
    expect(root.hasAttribute("data-theme")).toBe(false);
    expect(localStorage.getItem("reachable.theme")).toBeNull();
    expect([...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.getAttribute("content"))).toEqual(["#f2f2f7", "#000000"]);
  });

  it("mounts the interactive Liquid Glass canvas background once", () => {
    expect(document.querySelectorAll("canvas.bg-canvas")).toHaveLength(1);
    expect(document.querySelector("canvas.bg-canvas").getAttribute("aria-hidden")).toBe("true");
    expect(document.querySelector(".ambient-bg")).toBeNull();
  });
});

describe("pages", () => {
  it("all three load the theme script, the Google tag module and the page module", () => {
    for (const file of ["index.html", "how.html", "about.html"]) {
      const html = readFileSync(join(ROOT, file), "utf8");
      expect(html, file).toContain('<script src="/theme.js"></script>');
      expect(html, file).toContain('<script type="module" src="/src/gtag.js"></script>');
      expect(html, file).toContain('<script type="module" src="/src/page.js"></script>');
      expect(html, file).toContain('content="width=device-width, initial-scale=1, viewport-fit=cover"');
      expect(html, file).toContain('<meta name="referrer" content="no-referrer">');
      expect(html, file).not.toMatch(/<script>(?!<)/);
    }
    expect(readFileSync(join(ROOT, "index.html"), "utf8")).toContain('<script type="module" src="/src/main.js"></script>');
  });

  it("the CSP allows the Google tag and nothing else third-party for scripts", async () => {
    const { CSP } = await import("../../vite.config.js");
    expect(CSP).toContain("script-src 'self' https://www.googletagmanager.com;");
    expect(CSP).toContain("connect-src 'self' https: wss:");
    expect(CSP).toContain("img-src 'self' data: https://*.google-analytics.com https://*.googletagmanager.com");
    expect(CSP).not.toContain("unsafe-inline");
  });
});

describe("static shell", () => {
  it("fills every placeholder with English text and i18n keys", async () => {
    const { renderShell } = await import("../../src/shell.js");
    const html = renderShell(readFileSync(join(ROOT, "index.html"), "utf8"));
    expect(html).not.toContain('<header id="site-header"></header>');
    expect(html).not.toContain('<main id="main"></main>');
    expect(html).not.toContain('<footer id="site-footer"></footer>');
    expect(html).toContain('class="skip-link"');
    expect(html).toContain('data-i18n="nav.check">Check<');
    expect(html).toContain('data-section="services"');
    expect(html).toContain('class="hero-chips"');
    expect(html).not.toContain('data-i18n="check.lead"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('tabindex="-1"');
    const howHtml = renderShell(readFileSync(join(ROOT, "how.html"), "utf8"));
    expect(howHtml).toContain('class="steps-grid"');
    expect(howHtml).toContain('class="legend-grid"');
    expect(howHtml).toContain('class="limits-grid"');
    const aboutHtml = renderShell(readFileSync(join(ROOT, "about.html"), "utf8"));
    expect(aboutHtml).toContain("about-privacy-svg");
    expect(aboutHtml).not.toContain("highlights-grid");
    expect(aboutHtml).not.toContain("credits-card");
    expect(aboutHtml).toContain('class="links-grid"');
  });

  it("lists only languages that have a translation", async () => {
    const { renderShell } = await import("../../src/shell.js");
    const html = renderShell(readFileSync(join(ROOT, "about.html"), "utf8"));
    const codes = [...html.matchAll(/<option value="(\w+)"/g)].map((m) => m[1]);
    expect(codes).toEqual(["en", "vi"]);
  });

  it("escapes text", async () => {
    const { escapeHtml } = await import("../../src/shell.js");
    expect(escapeHtml('<a href="x">&\'</a>')).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;");
  });
});
