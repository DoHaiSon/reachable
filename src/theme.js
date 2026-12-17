/**
 * Light, dark or system theme (plan section 11.2).
 *
 * The choice is kept in ``localStorage`` under ``reachable.theme``. "system"
 * removes the key and the ``data-theme`` attribute, so the
 * ``prefers-color-scheme`` rules in the CSS apply and follow the device.
 * ``public/theme.js`` applies a saved choice before the first paint.
 */

export const THEME_KEY = "reachable.theme";
export const THEMES = ["system", "light", "dark"];

/** Browser bar colors, the same as the page background (and public/theme.js). */
export const THEME_COLORS = { light: "#f2f2f7", dark: "#000000" };

/**
 * Theme that follows another one when the button is pressed.
 *
 * Parameters
 * ----------
 * current
 *     Current theme, one of ``THEMES``.
 *
 * Returns
 * -------
 * The next theme in the cycle system, light, dark.
 */
export function nextTheme(current) {
  const index = THEMES.indexOf(current);
  return THEMES[(index + 1) % THEMES.length];
}

/**
 * Theme stored by the user.
 *
 * Parameters
 * ----------
 * storage
 *     Object with ``getItem``, usually ``window.localStorage``.
 *
 * Returns
 * -------
 * One of ``THEMES``, ``system`` when nothing valid is stored.
 */
export function storedTheme(storage) {
  try {
    const value = storage && storage.getItem(THEME_KEY);
    return THEMES.includes(value) ? value : "system";
  } catch {
    return "system";
  }
}

/**
 * Whether the page is drawn dark.
 *
 * Parameters
 * ----------
 * theme
 *     One of ``THEMES``.
 * prefersDark
 *     Whether the device asks for dark colors.
 *
 * Returns
 * -------
 * True when the dark colors are in use.
 */
export function isDark(theme, prefersDark) {
  return theme === "dark" || (theme === "system" && Boolean(prefersDark));
}

/**
 * Colors of the two ``theme-color`` meta tags for a theme.
 *
 * Parameters
 * ----------
 * theme
 *     One of ``THEMES``.
 *
 * Returns
 * -------
 * Pair of colors for the light-scheme and the dark-scheme tag. A forced theme
 * gives both tags its own color, "system" gives each tag its scheme's color.
 */
export function themeColors(theme) {
  if (theme === "light" || theme === "dark") return [THEME_COLORS[theme], THEME_COLORS[theme]];
  return [THEME_COLORS.light, THEME_COLORS.dark];
}

/**
 * Apply a theme to the page and remember it.
 *
 * Parameters
 * ----------
 * theme
 *     One of ``THEMES``.
 * doc
 *     The document.
 * storage
 *     Object with ``setItem`` and ``removeItem``, or null to not store.
 */
export function applyTheme(theme, doc, storage) {
  const root = doc.documentElement;
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
  const colors = themeColors(theme);
  doc.querySelectorAll('meta[name="theme-color"]').forEach((meta, index) => meta.setAttribute("content", colors[Math.min(index, 1)]));
  if (!storage) return;
  try {
    if (theme === "system") storage.removeItem(THEME_KEY);
    else storage.setItem(THEME_KEY, theme);
  } catch {
    // Storage can be blocked. The theme still applies for this visit.
  }
}
