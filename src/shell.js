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
 * Animated inline SVG of a liquid-glass network radar dial with concentric
 * orbital rings, a rotating sweep beam, a pulsing obsidian and emerald core,
 * six telemetry nodes, and flanking mini telemetry cards for the splash screen.
 *
 * Returns
 * -------
 * The SVG markup, hidden from screen readers.
 */
function splashWorkerSvg() {
  return '<svg class="stage-worker-svg" viewBox="0 0 260 170" width="260" height="170" aria-hidden="true" focusable="false">'
    + '<defs>'
    + '<radialGradient id="sr-dial-bg" cx="50%" cy="46%" r="54%">'
    + '<stop class="sr-grad-dial-in" offset="0%"/>'
    + '<stop class="sr-grad-dial-mid" offset="62%"/>'
    + '<stop class="sr-grad-dial-out" offset="100%"/>'
    + '</radialGradient>'
    + '<linearGradient id="sr-sweep-grad" x1="94%" y1="12%" x2="8%" y2="62%">'
    + '<stop class="sr-grad-sweep-head" offset="0%"/>'
    + '<stop class="sr-grad-sweep-tail" offset="100%"/>'
    + '</linearGradient>'
    + '<linearGradient id="sr-card-bg" x1="0%" y1="0%" x2="100%" y2="100%">'
    + '<stop class="sr-grad-card-top" offset="0%"/>'
    + '<stop class="sr-grad-card-bot" offset="100%"/>'
    + '</linearGradient>'
    + '<linearGradient id="sr-card-rim" x1="0%" y1="0%" x2="0%" y2="100%">'
    + '<stop class="sr-grad-rim-top" offset="0%"/>'
    + '<stop class="sr-grad-rim-bot" offset="100%"/>'
    + '</linearGradient>'
    + '<linearGradient id="sr-wave-grad" x1="0%" y1="0%" x2="100%" y2="0%">'
    + '<stop class="sr-grad-wave-start" offset="0%"/>'
    + '<stop class="sr-grad-wave-mid" offset="52%"/>'
    + '<stop class="sr-grad-wave-end" offset="100%"/>'
    + '</linearGradient>'
    + '<clipPath id="sr-dial-clip"><circle cx="130" cy="85" r="68"/></clipPath>'
    + '</defs>'
    + '<circle class="sr-halo" cx="130" cy="85" r="76"/>'
    + '<line class="sr-link" x1="57" y1="62" x2="66" y2="62"/>'
    + '<line class="sr-link" x1="194" y1="108" x2="203" y2="108"/>'
    + '<circle class="sr-dial-plate" cx="130" cy="85" r="71"/>'
    + '<circle class="sr-dial-fill" cx="130" cy="85" r="68"/>'
    + '<g class="sr-axes" clip-path="url(#sr-dial-clip)">'
    + '<line class="sr-axis" x1="62" y1="85" x2="198" y2="85"/>'
    + '<line class="sr-axis" x1="130" y1="17" x2="130" y2="153"/>'
    + '<line class="sr-axis-diag" x1="81.9" y1="36.9" x2="178.1" y2="133.1"/>'
    + '<line class="sr-axis-diag" x1="178.1" y1="36.9" x2="81.9" y2="133.1"/>'
    + '</g>'
    + '<circle class="sr-ring sr-ring-outer" cx="130" cy="85" r="68"/>'
    + '<circle class="sr-ring sr-ring-mid" cx="130" cy="85" r="46"/>'
    + '<circle class="sr-ring sr-ring-inner" cx="130" cy="85" r="24"/>'
    + '<g class="sr-ticks">'
    + '<line class="sr-tick sr-tick-main" x1="130" y1="13.5" x2="130" y2="17"/>'
    + '<line class="sr-tick sr-tick-main" x1="130" y1="153" x2="130" y2="156.5"/>'
    + '<line class="sr-tick sr-tick-main" x1="58.5" y1="85" x2="62" y2="85"/>'
    + '<line class="sr-tick sr-tick-main" x1="198" y1="85" x2="201.5" y2="85"/>'
    + '<line class="sr-tick" x1="178.1" y1="36.9" x2="180.6" y2="34.4"/>'
    + '<line class="sr-tick" x1="178.1" y1="133.1" x2="180.6" y2="135.6"/>'
    + '<line class="sr-tick" x1="81.9" y1="133.1" x2="79.4" y2="135.6"/>'
    + '<line class="sr-tick" x1="81.9" y1="36.9" x2="79.4" y2="34.4"/>'
    + '</g>'
    + '<g clip-path="url(#sr-dial-clip)">'
    + '<g class="sr-sweep">'
    + '<path class="sr-sweep-sector" d="M130 85 L76.4 43.1 A68 68 0 0 1 130 17 Z"/>'
    + '<path class="sr-sweep-echo" d="M130 85 L104 22.2 A68 68 0 0 1 130 17 Z"/>'
    + '<line class="sr-sweep-beam" x1="130" y1="85" x2="130" y2="17"/>'
    + '<circle class="sr-sweep-tip" cx="130" cy="17" r="2.2"/>'
    + '</g>'
    + '</g>'
    + '<g class="sr-rays">'
    + '<line class="sr-ray sr-ray-ok" x1="130" y1="85" x2="159.6" y2="49.8"/>'
    + '<line class="sr-ray sr-ray-accent" x1="130" y1="85" x2="197" y2="73.2"/>'
    + '<line class="sr-ray sr-ray-violet" x1="130" y1="85" x2="160.8" y2="119.2"/>'
    + '<line class="sr-ray sr-ray-amber" x1="130" y1="85" x2="98.1" y2="145"/>'
    + '<line class="sr-ray sr-ray-ok" x1="130" y1="85" x2="106.2" y2="81.7"/>'
    + '<line class="sr-ray sr-ray-accent" x1="130" y1="85" x2="105.6" y2="46"/>'
    + '</g>'
    + '<g class="sr-nodes">'
    + '<circle class="sr-ping sr-ping-ok sr-ping-1" cx="159.6" cy="49.8" r="4.4"/>'
    + '<circle class="sr-dot sr-dot-ok sr-dot-1" cx="159.6" cy="49.8" r="3.4"/>'
    + '<circle class="sr-ping sr-ping-accent sr-ping-2" cx="197" cy="73.2" r="4.4"/>'
    + '<circle class="sr-dot sr-dot-accent sr-dot-2" cx="197" cy="73.2" r="3.2"/>'
    + '<circle class="sr-ping sr-ping-violet sr-ping-3" cx="160.8" cy="119.2" r="4.4"/>'
    + '<circle class="sr-dot sr-dot-violet sr-dot-3" cx="160.8" cy="119.2" r="3.4"/>'
    + '<circle class="sr-ping sr-ping-amber sr-ping-4" cx="98.1" cy="145" r="4.4"/>'
    + '<circle class="sr-dot sr-dot-amber sr-dot-4" cx="98.1" cy="145" r="3.2"/>'
    + '<circle class="sr-ping sr-ping-ok sr-ping-5" cx="106.2" cy="81.7" r="4"/>'
    + '<circle class="sr-dot sr-dot-ok sr-dot-5" cx="106.2" cy="81.7" r="3"/>'
    + '<circle class="sr-ping sr-ping-accent sr-ping-6" cx="105.6" cy="46" r="4.4"/>'
    + '<circle class="sr-dot sr-dot-accent sr-dot-6" cx="105.6" cy="46" r="3.2"/>'
    + '</g>'
    + '<g class="sr-core">'
    + '<circle class="sr-core-pulse" cx="130" cy="85" r="14.5"/>'
    + '<circle class="sr-core-ring" cx="130" cy="85" r="13"/>'
    + '<rect class="sr-core-plate" x="119" y="74" width="22" height="22" rx="6"/>'
    + '<rect class="sr-core-rim" x="119.5" y="74.5" width="21" height="21" rx="5.5"/>'
    + '<circle class="sr-core-dot" cx="125.5" cy="89.5" r="2.1"/>'
    + '<path class="sr-core-arc-in" d="M125.5 84.3a5.2 5.2 0 0 1 5.2 5.2"/>'
    + '<path class="sr-core-arc-out" d="M125.5 80.2a9.3 9.3 0 0 1 9.3 9.3"/>'
    + '<circle class="sr-core-beacon" cx="135.2" cy="79.8" r="1.7"/>'
    + '</g>'
    + '<g class="sr-card-group sr-card-left">'
    + '<rect class="sr-card" x="5" y="34" width="52" height="44" rx="9"/>'
    + '<rect class="sr-card-rim" x="5.5" y="34.5" width="51" height="43" rx="8.5"/>'
    + '<circle class="sr-card-dot sr-card-dot-ok" cx="13" cy="43" r="2"/>'
    + '<rect class="sr-card-title" x="18" y="41.5" width="20" height="3" rx="1.5"/>'
    + '<rect class="sr-card-pip" x="44" y="41.5" width="7" height="3" rx="1.5"/>'
    + '<rect class="sr-bar-track" x="11" y="51" width="40" height="4" rx="2"/>'
    + '<rect class="sr-bar-fill sr-bar-1" x="11" y="51" width="40" height="4" rx="2"/>'
    + '<rect class="sr-bar-track" x="11" y="59" width="40" height="4" rx="2"/>'
    + '<rect class="sr-bar-fill sr-bar-2" x="11" y="59" width="40" height="4" rx="2"/>'
    + '<rect class="sr-bar-track" x="11" y="67" width="40" height="4" rx="2"/>'
    + '<rect class="sr-bar-fill sr-bar-3" x="11" y="67" width="40" height="4" rx="2"/>'
    + '</g>'
    + '<g class="sr-card-group sr-card-right">'
    + '<rect class="sr-card" x="203" y="92" width="52" height="44" rx="9"/>'
    + '<rect class="sr-card-rim" x="203.5" y="92.5" width="51" height="43" rx="8.5"/>'
    + '<circle class="sr-card-dot sr-card-dot-accent" cx="211" cy="101" r="2"/>'
    + '<rect class="sr-card-title" x="216" y="99.5" width="19" height="3" rx="1.5"/>'
    + '<rect class="sr-card-pip sr-card-pip-ok" x="242" y="99.5" width="7" height="3" rx="1.5"/>'
    + '<line class="sr-wave-grid" x1="209" y1="118" x2="249" y2="118"/>'
    + '<line class="sr-wave-grid" x1="209" y1="126" x2="249" y2="126"/>'
    + '<path class="sr-wave-bg" d="M209 120h6l3-4 3 8 4-15 4 17 4-9 3 3h4l3-2 3 2h4"/>'
    + '<path class="sr-wave-line" pathLength="100" d="M209 120h6l3-4 3 8 4-15 4 17 4-9 3 3h4l3-2 3 2h4"/>'
    + '</g>'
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
