import { describe, expect, it } from "vitest";
import { THEME_KEY, isDark, nextTheme, storedTheme, themeColors } from "../../src/theme.js";

/**
 * In-memory stand-in for localStorage.
 *
 * Parameters
 * ----------
 * initial
 *     Starting key/value pairs.
 *
 * Returns
 * -------
 * Object with getItem, setItem and removeItem.
 */
function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => { data[key] = String(value); },
    removeItem: (key) => { delete data[key]; },
  };
}

describe("theme", () => {
  it("cycles system, light, dark", () => {
    expect(nextTheme("system")).toBe("light");
    expect(nextTheme("light")).toBe("dark");
    expect(nextTheme("dark")).toBe("system");
  });

  it("reads only valid stored themes", () => {
    expect(storedTheme(memoryStorage())).toBe("system");
    expect(storedTheme(memoryStorage({ [THEME_KEY]: "dark" }))).toBe("dark");
    expect(storedTheme(memoryStorage({ [THEME_KEY]: "purple" }))).toBe("system");
    expect(storedTheme({ getItem() { throw new Error("blocked"); } })).toBe("system");
  });

  it("follows the device only in system mode", () => {
    expect(isDark("system", true)).toBe(true);
    expect(isDark("system", false)).toBe(false);
    expect(isDark("light", true)).toBe(false);
    expect(isDark("dark", false)).toBe(true);
  });

  it("matches the colors that public/theme.js applies before paint", async () => {
    const { readFileSync } = await import("node:fs");
    const early = readFileSync(new URL("../../public/theme.js", import.meta.url), "utf8");
    const [light] = themeColors("light");
    const [dark] = themeColors("dark");
    expect(early).toContain(`'${light}'`);
    expect(early).toContain(`'${dark}'`);
    expect(early).toContain(`'${THEME_KEY}'`);
    expect(themeColors("system")).toEqual([light, dark]);
  });
});
