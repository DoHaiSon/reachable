import { describe, expect, it } from "vitest";
import en from "../../src/i18n/en.js";
import { LANGUAGES, LANG_KEY, currentLang, detectLang, setLang, t } from "../../src/i18n/index.js";

/**
 * Placeholders in a text, sorted, as one string.
 *
 * Parameters
 * ----------
 * text
 *     A translation.
 *
 * Returns
 * -------
 * The ``{name}`` placeholders joined by commas.
 */
const placeholders = (text) => (String(text).match(/\{\w+\}/g) || []).sort().join(",");

describe("translations", () => {
  for (const [code] of LANGUAGES.filter(([item]) => item !== "en")) {
    it(`${code} has every key, the same placeholders, and nothing extra`, async () => {
      const dict = (await import(`../../src/i18n/${code}.js`)).default;
      expect(Object.keys(dict).sort()).toEqual(Object.keys(en).sort());
      for (const key of Object.keys(en)) {
        expect(placeholders(dict[key]), `${code} ${key}`).toBe(placeholders(en[key]));
        expect(dict[key].trim().length, `${code} ${key}`).toBeGreaterThan(0);
      }
    });
  }

  it("has no semicolons in any text", async () => {
    for (const [code] of LANGUAGES) {
      const dict = (await import(`../../src/i18n/${code}.js`)).default;
      for (const [key, text] of Object.entries(dict)) expect(text, `${code} ${key}`).not.toContain(";");
    }
  });

  it("prefers the saved choice, then the first supported browser language", () => {
    const saved = { getItem: (key) => (key === LANG_KEY ? "vi" : null) };
    const none = { getItem: () => null };
    const bogus = { getItem: () => "xx" };
    const blocked = { getItem() { throw new Error("blocked"); } };
    expect(detectLang(["en-US"], saved)).toBe("vi");
    expect(detectLang(["vi-VN", "en"], none)).toBe("vi");
    expect(detectLang(["nl-NL", "en-GB"], bogus)).toBe("en");
    expect(detectLang(["nl-NL"], blocked)).toBe("en");
  });

  it("fills placeholders and switches language without losing keys", async () => {
    await setLang("en");
    expect(t("about.lead", { author: "Do Hai Son" })).toContain("Do Hai Son");
    expect(t("theme.button", { mode: () => t("theme.dark") })).toBe("Theme: Dark");
    await setLang("vi");
    expect(currentLang()).toBe("vi");
    expect(t("nav.check")).toBe("Kiểm tra");
    expect(t("no.such.key")).toBe("no.such.key");
    await setLang("xx");
    expect(currentLang()).toBe("en");
  });
});
