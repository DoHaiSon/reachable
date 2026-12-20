import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import {
  AUTHOR_NAME,
  AUTHOR_URL,
  LICENSE_URL,
  OG_HEIGHT,
  OG_WIDTH,
  PAGES,
  SITE,
  SITE_NAME,
  headTags,
  previewSvg,
} from "../../tools/og/plugin.js";

const PAGE_FILES = ["index.html", "how.html", "about.html"];
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Extract the ``content`` or ``href`` attribute of a matching HTML tag.
 *
 * Parameters
 * ----------
 * html
 *     HTML markup to search.
 * pattern
 *     Regular expression with the attribute value in capture group 1.
 *
 * Returns
 * -------
 * The matched attribute value, or ``null`` when absent.
 */
function pick(html, pattern) {
  const match = pattern.exec(html);
  return match ? match[1] : null;
}

/**
 * Check that a string is a valid absolute HTTPS URL under the site origin.
 *
 * Parameters
 * ----------
 * value
 *     URL candidate string.
 * prefix
 *     Required leading URL prefix.
 */
function expectSiteUrl(value, prefix = SITE) {
  expect(value).toBeTruthy();
  const parsed = new URL(value);
  expect(parsed.protocol).toBe("https:");
  expect(value.startsWith(prefix)).toBe(true);
}

/**
 * Read pixel width and height from a PNG buffer's IHDR chunk.
 *
 * Parameters
 * ----------
 * buffer
 *     Raw PNG file bytes.
 *
 * Returns
 * -------
 * Object containing ``width`` and ``height``.
 */
function pngSize(buffer) {
  expect(buffer.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/**
 * Assert all required Open Graph, Twitter Card, canonical, image and JSON-LD
 * metadata tags exist and agree in an HTML string.
 *
 * Parameters
 * ----------
 * html
 *     HTML head markup for one page.
 * file
 *     Page file name (``index.html``, ``how.html``, or ``about.html``).
 */
function assertPageHead(html, file) {
  const page = PAGES[file];
  const expectedUrl = `${SITE}${page.path}`;
  const expectedImagePrefix = `${SITE}${page.image}?v=`;

  expect(pick(html, /<link rel="canonical" href="([^"]+)">/)).toBe(expectedUrl);
  expect(pick(html, /<link rel="alternate" type="text\/plain" href="([^"]+)" title="LLMs\.txt">/)).toBe(`${SITE}llms.txt`);
  expect(pick(html, /<meta name="author" content="([^"]+)">/)).toBe(AUTHOR_NAME);
  expect(pick(html, /<meta property="og:type" content="([^"]+)">/)).toBe("website");
  expect(pick(html, /<meta property="og:site_name" content="([^"]+)">/)).toBe(SITE_NAME);
  expect(pick(html, /<meta property="og:title" content="([^"]+)">/)).toBe(page.title);
  expect(pick(html, /<meta property="og:description" content="([^"]+)">/)).toBeTruthy();
  expect(pick(html, /<meta property="og:url" content="([^"]+)">/)).toBe(expectedUrl);
  expect(pick(html, /<meta property="og:locale" content="([^"]+)">/)).toBe("en_US");
  expect(pick(html, /<meta property="og:image:type" content="([^"]+)">/)).toBe("image/png");
  expect(pick(html, /<meta property="og:image:width" content="([^"]+)">/)).toBe(String(OG_WIDTH));
  expect(pick(html, /<meta property="og:image:height" content="([^"]+)">/)).toBe(String(OG_HEIGHT));
  expect(pick(html, /<meta property="og:image:alt" content="([^"]+)">/)).toBe(page.alt);

  expect(pick(html, /<meta name="twitter:card" content="([^"]+)">/)).toBe("summary_large_image");
  expect(pick(html, /<meta name="twitter:title" content="([^"]+)">/)).toBe(page.title);
  expect(pick(html, /<meta name="twitter:description" content="([^"]+)">/)).toBeTruthy();
  expect(pick(html, /<meta name="twitter:image:alt" content="([^"]+)">/)).toBe(page.alt);

  const ogImage = pick(html, /<meta property="og:image" content="([^"]+)">/);
  const secureImage = pick(html, /<meta property="og:image:secure_url" content="([^"]+)">/);
  const twitterImage = pick(html, /<meta name="twitter:image" content="([^"]+)">/);
  const imageSrc = pick(html, /<link rel="image_src" href="([^"]+)">/);

  for (const img of [ogImage, secureImage, twitterImage, imageSrc]) {
    expectSiteUrl(img, expectedImagePrefix);
    expect(new URL(img).searchParams.get("v")).toMatch(/^[0-9a-f]{10}$/);
  }
  expect(secureImage).toBe(ogImage);
  expect(twitterImage).toBe(ogImage);
  expect(imageSrc).toBe(ogImage);

  const ldRaw = pick(html, /<script type="application\/ld\+json">([^<]+)<\/script>/);
  expect(ldRaw).toBeTruthy();
  const ld = JSON.parse(ldRaw);
  expect(ld["@context"]).toBe("https://schema.org");
  expect(ld["@type"]).toBe("WebApplication");
  expect(ld.name).toBe(page.title);
  expect(ld.url).toBe(expectedUrl);
  expect(ld.description).toBe(page.description);
  expect(ld.license).toBe(LICENSE_URL);
  expect(ld.isAccessibleForFree).toBe(true);
  expect(ld.offers).toEqual({ "@type": "Offer", price: "0", priceCurrency: "USD" });
  expect(ld.author).toEqual({ "@type": "Person", name: AUTHOR_NAME, url: AUTHOR_URL });
  expect(ld.image).toBe(ogImage);
}

