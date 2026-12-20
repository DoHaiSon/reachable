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
  Activity, ArrowLeft, ArrowUp, Ban, BadgeCheck, BookOpen, Check, ChevronDown, CircleCheck, CircleDashed,
  CircleHelp, Clock, Cloud, Code2, Coins, Contrast, Copy, Copyright, CreditCard, ExternalLink, Gamepad2,
  Github, Globe, GraduationCap, Info, Landmark, Layers, Lock, Mail, MapPin, MessageCircle, Monitor, Moon, Music,
  Network, Newspaper, Play, Radar, RotateCcw, Scale, Search, Server, Shield, ShoppingBag, Sparkles, Square,
  Sun, TriangleAlert, Users, Video, X, Zap,
} from "lucide";
import en from "./i18n/en.js";
import { LANGUAGES, isSupported } from "./i18n/index.js";
import { aboutContentHtml, heroChipsHtml, howContentHtml } from "./pages-content.js";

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
  blocked: Ban, code: Code2, external: ExternalLink, info: Info, layers: Layers, lock: Lock,
  ok: CircleCheck, partial: Contrast, radar: Radar, server: Server, shield: Shield,
  unknown: CircleHelp, zap: Zap,
};

/** Icons the check page draws at run time, kept as ``<symbol>``s so the browser loads no icon code. */
export const SPRITE = {
  ok: CircleCheck, likely: BadgeCheck, partial: Contrast, blocked: Ban, region: Globe, unknown: CircleHelp,
  pending: CircleDashed, info: Info, close: X, back: ArrowLeft, external: ExternalLink, stop: Square,
  again: RotateCcw, warn: TriangleAlert, copy: Copy, check: Check, pin: MapPin, network: Network,
  clock: Clock, ping: Activity,
  cat_social: Users, cat_messaging: MessageCircle, cat_ai: Sparkles, cat_video: Play,
  cat_shopping: ShoppingBag, cat_games: Gamepad2, cat_finance: CreditCard, cat_crypto: Coins,
  cat_news: Newspaper, cat_search: Search, cat_office: Mail, cat_storage: Cloud,
  cat_dev: Code2, cat_academic: GraduationCap, cat_music: Music, cat_meetings: Video,
  cat_remote: Shield, cat_vn_public: Landmark,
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
    + '<rect class="logo-rim" x=".5" y=".5" width="31" height="31" rx="7.5"/>'
    + '<circle class="logo-accent" cx="9.5" cy="22.5" r="3"/>'
    + '<path class="logo-accent-stroke" d="M9.5 15a7.5 7.5 0 0 1 7.5 7.5"/>'
    + '<path class="logo-ink" d="M9.5 9a13.5 13.5 0 0 1 13.5 13.5"/>'
    + '<circle class="logo-accent" cx="23.5" cy="8.5" r="2.4"/></svg>';
}

/**
 * Animated inline SVG of a person working at a desk with a laptop, coffee
 * steam, glowing screen, and radiating signal waves for the splash screen.
 *
 * Returns
 * -------
 * The SVG markup, hidden from screen readers.
 */
