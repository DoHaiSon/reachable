/**
 * Wires up the static shell that Vite drew into every page (src/shell.js):
 * translations, the theme button, the language picker and the back-to-top
 * links. The page is already on screen before this runs, and a language other
 * than English swaps in once it has loaded (plan section 11.6).
 */
import "./ui/style.css";
import { bind, bindAll, currentLang, detectLang, onLangChange, setLang, t } from "./i18n/index.js";
import { applyTheme, nextTheme, storedTheme } from "./theme.js";
import { mountInteractiveBg } from "./bg.js";

/**
 * Smooth scroll to the top of the page, or a jump when motion is reduced.
 *
 * Parameters
 * ----------
 * event
 *     The click event, whose default jump is cancelled.
 */
function toTop(event) {
  event.preventDefault();
  const reduce = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  globalThis.scrollTo?.({ top: 0, behavior: reduce ? "auto" : "smooth" });
  document.getElementById("main")?.focus({ preventScroll: true });
}

/**
 * Make the theme button cycle System, Light, Dark. Its icon follows
 * ``<html data-theme>`` in CSS, so only the label is kept here.
 *
 * Parameters
 * ----------
 * button
 *     The theme button.
 */
function wireTheme(button) {
  let theme = storedTheme(globalThis.localStorage);
  const label = () => {
    button.dataset.mode = theme;
    bind(button, "theme.button", { mode: () => t("theme." + theme) }, "aria-label");
    bind(button, "theme.button", { mode: () => t("theme." + theme) }, "title");
  };
  button.addEventListener("click", () => {
    theme = nextTheme(theme);
    applyTheme(theme, document, globalThis.localStorage);
    label();
  });
  label();
}

/**
 * Make the language picker switch language in place and keep the choice.
 *
 * Parameters
 * ----------
 * select
 *     The ``<select>`` element.
 */
function wireLanguage(select) {
  select.value = currentLang();
  select.addEventListener("change", () => setLang(select.value, { save: true }));
  onLangChange((code) => { select.value = code; });
}

/**
 * Keep the tab title and description in the current language.
 */
function updateMeta() {
  document.title = "Reachable";
  document.querySelector('meta[name="description"]')?.setAttribute("content", t("meta.description"));
}

/**
 * Wire up the shell of the current page.
 *
 * Parameters
 * ----------
 * doc
 *     The document.
 *
 * Returns
 * -------
 * Promise that settles once the starting language is shown.
 */
export function startShell(doc) {
  mountInteractiveBg(doc);
  bindAll(doc);
  const button = doc.querySelector(".theme-btn");
  if (button) wireTheme(button);
  const select = doc.getElementById("lang");
  if (select) wireLanguage(select);
  const page = doc.documentElement.dataset.page || "check";
  doc.querySelectorAll(".foot-top").forEach((a) => a.addEventListener("click", toTop));
  if (page === "check") doc.querySelector("#site-header .brand")?.addEventListener("click", toTop);
  onLangChange(updateMeta);
  // English is already on screen. Another language swaps in once it has loaded.
  return setLang(detectLang());
}

if (typeof document !== "undefined" && document.getElementById("site-header")) startShell(document);
