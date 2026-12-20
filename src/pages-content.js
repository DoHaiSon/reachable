/**
 * Pure static HTML builders for the Check page hero highlight chips and the
 * How / About page content sections.
 *
 * Accepts helper callbacks and constants from ``src/shell.js`` so there are no
 * circular imports.
 *
 * Icons required in ``src/shell.js`` ``ICONS`` map (16 total):
 * - Already in ``ICONS``: ``github`` (Github), ``globe`` (Globe), ``scale`` (Scale)
 * - Add to ``ICONS``: ``blocked`` (Ban), ``code`` (Code2), ``external`` (ExternalLink),
 *   ``info`` (Info), ``layers`` (Layers), ``lock`` (Lock), ``ok`` (CircleCheck),
 *   ``partial`` (Contrast), ``radar`` (Radar), ``server`` (Server),
 *   ``shield`` (Shield), ``unknown`` (CircleHelp), ``zap`` (Zap)
 */

export const FILEDROP_URL = "https://dohaison.github.io/filedrop/";

const HERO_CHIPS = [
  ["shield", "chip.browser"],
  ["globe", "chip.coverage"],
  ["lock", "chip.noaccount"],
  ["code", "chip.opensource"],
];

const HOW_STEPS = [
  ["01", "radar", "how.step1.title", "how.step1.body"],
  ["02", "zap", "how.step2.title", "how.step2.body"],
  ["03", "shield", "how.step3.title", "how.step3.body"],
];

const HOW_LEGEND = [
  ["ok", "ok", "how.legend.ok.title", "how.legend.ok.body"],
  ["partial", "partial", "how.legend.partial.title", "how.legend.partial.body"],
  ["blocked", "blocked", "how.legend.blocked.title", "how.legend.blocked.body"],
  ["unknown", "unknown", "how.legend.unknown.title", "how.legend.unknown.body"],
];

const HOW_LIMITS = [
  ["info", "how.limit1.title", "how.limit1.body"],
  ["lock", "how.limit2.title", "how.limit2.body"],
  ["server", "how.limit3.title", "how.limit3.body"],
];

const ABOUT_HIGHLIGHTS = [
  ["scale", "about.hl1.title", "about.hl1.body"],
  ["lock", "about.hl2.title", "about.hl2.body"],
  ["layers", "about.hl3.title", "about.hl3.body"],
  ["globe", "about.hl4.title", "about.hl4.body"],
];

const ABOUT_CREDITS = [
  ["globe", "about.credits.doh"],
  ["layers", "about.credits.registry"],
  ["code", "about.credits.icons"],
];

/**
 * Hero highlight chips for the Check page.
 *
 * Parameters
 * ----------
 * helpers
 *     Shell helpers ``{ text, icon }``.
 *
 * Returns
 * -------
 * The ``<ul class="hero-chips">`` markup with four feature pills.
 */
export function heroChipsHtml({ text, icon }) {
  const items = HERO_CHIPS.map(
    ([ic, key]) => `<li class="hero-chip">${icon(ic, 16)}${text("span", key)}</li>`,
  ).join("");
  return `<ul class="hero-chips">${items}</ul>`;
}

/**
 * Full content sections for ``how.html``: 3-step flow, status legend, and
 * limits & privacy.
 *
 * Parameters
 * ----------
 * helpers
 *     Shell helpers ``{ text, icon }``.
 *
 * Returns
 * -------
 * Three ``<section class="wrap info-section">`` blocks.
 */