function splashWorkerSvg() {
  return '<svg class="stage-worker-svg" viewBox="0 0 180 140" width="200" height="156" aria-hidden="true" focusable="false">'
    + '<circle class="sw-glow" cx="118" cy="76" r="42"/>'
    + '<path class="sw-wave sw-wave-1" d="M138 48a12 12 0 0 1 11 11"/>'
    + '<path class="sw-wave sw-wave-2" d="M141 37a22 22 0 0 1 20 20"/>'
    + '<path class="sw-wave sw-wave-3" d="M144 26a33 33 0 0 1 30 30"/>'
    + '<circle class="sw-signal-dot" cx="136" cy="62" r="2.8"/>'
    + '<path class="sw-steam sw-steam-1" d="M29 89c-2.5-4 2.5-8 0-12"/>'
    + '<path class="sw-steam sw-steam-2" d="M35 87c-2.5-4 2.5-8 0-12"/>'
    + '<line class="sw-desk" x1="14" y1="114" x2="166" y2="114"/>'
    + '<line class="sw-desk-sub" x1="32" y1="122" x2="148" y2="122"/>'
    + '<rect class="sw-mug" x="23" y="95" width="16" height="18" rx="3"/>'
    + '<path class="sw-mug-handle" d="M39 99.5h4a3.5 3.5 0 0 1 0 7h-4"/>'
    + '<path class="sw-torso" d="M46 114c0-20 11-32 25-32s25 12 25 32z"/>'
    + '<path class="sw-collar" d="M63 83c4 5 12 5 16 0"/>'
    + '<g class="sw-head">'
    + '<circle class="sw-face" cx="71" cy="58" r="16"/>'
    + '<path class="sw-hair" d="M55 55c2-14 29-16 32 0-7-5-22-5-32 0z"/>'
    + '<path class="sw-hp-band" d="M54 57a17 17 0 0 1 34 0"/>'
    + '<rect class="sw-hp-cup" x="50" y="54" width="7" height="12" rx="3.5"/>'
    + '<circle class="sw-eye" cx="74" cy="59" r="1.6"/>'
    + '<circle class="sw-eye" cx="81" cy="59" r="1.6"/>'
    + '<path class="sw-smile" d="M73.5 65c2 2.2 5.5 2.2 7.5 0"/>'
    + '</g>'
    + '<rect class="sw-laptop-base" x="88" y="106" width="52" height="8" rx="3"/>'
    + '<circle class="sw-led" cx="102" cy="110" r="1.5"/>'
    + '<path class="sw-laptop-screen" d="M121 106l12-40a4 4 0 0 1 4-2.8h9a2.5 2.5 0 0 1 2.4 3.2L135.5 106z"/>'
    + '<line class="sw-screen-line sw-screen-line-1" x1="136" y1="75" x2="143" y2="75"/>'
    + '<line class="sw-screen-line sw-screen-line-2" x1="132.5" y1="85" x2="140.5" y2="85"/>'
    + '<rect class="sw-hand sw-hand-l" x="88" y="98.5" width="12" height="7" rx="3.5"/>'
    + '<rect class="sw-hand sw-hand-r" x="103" y="98.5" width="12" height="7" rx="3.5"/>'
    + '</svg>';
}

/**
 * Full-screen static splash loading page rendered on the check page from
 * millisecond 0 while network checks start underneath.
 *
 * Returns
 * -------
 * The ``<div id="splash">`` markup.
 */
export function splashHtml() {
  return '\n  <div id="splash" class="splash-screen" role="status" aria-live="polite">'
    + '<div class="splash-card">'
    + `<div class="splash-brand">${logo(36)}<span class="brand-name">Reachable</span></div>`
    + `<div class="splash-worker" aria-hidden="true">${splashWorkerSvg()}</div>`
    + text("p", "splash.step1", 'id="splash-status" class="splash-status"')
    + '<div class="splash-bar" aria-hidden="true"><span class="splash-bar-fill"></span></div>'
    + text("button", "splash.skip", 'type="button" id="splash-skip" class="btn splash-skip"')
    + '</div></div>';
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
  const helpers = { text, icon, escapeHtml, AUTHOR_NAME, AUTHOR_URL, REPO_URL, DISCLAIMER_URL };
  const sections = SECTIONS[page].map((name) => `<section class="wrap panel" data-section="${name}" aria-busy="true">`
    + text("p", "loading", 'class="loading" role="status"') + "</section>").join("");
  if (page === "check") {
    return `<section class="wrap hero">${text("h1", "check.title", 'class="page-title"')}${heroChipsHtml(helpers)}</section>`
      + sections;
  }
  const content = page === "how" ? howContentHtml(helpers) : page === "about" ? aboutContentHtml(helpers) : "";
  return `<section class="wrap hero">${text("h1", page + ".title", 'class="page-title"')}${text("p", page + ".lead", 'class="page-lead"')}</section>`
    + content + sections;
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
    .replace("<body>", `<body>\n  ${text("a", "skip", 'href="#main" class="skip-link"')}${page === "check" ? splashHtml() : ""}`);
}