describe("OG metadata tags", () => {
  it("generates complete metadata for all three pages", () => {
    for (const file of PAGE_FILES) {
      assertPageHead(headTags(file).join("\n"), file);
    }
  });

  it("embeds the Reachable logo and site label in every preview SVG", () => {
    for (const file of PAGE_FILES) {
      const svg = previewSvg(PAGES[file], "dohaison.github.io/reachable");
      expect(svg).toContain('width="1200" height="630"');
      expect(svg).toContain("dohaison.github.io/reachable");
      expect(svg).toContain("#161b24");
      expect(svg).toContain("#059669");
      expect(svg).toContain("#34d399");
      expect(svg).not.toContain("#0060d0");
      expect(svg).toContain("187");
      expect(svg).not.toMatch(/filedrop|file drop/i);
    }
  });

  it("returns no tags for an unknown HTML file", () => {
    expect(headTags("missing.html")).toEqual([]);
  });
});

describe("OG build output", () => {
  let outDir;

  beforeAll(async () => {
    outDir = mkdtempSync(join(tmpdir(), "reachable-og-test-"));
    await build({
      logLevel: "silent",
      build: { outDir, emptyOutDir: true },
    });
  }, 30000);

  afterAll(() => {
    if (outDir) rmSync(outDir, { recursive: true, force: true });
  });

  it("injects tags into every built page while keeping CSP intact", () => {
    for (const file of PAGE_FILES) {
      const html = readFileSync(join(outDir, file), "utf8");
      assertPageHead(html, file);
      expect(html).toContain('<meta http-equiv="Content-Security-Policy"');
      expect(html).not.toContain("unsafe-inline");
    }
  });

  it("emits 1200 x 630 PNG preview images for all three pages", () => {
    for (const file of PAGE_FILES) {
      const imgPath = join(outDir, PAGES[file].image);
      expect(existsSync(imgPath), imgPath).toBe(true);
      const buffer = readFileSync(imgPath);
      expect(pngSize(buffer)).toEqual({ width: OG_WIDTH, height: OG_HEIGHT });
    }
  });

  it("emits robots.txt, sitemap.xml and llms.txt", () => {
    const robots = readFileSync(join(outDir, "robots.txt"), "utf8");
    expect(robots).toContain(`Sitemap: ${SITE}sitemap.xml`);
    const sitemap = readFileSync(join(outDir, "sitemap.xml"), "utf8");
    for (const file of PAGE_FILES) {
      expect(sitemap).toContain(`<loc>${SITE}${PAGES[file].path}</loc>`);
    }
    const llmsPath = join(outDir, "llms.txt");
    expect(existsSync(llmsPath), llmsPath).toBe(true);
    const llms = readFileSync(llmsPath, "utf8");
    expect(llms).toContain("# Reachable");
    expect(llms).not.toContain(";");
    expect(llms).not.toMatch(/filedrop|file drop/i);
  });
});
