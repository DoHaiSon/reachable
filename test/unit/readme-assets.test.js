import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ASSETS_DIR = join(ROOT, "docs", "assets");
const README_PATH = join(ROOT, "README.md");
const EXPECTED_SVGS = ["how-pipeline.svg", "probe-steps.svg", "privacy-sandbox.svg"];
const SVG_XMLNS = 'xmlns="http://www.w3.org/2000/svg"';

/**
 * Read a UTF-8 SVG file from ``docs/assets/``.
 *
 * Parameters
 * ----------
 * name
 *     File name inside ``docs/assets/``.
 *
 * Returns
 * -------
 * Raw SVG markup string.
 */
function readAsset(name) {
  return readFileSync(join(ASSETS_DIR, name), "utf8");
}

/**
 * Return any HTTP(S) URLs found in an SVG other than the standard SVG namespace.
 *
 * Parameters
 * ----------
 * svg
 *     Raw SVG markup string.
 *
 * Returns
 * -------
 * Array of unexpected URL substrings matching ``http://`` or ``https://``.
 */
function findUnexpectedHttpUrls(svg) {
  const withoutXmlns = svg.replaceAll(SVG_XMLNS, "");
  return withoutXmlns.match(/https?:\/\/[^\s"'<>)]*/gi) || [];
}

describe("README animated SVG assets", () => {
  const readme = readFileSync(README_PATH, "utf8");
  const svgFiles = existsSync(ASSETS_DIR)
    ? readdirSync(ASSETS_DIR).filter((file) => file.endsWith(".svg")).sort()
    : [];

  it("contains all expected SVG files and references every docs/assets/*.svg in README.md", () => {
    for (const file of EXPECTED_SVGS) {
      expect(existsSync(join(ASSETS_DIR, file)), `missing ${file}`).toBe(true);
    }
    expect(svgFiles.length).toBeGreaterThanOrEqual(EXPECTED_SVGS.length);
    for (const file of svgFiles) {
      expect(readme, `README missing reference to ${file}`).toContain(`docs/assets/${file}`);
    }
  });

  it("embeds self-contained CSS animations and dark-mode overrides without disallowed content", () => {
    for (const file of svgFiles) {
      const svg = readAsset(file);
      expect(svg, `${file} missing <svg`).toContain("<svg");
      expect(svg, `${file} missing xmlns`).toContain(SVG_XMLNS);
      expect(svg, `${file} missing @keyframes`).toContain("@keyframes");
      expect(svg, `${file} missing infinite`).toContain("infinite");
      expect(svg, `${file} missing dark mode override`).toContain("prefers-color-scheme: dark");
      expect(svg, `${file} contains <script`).not.toMatch(/<script/i);
      expect(svg, `${file} contains foreignObject`).not.toMatch(/foreignObject/i);
      expect(svg, `${file} contains File Drop reference`).not.toMatch(/filedrop|file drop/i);
      expect(svg, `${file} contains color-mix`).not.toMatch(/color-mix/i);
      expect(svg, `${file} contains CSS custom property reference`).not.toMatch(/var\(--/i);
      expect(findUnexpectedHttpUrls(svg), `${file} unexpected http URLs`).toEqual([]);
    }
  });

  it("keeps README.md free of disallowed references or semicolons and embeds SVGs with width 720", () => {
    expect(readme).not.toMatch(/filedrop|file drop/i);
    expect(readme).not.toContain("Adding a service");
    expect(readme).not.toContain("PROGRESS.md");
    expect(readme).not.toContain("?demo");
    expect(readme).not.toContain("share cards in");
    expect(readme).not.toContain(";");
    for (const file of EXPECTED_SVGS) {
      expect(readme).toMatch(new RegExp(`<img\\s+src="docs/assets/${file}"[^>]*width="720"`));
    }
  });
});
