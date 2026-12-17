/**
 * Entry of every page: the shared glass header, the bottom tab bar on phones,
 * the one-line footer in the File Drop style, and the page's own content.
 * The page name comes from ``<html data-page>`` (plan section 11.6).
 */
import "./ui/style.css";
import { LANGUAGES, bind, currentLang, detectLang, onLangChange, setLang, t } from "./i18n/index.js";
import { applyTheme, nextTheme, storedTheme } from "./theme.js";
import { h } from "./ui/dom.js";
import { icon, logo } from "./ui/icons.js";

export const AUTHOR_NAME = "Do Hai Son";
export const AUTHOR_URL = "https://dohaison.github.io/";
export const REPO_URL = "https://github.com/DoHaiSon/reachable";
export const DISCLAIMER_URL = REPO_URL + "/blob/master/DISCLAIMER.md";

/** The three pages: id, file, translation key of the label, icon. */
export const PAGES = [
  ["check", "./", "nav.check", "check"],
  ["how", "how.html", "nav.how", "how"],
  ["about", "about.html", "nav.about", "about"],
];

/**
 * Name of the page being shown.
 *
 * Parameters
 * ----------
 * value
 *     The ``data-page`` attribute of ``<html>``.
 *
 * Returns
 * -------
 * One of the page ids in ``PAGES``, "check" for anything else.
 */
export function pageName(value) {
  return PAGES.some(([id]) => id === value) ? value : "check";
}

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
 * Links to the three pages, for the header or the tab bar.
 *
 * Parameters
 * ----------
 * page
 *     Id of the current page.
 * className
 *     Class of each link.
 * withIcon
 *     Whether each link shows its icon.
 *
 * Returns
 * -------
 * Array of link elements.
 */
function pageLinks(page, className, withIcon) {
  return PAGES.map(([id, href, key, ic]) => h("a", {
    href,
    class: className + (id === page ? " active" : ""),
    "aria-current": id === page ? "page" : null,
  }, withIcon ? icon(ic, 22) : null, h("span", { t: key })));
}

/**
 * Three-state theme button: System, Light, Dark. Its icon shows the theme in use.
 *
 * Returns
 * -------
 * The button element.
 */
function themeButton() {
  const button = h("button", { type: "button", class: "icon-btn theme-btn" });
  let theme = storedTheme(globalThis.localStorage);
  const draw = () => {
    button.dataset.mode = theme;
    button.replaceChildren(icon(theme, 20));
    bind(button, "theme.button", { mode: () => t("theme." + theme) }, "aria-label");
    bind(button, "theme.button", { mode: () => t("theme." + theme) }, "title");
  };
  button.addEventListener("click", () => {
    theme = nextTheme(theme);
    applyTheme(theme, document, globalThis.localStorage);
    draw();
  });
  draw();
  return button;
}

/**
 * Language picker. On phones only the globe shows, with the menu over it.
 *
 * Returns
 * -------
 * The label element that holds the select.
 */
function languagePicker() {
  const select = h("select", { id: "lang", class: "lang", tattr: { "aria-label": "lang.label", title: "lang.label" } },
    LANGUAGES.map(([code, name]) => h("option", { value: code, lang: code, text: name })));
  select.value = currentLang();
  select.addEventListener("change", () => setLang(select.value, { save: true }));
  onLangChange((code) => { select.value = code; });
  const chevron = icon("chevron", 14);
  chevron.classList.add("chev");
  return h("label", { class: "langwrap" }, icon("globe", 20), select, chevron);
}

/**
 * Header: the mark and name, the page links, the theme button and the language picker.
 *
 * Parameters
 * ----------
 * page
 *     Id of the current page.
 *
 * Returns
 * -------
 * The inner element of the header.
 */
function header(page) {
  return h("div", { class: "bar glass" },
    h("a", { href: "./", class: "brand", "aria-label": "Reachable", onclick: page === "check" ? toTop : null },
      logo(28), h("span", { class: "brand-name", text: "Reachable" })),
    h("nav", { class: "mainnav", tattr: { "aria-label": "nav.label" } }, pageLinks(page, "navlink", false)),
    h("div", { class: "bar-tools" }, themeButton(), languagePicker()));
}

/**
 * Footer on one line: the mark, three pill links, and a button back to the top.
 *
 * Returns
 * -------
 * The inner element of the footer.
 */
function footer() {
  const pill = (href, ic, label, rel) => h("a", { href, target: "_blank", rel: rel ? rel + " noopener" : "noopener", class: "foot-link" }, icon(ic, 15), label);
  return h("div", { class: "wrap foot-line" },
    h("a", { href: "./", class: "brand small" }, logo(20), h("span", { text: "Reachable" })),
    h("div", { class: "foot-links" },
      pill(AUTHOR_URL, "copyright", h("span", { text: "2026 " + AUTHOR_NAME }), "author"),
      pill(REPO_URL, "github", h("span", { t: "footer.source" })),
      pill(DISCLAIMER_URL, "scale", h("span", { t: "footer.disclaimer" }))),
    h("a", { href: "#site-header", class: "foot-top", tattr: { "aria-label": "footer.top", title: "footer.top" }, onclick: toTop }, icon("up", 18)));
}

/**
 * Placeholder content of each page until the real views land.
 *
 * Parameters
 * ----------
 * page
 *     Id of the current page.
 *
 * Returns
 * -------
 * The section element.
 */
function content(page) {
  return h("section", { class: "wrap hero" },
    h("h1", { class: "page-title", t: page + ".title" }),
    h("p", { class: "page-lead", t: [page + ".lead", { author: AUTHOR_NAME }] }));
}

/**
 * Keep the tab title and description in the current language.
 */
function updateMeta() {
  document.title = "Reachable";
  document.querySelector('meta[name="description"]')?.setAttribute("content", t("meta.description"));
}

/**
 * Build the header, tab bar, content and footer.
 *
 * Parameters
 * ----------
 * page
 *     Id of the current page.
 */
export function buildShell(page) {
  document.body.prepend(h("a", { href: "#main", class: "skip-link", t: "skip" }));
  document.getElementById("site-header").replaceChildren(header(page));
  const tabbar = document.getElementById("tabbar");
  tabbar.setAttribute("class", "tabbar glass");
  bind(tabbar, "nav.label", {}, "aria-label");
  tabbar.replaceChildren(...pageLinks(page, "tab", true));
  const main = document.getElementById("main");
  main.setAttribute("tabindex", "-1");
  main.replaceChildren(content(page));
  document.getElementById("site-footer").replaceChildren(footer());
  onLangChange(updateMeta);
  updateMeta();
}

if (typeof document !== "undefined" && document.getElementById("site-header")) {
  const page = pageName(document.documentElement.dataset.page);
  const lang = detectLang();
  // English draws at once; another language swaps in as soon as it has loaded.
  buildShell(page);
  if (lang !== "en") setLang(lang);
  else document.documentElement.lang = "en";
}