export function howContentHtml({ text, icon }) {
  const steps = HOW_STEPS.map(
    ([num, ic, titleKey, bodyKey]) =>
      `<li class="card info-card step-card">`
      + `<div class="info-card-head"><span class="step-num" aria-hidden="true">${num}</span>`
      + `<span class="info-glyph">${icon(ic, 20)}</span></div>`
      + `${text("h3", titleKey, 'class="info-card-title"')}`
      + `${text("p", bodyKey, 'class="info-card-body"')}`
      + `</li>`,
  ).join("");

  const legend = HOW_LEGEND.map(
    ([tone, ic, titleKey, bodyKey]) =>
      `<li class="card info-card legend-card" data-tone="${tone}">`
      + `<h3 class="legend-head"><span class="badge" data-tone="${tone}">${icon(ic, 15)}${text("span", titleKey)}</span></h3>`
      + `${text("p", bodyKey, 'class="info-card-body"')}`
      + `</li>`,
  ).join("");

  const limits = HOW_LIMITS.map(
    ([ic, titleKey, bodyKey]) =>
      `<li class="card info-card limit-card">`
      + `<div class="info-card-head"><span class="info-glyph">${icon(ic, 20)}</span>`
      + `${text("h3", titleKey, 'class="info-card-title"')}</div>`
      + `${text("p", bodyKey, 'class="info-card-body"')}`
      + `</li>`,
  ).join("");

  return (
    `<section class="wrap info-section">`
    + `${text("h2", "how.steps.title", 'class="info-title"')}`
    + `<ol class="steps-grid">${steps}</ol>`
    + `</section>`
    + `<section class="wrap info-section">`
    + `${text("h2", "how.legend.title", 'class="info-title"')}`
    + `<ul class="legend-grid">${legend}</ul>`
    + `</section>`
    + `<section class="wrap info-section">`
    + `${text("h2", "how.limits.title", 'class="info-title"')}`
    + `<ul class="limits-grid">${limits}</ul>`
    + `</section>`
  );
}

/**
 * Full content sections for ``about.html``: highlights grid, architecture &
 * open data credits, and author & project links.
 *
 * Parameters
 * ----------
 * helpers
 *     Shell helpers and constants ``{ text, icon, escapeHtml, AUTHOR_NAME, AUTHOR_URL, REPO_URL, DISCLAIMER_URL }``.
 *
 * Returns
 * -------
 * Three ``<section class="wrap info-section">`` blocks.
 */
export function aboutContentHtml({
  text,
  icon,
  escapeHtml,
  AUTHOR_NAME = "Do Hai Son",
  AUTHOR_URL = "https://dohaison.github.io/",
  REPO_URL = "https://github.com/DoHaiSon/reachable",
  DISCLAIMER_URL = "https://github.com/DoHaiSon/reachable/blob/master/DISCLAIMER.md",
}) {
  const highlights = ABOUT_HIGHLIGHTS.map(
    ([ic, titleKey, bodyKey]) =>
      `<li class="card info-card highlight-card">`
      + `<div class="info-card-head"><span class="info-glyph">${icon(ic, 20)}</span>`
      + `${text("h3", titleKey, 'class="info-card-title"')}</div>`
      + `${text("p", bodyKey, 'class="info-card-body"')}`
      + `</li>`,
  ).join("");

  const credits = ABOUT_CREDITS.map(
    ([ic, key]) =>
      `<li class="credits-item"><span class="info-glyph">${icon(ic, 18)}</span>${text("span", key)}</li>`,
  ).join("");

  const linkCard = (href, ic, titleMarkup, descKey, rel = "noopener") =>
    `<a class="card info-card link-card" href="${escapeHtml(href)}" target="_blank" rel="${rel}">`
    + `<div class="link-card-head"><span class="info-glyph">${icon(ic, 20)}</span>`
    + `${titleMarkup}${icon("external", 16, "link-ext")}</div>`
    + `${text("p", descKey, 'class="info-card-body"')}`
    + `</a>`;

  const links =
    linkCard(AUTHOR_URL, "globe", `<h3 class="info-card-title">${escapeHtml(AUTHOR_NAME)}</h3>`, "about.link.author.desc", "author noopener")
    + linkCard(FILEDROP_URL, "zap", text("h3", "about.link.filedrop.title", 'class="info-card-title"'), "about.link.filedrop.desc")
    + linkCard(REPO_URL, "github", text("h3", "about.link.source.title", 'class="info-card-title"'), "about.link.source.desc")
    + linkCard(DISCLAIMER_URL, "scale", text("h3", "about.link.disclaimer.title", 'class="info-card-title"'), "about.link.disclaimer.desc");

  return (
    `<section class="wrap info-section">`
    + `${text("h2", "about.highlights.title", 'class="info-title"')}`
    + `<ul class="highlights-grid">${highlights}</ul>`
    + `</section>`
    + `<section class="wrap info-section">`
    + `${text("h2", "about.credits.title", 'class="info-title"')}`
    + `<div class="card credits-card">${text("p", "about.credits.intro", 'class="credits-intro"')}<ul class="credits-list">${credits}</ul></div>`
    + `</section>`
    + `<section class="wrap info-section">`
    + `${text("h2", "about.links.title", 'class="info-title"')}`
    + `<div class="links-grid">${links}</div>`
    + `</section>`
  );
}
