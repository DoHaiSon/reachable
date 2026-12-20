/**
 * Wires up the static shell that Vite drew into every page (src/shell.js):
 * translations, the theme button, the language picker and the back-to-top
 * links. The page is already on screen before this runs, and a language other
 * than English swaps in once it has loaded (plan section 11.6).
 */
import "./ui/style.css";
import { bind, bindAll, currentLang, detectLang, onLangChange, setLang, t } from "./i18n/index.js";
import { applyTheme, nextTheme, storedTheme } from "./theme.js";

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
 * Insert the fixed ambient aurora layer and smoothly lerp its pointer CSS
 * custom properties (--mx, --my in 0..1) on pointer move. Static under
 * prefers-reduced-motion.
 *
 * Parameters
 * ----------
 * doc
 *     The document.
 */
function wireAmbientBg(doc) {
  let bg = doc.querySelector(".ambient-bg");
  if (!bg) {
    bg = doc.createElement("div");
    bg.className = "ambient-bg";
    bg.setAttribute("aria-hidden", "true");
    for (const name of ["orb orb-1", "orb orb-2", "orb orb-3"]) {
      const orb = doc.createElement("span");
      orb.className = name;
      bg.append(orb);
    }
    doc.body.prepend(bg);
  }
  const win = doc.defaultView || globalThis;
  if (bg.dataset.wired === "1" || typeof win.requestAnimationFrame !== "function") return;
  if (win.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  bg.dataset.wired = "1";
  let tx = 0.5;
  let ty = 0.3;
  let cx = tx;
  let cy = ty;
  let raf = null;
  const tick = () => {
    cx += (tx - cx) * 0.08;
    cy += (ty - cy) * 0.08;
    bg.style.setProperty("--mx", cx.toFixed(4));
    bg.style.setProperty("--my", cy.toFixed(4));
    if (Math.abs(tx - cx) < 0.0008 && Math.abs(ty - cy) < 0.0008) {
      raf = null;
      return;
    }
    raf = win.requestAnimationFrame(tick);
  };
  win.addEventListener("pointermove", (event) => {
    tx = Math.min(1, Math.max(0, event.clientX / Math.max(1, win.innerWidth || 1)));
    ty = Math.min(1, Math.max(0, event.clientY / Math.max(1, win.innerHeight || 1)));
    if (raf === null) raf = win.requestAnimationFrame(tick);
  }, { passive: true });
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
  wireAmbientBg(doc);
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
