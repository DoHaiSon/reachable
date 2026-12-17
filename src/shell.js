/**
 * The page shell as static HTML: header, page content with its loading
 * states, footer and the phone tab bar. Vite writes it into each page when it
 * builds (and in the dev server), so the page shows at once, before any
 * script runs. ``src/page.js`` then wires it up.
 *
 * Text is English and carries ``data-i18n`` keys, so another language swaps in
 * place once it has loaded. Icons are Lucide (ISC licence), drawn here so the
 * browser loads no icon code.
 */
import {
  ArrowLeft, ArrowUp, Ban, BadgeCheck, BookOpen, ChevronDown, CircleCheck, CircleDashed, CircleHelp, Contrast,
  Copyright, ExternalLink, Github, Globe, Info, ListChecks, Monitor, Moon, Radar, RotateCcw, Scale, Server,
  Square, Sun, X, Zap,
} from "lucide";
import en from "./i18n/en.js";
import { LANGUAGES, isSupported } from "./i18n/index.js";
import { CATEGORY_IDS } from "./ui/categories.js";

export const AUTHOR_NAME = "Do Hai Son";
export const AUTHOR_URL = "https://dohaison.github.io/";
export const REPO_URL = "https://github.com/DoHaiSon/reachable";
export const DISCLAIMER_URL = REPO_URL + "/blob/master/DISCLAIMER.md";

/** The three pages: id, link, translation key of the label, icon. */
export const PAGES = [
  ["check", "./", "nav.check", "check"],
  ["how", "how.html", "nav.how", "how"],
  ["about", "about.html", "nav.about", "about"],
];

/** Sections of each page that fill in after the first paint. */
export const SECTIONS = { check: ["services"], how: [], about: [] };

const ICONS = {
  up: ArrowUp, how: BookOpen, chevron: ChevronDown, copyright: Copyright, github: Github, globe: Globe,
  about: Info, system: Monitor, dark: Moon, check: Radar, scale: Scale, light: Sun,
  quick: Zap, full: ListChecks, server: Server,
};

/** Icons the check page draws at run time, kept as ``<symbol>``s so the browser loads no icon code. */
export const SPRITE = {
  ok: CircleCheck, likely: BadgeCheck, partial: Contrast, blocked: Ban, region: Globe, unknown: CircleHelp,
  pending: CircleDashed, info: Info, close: X, back: ArrowLeft, external: ExternalLink, stop: Square,
  again: RotateCcw, server: Server,
};

/**
 * Escape text for HTML.
 *
 * Parameters
 * ----------
 * value
 *     Text or number.
 *
 * Returns
 * -------
 * The text with &, <, >, " and ' escaped.
 */
export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

/**
 * Name of a page.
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
 * One Lucide icon as an SVG string.
 *
 * Parameters
 * ----------
 * name
 *     Key in the icon table above.
 * size
 *     Width and height in CSS pixels.
 * extraClass
 *     More class names, or an empty string.
 *
 * Returns
 * -------
 * The SVG markup, hidden from screen readers.
 */
export function icon(name, size = 20, extraClass = "") {
  const inner = iconInner(ICONS[name]);
  return `<svg class="icon${extraClass ? " " + extraClass : ""}" xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;
}

/**
 * Inner SVG markup of a Lucide icon.
 *
 * Parameters
 * ----------
 * node
 *     The Lucide icon node (list of tag and attributes).
 *
 * Returns
 * -------
 * The child elements as a string.
 */
function iconInner(node) {
  return node.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${escapeHtml(v)}"`).join(" ")}/>`).join("");
}

/**
 * The run time icons as one hidden sprite of ``<symbol id="i-name">``.
 *
 * Returns
 * -------
 * The sprite markup.
 */
export function spriteHtml() {
  return '<svg class="sprite" width="0" height="0" aria-hidden="true" focusable="false">'
    + Object.entries(SPRITE).map(([name, node]) => `<symbol id="i-${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${iconInner(node)}</symbol>`).join("")
    + "</svg>";
}

/**
 * The Reachable mark, the same drawing as public/favicon.svg.
 *
 * Parameters
 * ----------
 * size
 *     Width and height in CSS pixels.
 *
 * Returns
 * -------
 * The SVG markup, hidden from screen readers.
 */
