import { describe, expect, it } from "vitest";
import en from "../../src/i18n/en.js";
import { LANGUAGES, LANG_KEY, currentLang, detectLang, dirOf, isSupported, setLang, t } from "../../src/i18n/index.js";

// Languages that ship a translation file now. The others are listed but come later.
const SHIPPED = LANGUAGES.filter(([code]) => isSupported(code));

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
  for (const [code] of SHIPPED.filter(([item]) => item !== "en")) {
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
    for (const [code] of SHIPPED) {
      const dict = (await import(`../../src/i18n/${code}.js`)).default;
      for (const [key, text] of Object.entries(dict)) expect(text, `${code} ${key}`).not.toContain(";");
    }
  });

  it("lists eight languages, English and Vietnamese shipped, Arabic right to left", () => {
    expect(LANGUAGES.map(([code]) => code)).toEqual(["en", "vi", "zh", "hi", "es", "ar", "fr", "bn"]);
    expect(SHIPPED.map(([code]) => code)).toEqual(["en", "vi"]);
    expect(dirOf("ar")).toBe("rtl");
    expect(dirOf("vi")).toBe("ltr");
    expect(dirOf("xx")).toBe("ltr");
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
    expect(t("about.lead")).toContain("Do Hai Son");
    expect(t("theme.button", { mode: () => t("theme.dark") })).toBe("Theme: Dark");
    await setLang("vi");
    expect(currentLang()).toBe("vi");
    expect(t("nav.check")).toBe("Kiểm tra");
    expect(t("no.such.key")).toBe("no.such.key");
    await setLang("xx");
    expect(currentLang()).toBe("en");
    for (const key of [
      "summary.all_open", "summary.some_blocked", "summary.all_blocked",
      "stats.ok", "stats.partial", "stats.blocked", "stats.unknown",
      "warn.intercepted", "ip.address", "ip.location", "ip.network",
      "ip.timezone", "ip.ping", "ip.ping_ms", "ip.copy", "ip.copied",
      "loading.title", "loading.sub", "loading.skip",
      "splash.step1", "splash.step2", "splash.step3", "splash.skip",
      "transport.https", "transport.udp_ok", "transport.udp_blocked",
      "chip.browser", "how.steps.title", "about.links.title",
    ]) {
      expect(t(key), key).not.toBe(key);
    }
  });
});
