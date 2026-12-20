// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import en from "../../src/i18n/en.js";
import vi from "../../src/i18n/vi.js";
import pagesEn from "../../src/i18n/pages-en.js";
import pagesVi from "../../src/i18n/pages-vi.js";
import { AUTHOR_NAME, AUTHOR_URL, DISCLAIMER_URL, REPO_URL, escapeHtml } from "../../src/shell.js";
import { aboutContentHtml, heroChipsHtml, howContentHtml } from "../../src/pages-content.js";

const placeholders = (text) => (String(text).match(/\{\w+\}/g) || []).sort().join(",");

const EXPECTED_ICONS = new Set([
  "blocked", "code", "external", "github", "globe", "info", "layers",
  "lock", "ok", "partial", "radar", "scale", "server", "shield", "unknown", "zap",
]);

function makeHelpers(dict = pagesEn) {
  const usedIcons = new Set();
  const usedKeys = new Set();
  const text = (tag, key, attrs = "") => {
    if (!(key in dict)) throw new Error(`Missing translation key: ${key}`);
    usedKeys.add(key);
    return `<${tag}${attrs ? " " + attrs : ""} data-i18n="${key}">${escapeHtml(dict[key])}</${tag}>`;
  };
  const icon = (name, size = 20, extraClass = "") => {
    usedIcons.add(name);
    return `<svg class="icon${extraClass ? " " + extraClass : ""}" data-icon="${escapeHtml(name)}" width="${size}" height="${size}" aria-hidden="true"></svg>`;
  };
  return {
    helpers: { text, icon, escapeHtml, AUTHOR_NAME, AUTHOR_URL, REPO_URL, DISCLAIMER_URL },
    usedIcons,
    usedKeys,
  };
}

describe("pages i18n dictionaries", () => {
  it("pages-en and pages-vi have identical keys, non-empty strings, same placeholders, and no semicolons", () => {
    const enKeys = Object.keys(pagesEn).sort();
    const viKeys = Object.keys(pagesVi).sort();
    expect(viKeys).toEqual(enKeys);
    expect(enKeys.length).toBeGreaterThanOrEqual(30);

    for (const key of enKeys) {
      expect(pagesEn[key].trim().length, `en ${key}`).toBeGreaterThan(0);
      expect(pagesVi[key].trim().length, `vi ${key}`).toBeGreaterThan(0);
      expect(placeholders(pagesVi[key]), `placeholders ${key}`).toBe(placeholders(pagesEn[key]));
      expect(pagesEn[key], `en semicolon ${key}`).not.toContain(";");
      expect(pagesVi[key], `vi semicolon ${key}`).not.toContain(";");
    }
  });

  it("is merged cleanly into en.js and vi.js", () => {
    for (const key of Object.keys(pagesEn)) {
      expect(Object.hasOwn(en, key), `en missing ${key}`).toBe(true);
      expect(Object.hasOwn(vi, key), `vi missing ${key}`).toBe(true);
      expect(en[key], `en value ${key}`).toBe(pagesEn[key]);
      expect(vi[key], `vi value ${key}`).toBe(pagesVi[key]);
    }
  });

  it("includes required hero chip, how, and about keys", () => {
    for (const key of ["chip.browser", "chip.coverage", "chip.noaccount", "chip.opensource"]) {
      expect(pagesEn[key]).toBeTruthy();
      expect(pagesVi[key]).toBeTruthy();
    }
    expect(Object.keys(pagesEn).some((k) => k.startsWith("how."))).toBe(true);
    expect(Object.keys(pagesEn).some((k) => k.startsWith("about."))).toBe(true);
  });
});