export function logo(size = 28) {
  return `<svg class="logo" viewBox="0 0 32 32" width="${size}" height="${size}" aria-hidden="true" focusable="false">`
    + '<rect class="logo-plate" width="32" height="32" rx="8"/>'
    + '<path class="logo-ink" d="M8 13.5a11 11 0 0 1 16 0"/><path class="logo-ink" d="M11.5 17a6 6 0 0 1 9 0"/>'
    + '<path class="logo-ink" d="M11.5 22.5l3 3 6-6.5"/></svg>';
}

/**
 * Text bound to a translation key: English now, swapped by page.js later.
 *
 * Parameters
 * ----------
 * tag
 *     Tag name.
 * key
 *     Translation key in en.js.
 * attrs
 *     Other attributes as a string, or an empty string.
 *
 * Returns
 * -------
 * The element markup.
 */
function text(tag, key, attrs = "") {
  return `<${tag}${attrs ? " " + attrs : ""} data-i18n="${key}">${escapeHtml(en[key])}</${tag}>`;
}

/**
 * Attributes bound to translation keys.
 *
 * Parameters
 * ----------
 * pairs
 *     Object of attribute name to translation key.
 *
 * Returns
 * -------
 * The attributes, English values plus a ``data-i18n-attr`` list.
 */
function attrs(pairs) {
  const list = Object.entries(pairs);
  return list.map(([name, key]) => `${name}="${escapeHtml(en[key])}"`).join(" ")
    + ` data-i18n-attr="${list.map(([name, key]) => `${name}=${key}`).join(" ")}"`;
}

/**
 * Links to the three pages.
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
 * The links' markup.
 */
function pageLinks(page, className, withIcon) {
  return PAGES.map(([id, href, key, ic]) => {
    const current = id === page;
    return `<a href="${href}" class="${className}${current ? " active" : ""}"${current ? ' aria-current="page"' : ""}>`
      + (withIcon ? icon(ic, 22) : "") + text("span", key) + "</a>";
  }).join("");
}

/**
 * The header: mark and name, page links, theme button, language picker.
 *
 * Parameters
 * ----------
 * page
 *     Id of the current page.
 *
 * Returns
 * -------
 * The inner markup of ``#site-header``.
 */
export function headerHtml(page) {
  const options = LANGUAGES.filter(([code]) => isSupported(code))
    .map(([code, name]) => `<option value="${code}" lang="${code}">${escapeHtml(name)}</option>`).join("");
  return '<div class="bar glass">'
    + `<a href="./" class="brand" aria-label="Reachable">${logo(28)}<span class="brand-name">Reachable</span></a>`
    + `<nav class="mainnav" ${attrs({ "aria-label": "nav.label" })}>${pageLinks(page, "navlink", false)}</nav>`
    + '<div class="bar-tools">'
    // The icon shown follows <html data-theme> in CSS, so it is right before any script runs.
    + `<button type="button" class="icon-btn theme-btn" aria-label="Theme: System" title="Theme: System">${icon("system", 20, "i-system")}${icon("light", 20, "i-light")}${icon("dark", 20, "i-dark")}</button>`
    + `<label class="langwrap">${icon("globe", 20)}<select id="lang" class="lang" ${attrs({ "aria-label": "lang.label", title: "lang.label" })}>${options}</select>${icon("chevron", 14, "chev")}</label>`
    + "</div></div>";
}

/**
 * The page's own content, with a loading state for each section that fills in later.
 *
 * Parameters
 * ----------
 * page
 *     Id of the current page.
 *
 * Returns
 * -------
 * The inner markup of ``#main``.
 */
export function mainHtml(page) {
  const sections = SECTIONS[page].map((name) => `<section class="wrap panel" data-section="${name}" aria-busy="true">`
    + text("p", "loading", 'class="loading" role="status"') + "</section>").join("");
  return `<section class="wrap hero">${text("h1", page + ".title", 'class="page-title"')}${text("p", page + ".lead", 'class="page-lead"')}</section>`
    + (page === "check" ? homeHtml() : "") + sections;
}

/**
 * The start controls of the check page: two run buttons, the category
 * chooser and the custom host field. They are static, so they show at once.
 * Buttons stay disabled until src/ui/app.js wires them.
 *
 * Returns
 * -------
 * The markup of ``#home``.
 */
export function homeHtml() {
  const run = (mode, ic, primary) => `<button type="button" class="run-btn${primary ? " primary" : ""}" data-run="${mode}" disabled>`
    + `<span class="run-ic">${icon(ic, 22)}</span><span class="run-text">${text("span", "run." + mode, 'class="run-name"')}`
    + `${text("span", `run.${mode}_note`, 'class="run-note"')}</span></button>`;
  const chips = CATEGORY_IDS.map((id) => `<li><button type="button" class="chip" data-cat="${id}" aria-pressed="true" disabled>${text("span", "cat." + id)}</button></li>`).join("");
  return '<section class="wrap home" id="home">'
    + `<div class="run-row">${run("quick", "quick", true)}${run("full", "full", false)}</div>`
    + text("p", "run.need", 'class="run-need" role="status" hidden')
    + '<details class="card choose"><summary class="choose-sum">'
    + `${text("span", "cats.title", 'class="choose-title"')}<span class="choose-count" data-count>${CATEGORY_IDS.length} of ${CATEGORY_IDS.length}</span>${icon("chevron", 18, "chev")}</summary>`
    + `<div class="chip-tools"><button type="button" class="text-btn" data-cats="all" disabled>${text("span", "cats.all")}</button>`
    + `<button type="button" class="text-btn" data-cats="none" disabled>${text("span", "cats.none")}</button></div>`
    + `<ul class="chips">${chips}</ul></details>`
    + '<div class="card host-field">'
    + `<label for="custom-host" class="host-label">${icon("server", 18)}${text("span", "host.label")}</label>`
    + '<input id="custom-host" class="host-input" type="text" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="relay.example.com" aria-describedby="host-hint host-error">'
    + text("p", "host.hint", 'class="field-hint" id="host-hint"')
    + '<p class="field-error" id="host-error" role="alert" hidden></p>'
    + "</div></section>";
}

/**
 * The one-line footer: mark, three pill links, back to top.
 *
 * Returns
 * -------
 * The inner markup of ``#site-footer``.
 */
export function footerHtml() {
  const pill = (href, ic, label, rel) => `<a href="${href}" target="_blank" rel="${rel ? rel + " " : ""}noopener" class="foot-link">${icon(ic, 15)}${label}</a>`;
  return '<div class="wrap foot-line">'
    + `<a href="./" class="brand small">${logo(20)}<span>Reachable</span></a>`
    + '<div class="foot-links">'
    + pill(AUTHOR_URL, "copyright", `<span>2026 ${escapeHtml(AUTHOR_NAME)}</span>`, "author")
    + pill(REPO_URL, "github", text("span", "footer.source"))
    + pill(DISCLAIMER_URL, "scale", text("span", "footer.disclaimer"))
    + "</div>"
    + `<a href="#site-header" class="foot-top" ${attrs({ "aria-label": "footer.top", title: "footer.top" })}>${icon("up", 18)}</a>`
    + "</div>";
}

/**
 * The bottom tab bar for phones.
 *
 * Parameters
 * ----------
 * page
 *     Id of the current page.
 *
 * Returns
 * -------
 * The ``<nav>`` markup.
 */
export function tabbarHtml(page) {
  return `<nav id="tabbar" class="tabbar glass" ${attrs({ "aria-label": "nav.label" })}>${pageLinks(page, "tab", true)}</nav>`;
}

/**
 * Fill the empty shell placeholders of a page's HTML.
 *
 * Parameters
 * ----------
 * html
 *     The page HTML with an empty header, main, footer and ``<nav id="tabbar">``.
 *
 * Returns
 * -------
 * The HTML with the shell drawn in.
 */
export function renderShell(html) {
  const page = pageName((/<html[^>]*\sdata-page="([^"]*)"/.exec(html) || [])[1]);
  return html
    .replace('<header id="site-header"></header>', `<header id="site-header">${headerHtml(page)}</header>`)
    .replace('<main id="main"></main>', `<main id="main" tabindex="-1">${mainHtml(page)}</main>`)
    .replace('<footer id="site-footer"></footer>', `<footer id="site-footer">${footerHtml()}</footer>`)
    .replace('<nav id="tabbar"></nav>', tabbarHtml(page) + (page === "check" ? spriteHtml() : ""))
    .replace("<body>", `<body>\n  ${text("a", "skip", 'href="#main" class="skip-link"')}`);
}