describe("pages-content HTML builders", () => {
  it("heroChipsHtml builds 4 feature pills with icons and data-i18n keys", () => {
    const { helpers, usedIcons, usedKeys } = makeHelpers();
    const html = heroChipsHtml(helpers);
    expect(html).not.toContain("undefined");

    const doc = new DOMParser().parseFromString(html, "text/html");
    const list = doc.querySelector("ul.hero-chips");
    expect(list).not.toBeNull();
    const items = [...list.querySelectorAll("li.hero-chip")];
    expect(items).toHaveLength(4);
    for (const item of items) {
      expect(item.querySelector("svg.icon")).not.toBeNull();
      const span = item.querySelector("[data-i18n]");
      expect(span).not.toBeNull();
      expect(pagesEn[span.dataset.i18n]).toBeTruthy();
    }
    expect([...usedKeys]).toEqual(["chip.browser", "chip.coverage", "chip.noaccount", "chip.opensource"]);
    for (const name of usedIcons) expect(EXPECTED_ICONS.has(name)).toBe(true);
  });

  it("howContentHtml builds 3 semantic info-sections (steps, legend, limits)", () => {
    const { helpers, usedIcons, usedKeys } = makeHelpers();
    const html = howContentHtml(helpers);
    expect(html).not.toContain("undefined");

    const doc = new DOMParser().parseFromString(html, "text/html");
    const heroSvg = doc.querySelector(".visual-stage svg.how-pipeline-svg");
    expect(heroSvg).not.toBeNull();
    expect(heroSvg.getAttribute("viewBox")).toBe("0 0 720 210");
    expect(doc.querySelector("style")).toBeNull();
    expect(html).not.toMatch(/\sstyle=/i);
    expect(html).not.toMatch(/filedrop|file drop/i);

    const sections = [...doc.querySelectorAll("section.wrap.info-section")];
    expect(sections).toHaveLength(3);

    const steps = [...sections[0].querySelectorAll(".steps-grid > li")];
    expect(steps).toHaveLength(3);
    for (const step of steps) {
      expect(step.querySelector("h3[data-i18n]")).not.toBeNull();
      expect(step.querySelector("p[data-i18n]")).not.toBeNull();
      expect(step.querySelector("svg.icon")).not.toBeNull();
      const miniSvg = step.querySelector(".step-visual svg");
      expect(miniSvg).not.toBeNull();
      expect(miniSvg.getAttribute("viewBox")).toBe("0 0 220 96");
    }

    const legendCards = [...sections[1].querySelectorAll(".legend-grid > li")];
    expect(legendCards.map((c) => c.dataset.tone)).toEqual(["ok", "partial", "blocked", "unknown"]);
    for (const card of legendCards) {
      expect(card.querySelector(".badge[data-tone] [data-i18n]")).not.toBeNull();
      expect(card.querySelector("p[data-i18n]")).not.toBeNull();
    }

    const limits = [...sections[2].querySelectorAll(".limits-grid > li")];
    expect(limits).toHaveLength(3);
    for (const limit of limits) {
      expect(limit.querySelector("h3[data-i18n]")).not.toBeNull();
      expect(limit.querySelector("p[data-i18n]")).not.toBeNull();
      expect(limit.querySelector("svg.icon")).not.toBeNull();
    }

    for (const el of doc.querySelectorAll("[data-i18n]")) {
      const key = el.dataset.i18n;
      expect(pagesEn[key], `en ${key}`).toBeTruthy();
      expect(pagesVi[key], `vi ${key}`).toBeTruthy();
    }
    expect(usedKeys.size).toBeGreaterThan(10);
    for (const name of usedIcons) expect(EXPECTED_ICONS.has(name)).toBe(true);
  });

  it("aboutContentHtml builds 3 semantic info-sections (highlights, credits, links)", () => {
    const { helpers, usedIcons, usedKeys } = makeHelpers();
    const html = aboutContentHtml(helpers);
    expect(html).not.toContain("undefined");

    const doc = new DOMParser().parseFromString(html, "text/html");
    const heroSvg = doc.querySelector(".visual-stage svg.about-privacy-svg");
    expect(heroSvg).not.toBeNull();
    expect(heroSvg.getAttribute("viewBox")).toBe("0 0 720 210");
    expect(doc.querySelector("style")).toBeNull();
    expect(html).not.toMatch(/\sstyle=/i);
    expect(html).not.toMatch(/filedrop|file drop/i);

    const sections = [...doc.querySelectorAll("section.wrap.info-section")];
    expect(sections).toHaveLength(3);

    const highlights = [...sections[0].querySelectorAll(".highlights-grid > li")];
    expect(highlights).toHaveLength(4);

    const creditsCard = sections[1].querySelector(".credits-card");
    expect(creditsCard).not.toBeNull();
    expect(creditsCard.querySelectorAll(".credits-list > li")).toHaveLength(3);

    const links = [...sections[2].querySelectorAll(".links-grid > a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      AUTHOR_URL,
      REPO_URL,
      DISCLAIMER_URL,
    ]);
    for (const link of links) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toContain("noopener");
    }
    expect(links[0].getAttribute("rel")).toBe("author noopener");
    expect(links[0].textContent).toContain(AUTHOR_NAME);

    for (const el of doc.querySelectorAll("[data-i18n]")) {
      const key = el.dataset.i18n;
      expect(pagesEn[key], `en ${key}`).toBeTruthy();
      expect(pagesVi[key], `vi ${key}`).toBeTruthy();
    }
    expect(usedKeys.size).toBeGreaterThan(10);
    for (const name of usedIcons) expect(EXPECTED_ICONS.has(name)).toBe(true);
  });

  it("escapes custom AUTHOR_NAME and URLs passed in helpers", () => {
    const { helpers } = makeHelpers();
    const html = aboutContentHtml({
      ...helpers,
      AUTHOR_NAME: '<script>alert("x")</script>',
      AUTHOR_URL: 'https://example.com/?a=1&b="2"',
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(html).toContain("https://example.com/?a=1&amp;b=&quot;2&quot;");
  });

  it("renders cleanly with Vietnamese dictionary via helpers without File Drop references", () => {
    const { helpers } = makeHelpers(pagesVi);
    const combined = heroChipsHtml(helpers) + howContentHtml(helpers) + aboutContentHtml(helpers);
    expect(combined).toContain("Chạy ngay trên trình duyệt");
    expect(combined).toContain("Đo nền &amp; kiểm tra đánh chặn");
    expect(combined).toContain("Miễn phí &amp; Mã nguồn mở");
    expect(combined).toContain("Trình duyệt");
    expect(combined).toContain("Không có máy chủ");
    expect(combined).not.toMatch(/filedrop|file drop/i);
  });
});
