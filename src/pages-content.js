/**
 * Pure static HTML builders for the Check page hero highlight chips and the
 * How / About page content sections, including animated inline SVG diagrams.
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

const HERO_CHIPS = [
  ["shield", "chip.browser"],
  ["globe", "chip.coverage"],
  ["lock", "chip.noaccount"],
  ["code", "chip.opensource"],
];

const HOW_STEPS = [
  ["01", "radar", "how.step1.title", "how.step1.body", 0],
  ["02", "zap", "how.step2.title", "how.step2.body", 1],
  ["03", "shield", "how.step3.title", "how.step3.body", 2],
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
 * Animated pipeline SVG illustrating Reachable's end-to-end probe flow.
 *
 * Parameters
 * ----------
 * text
 *     Translation helper returning an element with ``data-i18n``.
 *
 * Returns
 * -------
 * Responsive inline ``<svg>`` markup styled strictly through CSS classes.
 */
function howPipelineSvg(text) {
  const flow = (d, flowClass, pktClass) =>
    `<path class="vd-rail" d="${d}"/>`
    + `<path class="vd-dash ${flowClass}" d="${d}"/>`
    + `<path class="vd-packet ${pktClass}" pathLength="100" d="${d}"/>`;

  return (
    `<svg class="visual-svg how-pipeline-svg" viewBox="0 0 720 210" role="img" aria-labelledby="how-pipe-title" focusable="false">`
    + text("title", "how.diag.title", 'id="how-pipe-title"')
    + '<g transform="translate(85 105)"><circle class="vd-halo vd-halo-accent" cx="0" cy="0" r="56"/></g>'
    + '<g transform="translate(635 105)"><circle class="vd-halo vd-halo-ok" cx="0" cy="0" r="56"/></g>'
    + flow("M150 105 C194 105 198 42 242 42", "vd-flow-a", "vd-pkt-a")
    + flow("M150 105 L242 105", "vd-flow-b", "vd-pkt-b")
    + flow("M150 105 C194 105 198 168 242 168", "vd-flow-c", "vd-pkt-c")
    + flow("M478 42 C522 42 526 105 570 105", "vd-flow-d", "vd-pkt-d")
    + flow("M478 105 L570 105", "vd-flow-e", "vd-pkt-e")
    + flow("M478 168 C522 168 526 105 570 105", "vd-flow-f", "vd-pkt-f")
    + '<g class="vd-browser-node">'
    + '<rect class="vd-node" x="20" y="54" width="130" height="102" rx="16"/>'
    + '<line class="vd-divider" x1="20" y1="74" x2="150" y2="74"/>'
    + '<circle class="vd-win-dot vd-win-r" cx="35" cy="64" r="2.6"/>'
    + '<circle class="vd-win-dot vd-win-y" cx="44" cy="64" r="2.6"/>'
    + '<circle class="vd-win-dot vd-win-g" cx="53" cy="64" r="2.6"/>'
    + '<g transform="translate(85 103)">'
    + '<circle class="vd-pulse-ring" cx="0" cy="0" r="14"/>'
    + '<circle class="vd-pulse-ring vd-ring-delay" cx="0" cy="0" r="14"/>'
    + '<path class="vd-arc vd-arc-1" d="M-12 -6a16 16 0 0 1 24 0"/>'
    + '<path class="vd-arc vd-arc-2" d="M-7.5 0a10 10 0 0 1 15 0"/>'
    + '<circle class="vd-core-dot" cx="0" cy="6" r="4"/>'
    + '</g>'
    + text("text", "how.diag.browser", 'x="85" y="140" text-anchor="middle" class="vd-node-title"')
    + '</g>'
    + '<g class="vd-probe-group">'
    + '<rect class="vd-node vd-probe-card" x="242" y="18" width="236" height="48" rx="12"/>'
    + '<g transform="translate(268 42)">'
    + '<circle class="vd-icon-bg vd-bg-accent" cx="0" cy="0" r="14"/>'
    + '<circle class="vd-radar-ring vd-radar-1" cx="0" cy="0" r="9"/>'
    + '<circle class="vd-radar-ring vd-radar-2" cx="0" cy="0" r="9"/>'
    + '<circle class="vd-dot-accent" cx="0" cy="0" r="3.2"/>'
    + '</g>'
    + text("text", "how.diag.probe1", 'x="292" y="39" class="vd-probe-title"')
    + text("text", "how.diag.probe1.sub", 'x="292" y="54" class="vd-probe-sub"')
    + '</g>'
    + '<g class="vd-probe-group">'
    + '<rect class="vd-node vd-probe-card" x="242" y="81" width="236" height="48" rx="12"/>'
    + '<rect class="vd-icon-bg vd-bg-ok" x="254" y="91" width="28" height="28" rx="8"/>'
    + '<g transform="translate(260 112)"><rect class="vd-bar vd-bar-1" x="0" y="-14" width="3" height="14" rx="1.5"/></g>'
    + '<g transform="translate(265 112)"><rect class="vd-bar vd-bar-2" x="0" y="-14" width="3" height="14" rx="1.5"/></g>'
    + '<g transform="translate(270 112)"><rect class="vd-bar vd-bar-3" x="0" y="-14" width="3" height="14" rx="1.5"/></g>'
    + '<g transform="translate(275 112)"><rect class="vd-bar vd-bar-4" x="0" y="-14" width="3" height="14" rx="1.5"/></g>'
    + text("text", "how.diag.probe2", 'x="292" y="102" class="vd-probe-title"')
    + text("text", "how.diag.probe2.sub", 'x="292" y="117" class="vd-probe-sub"')
    + '</g>'
    + '<g class="vd-probe-group">'
    + '<rect class="vd-node vd-probe-card" x="242" y="144" width="236" height="48" rx="12"/>'
    + '<g transform="translate(268 168)">'
    + '<circle class="vd-icon-bg vd-bg-region" cx="0" cy="0" r="14"/>'
    + '<circle class="vd-globe-wire" cx="0" cy="0" r="8.5"/>'
    + '<ellipse class="vd-globe-wire" cx="0" cy="0" rx="4" ry="8.5"/>'
    + '<line class="vd-globe-wire" x1="-8.5" y1="0" x2="8.5" y2="0"/>'
    + '<g class="vd-dns-spin"><circle class="vd-dot-region" cx="11" cy="0" r="2.5"/></g>'
    + '</g>'
    + text("text", "how.diag.probe3", 'x="292" y="165" class="vd-probe-title"')
    + text("text", "how.diag.probe3.sub", 'x="292" y="180" class="vd-probe-sub"')
    + '</g>'
    + '<g class="vd-verdict-node">'
    + '<rect class="vd-node vd-verdict-card" x="570" y="42" width="130" height="126" rx="16"/>'
    + '<rect class="vd-vrow vd-vrow-1" x="582" y="56" width="106" height="17" rx="8.5"/>'
    + '<circle class="vd-vdot vd-cyc-1 vd-dot-ok" cx="593" cy="64.5" r="3.6"/>'
    + text("text", "how.diag.ok", 'x="603" y="68.5" class="vd-vlabel"')
    + '<rect class="vd-vrow vd-vrow-2" x="582" y="76" width="106" height="17" rx="8.5"/>'
    + '<circle class="vd-vdot vd-cyc-2 vd-dot-region" cx="593" cy="84.5" r="3.6"/>'
    + text("text", "how.diag.region", 'x="603" y="88.5" class="vd-vlabel"')
    + '<rect class="vd-vrow vd-vrow-3" x="582" y="96" width="106" height="17" rx="8.5"/>'
    + '<circle class="vd-vdot vd-cyc-3 vd-dot-partial" cx="593" cy="104.5" r="3.6"/>'
    + text("text", "how.diag.partial", 'x="603" y="108.5" class="vd-vlabel"')
    + '<rect class="vd-vrow vd-vrow-4" x="582" y="116" width="106" height="17" rx="8.5"/>'
    + '<circle class="vd-vdot vd-cyc-4 vd-dot-blocked" cx="593" cy="124.5" r="3.6"/>'
    + text("text", "how.diag.blocked", 'x="603" y="128.5" class="vd-vlabel"')
    + text("text", "how.diag.verdict", 'x="635" y="153" text-anchor="middle" class="vd-node-title"')
    + '</g>'
    + '</svg>'
  );
}

/**
 * Animated mini-diagram SVG rendered inside each step card on ``how.html``.
 *
 * Parameters
 * ----------
 * index
 *     Zero-based step index (0: baseline & canary, 1: parallel probes, 2: prism guard).
 *
 * Returns
 * -------
 * Decorative ``<svg>`` markup hidden from screen readers.
 */
function stepMiniSvg(index) {
  if (index === 0) {
    return (
      '<svg class="step-visual-svg step1-svg" viewBox="0 0 220 96" aria-hidden="true" focusable="false">'
      + '<path class="vm-rail" d="M26 42 C68 42 102 15 166 15"/>'
      + '<path class="vm-rail" d="M26 42 C72 42 102 29 166 29"/>'
      + '<path class="vm-rail" d="M26 42 L166 43"/>'
      + '<path class="vm-rail" d="M26 42 C72 42 102 57 166 57"/>'
      + '<path class="vm-dash vm-ok-dash" d="M26 42 C68 42 102 15 166 15"/>'
      + '<path class="vm-dash vm-ok-dash vm-d2" d="M26 42 C72 42 102 29 166 29"/>'
      + '<path class="vm-dash vm-ok-dash vm-d3" d="M26 42 L166 43"/>'
      + '<path class="vm-dash vm-ok-dash vm-d4" d="M26 42 C72 42 102 57 166 57"/>'
      + '<circle class="vm-origin-halo" cx="26" cy="42" r="10"/>'
      + '<circle class="vd-core-dot" cx="26" cy="42" r="5"/>'
      + '<g transform="translate(174 15)"><circle class="vm-host vm-h1" cx="0" cy="0" r="5"/></g>'
      + '<g transform="translate(174 29)"><circle class="vm-host vm-h2" cx="0" cy="0" r="5"/></g>'
      + '<g transform="translate(174 43)"><circle class="vm-host vm-h3" cx="0" cy="0" r="5"/></g>'
      + '<g transform="translate(174 57)"><circle class="vm-host vm-h4" cx="0" cy="0" r="5"/></g>'
      + '<path class="vm-canary-rail" d="M26 42 C46 42 50 78 80 78 L128 78"/>'
      + '<text class="vm-mono" x="86" y="69" text-anchor="middle">.invalid</text>'
      + '<g class="vm-decoy-group"><circle class="vd-dot-partial" cx="38" cy="78" r="4"/></g>'
      + '<path class="vm-shield" d="M142 66 l11 4 v7.5 c0 6.5-4.8 10.5-11 12.5-6.2-2-11-6-11-12.5V70z"/>'
      + '<path class="vm-shield-x" d="M138.5 74.5 l7 7 m0 -7 l-7 7"/>'
      + '<text class="vm-label" x="195" y="39" text-anchor="middle">4x</text>'
      + '</svg>'
    );
  }
  if (index === 1) {
    return (
      '<svg class="step-visual-svg step2-svg" viewBox="0 0 220 96" aria-hidden="true" focusable="false">'
      + '<line class="vm-rail" x1="16" y1="15" x2="204" y2="15"/>'
      + '<line class="vm-rail" x1="16" y1="27" x2="204" y2="27"/>'
      + '<line class="vm-rail" x1="16" y1="39" x2="204" y2="39"/>'
      + '<path class="vm-beam vm-beam-1" pathLength="100" d="M16 15 L204 15"/>'
      + '<path class="vm-beam vm-beam-2" pathLength="100" d="M16 27 L204 27"/>'
      + '<path class="vm-beam vm-beam-3" pathLength="100" d="M16 39 L204 39"/>'
      + '<rect class="vm-pill vm-fb-1" x="14" y="49" width="66" height="19" rx="9.5"/>'
      + '<text class="vm-mono vm-fb-txt" x="47" y="61.5" text-anchor="middle">/favicon.ico</text>'
      + '<path class="vm-arrow" d="M82 58.5 h8 m-2.5 -2.5 l2.5 2.5 -2.5 2.5"/>'
      + '<rect class="vm-pill vm-fb-2" x="92" y="49" width="64" height="19" rx="9.5"/>'
      + '<text class="vm-mono vm-fb-txt" x="124" y="61.5" text-anchor="middle">/robots.txt</text>'
      + '<path class="vm-arrow" d="M158 58.5 h8 m-2.5 -2.5 l2.5 2.5 -2.5 2.5"/>'
      + '<rect class="vm-pill vm-fb-3" x="168" y="49" width="38" height="19" rx="9.5"/>'
      + '<text class="vm-mono vm-fb-txt" x="187" y="61.5" text-anchor="middle">/</text>'
      + '<path class="vm-udp-rail" d="M20 82 Q 56 71 92 82 T 164 82"/>'
      + '<path class="vm-udp-wave" pathLength="100" d="M20 82 Q 56 71 92 82 T 164 82"/>'
      + '<rect class="vm-udp-badge" x="174" y="73" width="32" height="17" rx="8.5"/>'
      + '<text class="vm-mono vm-udp-txt" x="190" y="84.5" text-anchor="middle">UDP</text>'
      + '</svg>'
    );
  }
  return (
    '<svg class="step-visual-svg step3-svg" viewBox="0 0 220 96" aria-hidden="true" focusable="false">'
    + '<path class="vm-rail" d="M14 48 L78 48"/>'
    + '<path class="vm-ab-path" d="M48 44 C42 26 30 22 18 22"/>'
    + '<line class="vm-gate" x1="48" y1="38" x2="48" y2="58"/>'
    + '<text class="vm-mono vm-ab-label" x="16" y="14">AdBlock</text>'
    + '<path class="vm-ab-pkt" pathLength="100" d="M14 48 L48 48 C42 26 30 22 18 22"/>'
    + '<path class="vm-in-pkt" pathLength="100" d="M14 48 L78 48"/>'
    + '<path class="vm-rail" d="M114 48 C126 48 130 22 146 22"/>'
    + '<path class="vm-rail" d="M114 48 L146 48"/>'
    + '<path class="vm-rail" d="M114 48 C126 48 130 74 146 74"/>'
    + '<path class="vm-out-pkt vm-out-ok" pathLength="100" d="M114 48 C126 48 130 22 146 22"/>'
    + '<path class="vm-out-pkt vm-out-region" pathLength="100" d="M114 48 L146 48"/>'
    + '<path class="vm-out-pkt vm-out-blocked" pathLength="100" d="M114 48 C126 48 130 74 146 74"/>'
    + '<g transform="translate(96 48)">'
    + '<polygon class="vm-prism-glow" points="0,-22 22,0 0,22 -22,0"/>'
    + '<polygon class="vm-prism" points="0,-18 18,0 0,18 -18,0"/>'
    + '<circle class="vd-core-dot" cx="0" cy="0" r="3.5"/>'
    + '</g>'
    + '<circle class="vd-dot-ok" cx="152" cy="22" r="3.8"/>'
    + '<text class="vm-label-sm" x="161" y="25">OK</text>'
    + '<circle class="vd-dot-region" cx="152" cy="48" r="3.8"/>'
    + '<text class="vm-label-sm" x="161" y="51">Region</text>'
    + '<circle class="vd-dot-blocked" cx="152" cy="74" r="3.8"/>'
    + '<text class="vm-label-sm" x="161" y="77">Blocked</text>'
    + '</svg>'
  );
}

/**
 * Animated privacy and zero-backend SVG illustrating local browser execution.
 *
 * Parameters
 * ----------
 * text
 *     Translation helper returning an element with ``data-i18n``.
 *
 * Returns
 * -------
 * Responsive inline ``<svg>`` markup styled strictly through CSS classes.
 */
function aboutPrivacySvg(text) {
  return (
    `<svg class="visual-svg about-privacy-svg" viewBox="0 0 720 210" role="img" aria-labelledby="about-priv-title" focusable="false">`
    + text("title", "about.diag.title", 'id="about-priv-title"')
    + '<g transform="translate(235 90)"><ellipse class="vd-halo vd-halo-accent" cx="0" cy="0" rx="188" ry="68"/></g>'
    + '<rect class="vd-sandbox-bg" x="36" y="18" width="398" height="146" rx="73"/>'
    + '<rect class="vd-sandbox-ring" x="36" y="18" width="398" height="146" rx="73"/>'
    + '<ellipse class="vd-orbit-track" cx="235" cy="82" rx="142" ry="44"/>'
    + '<ellipse class="vd-orbit-track vd-orbit-track-inner" cx="235" cy="82" rx="92" ry="30"/>'
    + '<ellipse class="vd-orbit-dot vd-orb-1 vd-dot-ok" pathLength="100" cx="235" cy="82" rx="142" ry="44"/>'
    + '<ellipse class="vd-orbit-dot vd-orb-2 vd-dot-accent" pathLength="100" cx="235" cy="82" rx="142" ry="44"/>'
    + '<ellipse class="vd-orbit-dot vd-orb-3 vd-dot-region" pathLength="100" cx="235" cy="82" rx="142" ry="44"/>'
    + '<ellipse class="vd-orbit-dot vd-orb-4 vd-dot-partial" pathLength="100" cx="235" cy="82" rx="92" ry="30"/>'
    + '<ellipse class="vd-orbit-dot vd-orb-5 vd-dot-ok" pathLength="100" cx="235" cy="82" rx="92" ry="30"/>'
    + '<g transform="translate(235 82)">'
    + '<circle class="vd-pulse-ring vd-shield-halo" cx="0" cy="0" r="30"/>'
    + '<circle class="vd-pulse-ring vd-shield-halo vd-ring-delay" cx="0" cy="0" r="30"/>'
    + '<path class="vd-big-shield" d="M0 -28 l24 9 v17 c0 15.5-10.5 25-24 30-13.5-5-24-14.5-24-30v-17z"/>'
    + '<path class="vd-lock-shackle" d="M-7 -2 v-5 a7 7 0 0 1 14 0 v5"/>'
    + '<rect class="vd-lock-body" x="-10" y="-2" width="20" height="15" rx="3.5"/>'
    + '<circle class="vd-lock-hole" cx="0" cy="5.5" r="2.2"/>'
    + '</g>'
    + text("text", "about.diag.device", 'x="235" y="150" text-anchor="middle" class="vd-node-title"')
    + '<line class="vd-barrier-line" x1="468" y1="24" x2="468" y2="156"/>'
    + '<path class="vd-barrier-pkt" pathLength="100" d="M436 82 L462 82"/>'
    + '<g transform="translate(468 82)">'
    + '<circle class="vd-barrier-badge" cx="0" cy="0" r="10"/>'
    + '<path class="vd-barrier-x" d="M-3.5 -3.5 l7 7 m0 -7 l-7 7"/>'
    + '</g>'
    + '<g class="vd-cloud-group">'
    + '<path class="vd-cloud" d="M556 102 h80 a18 18 0 0 0 3-35.7 a24 24 0 0 0-46-6 a17 17 0 0 0-27 11.5 a15 15 0 0 0-10 30.2 z"/>'
    + '<rect class="vd-server-bar" x="576" y="75" width="40" height="6" rx="2"/>'
    + '<rect class="vd-server-bar" x="576" y="86" width="40" height="6" rx="2"/>'
    + '<line class="vd-slash" x1="548" y1="110" x2="646" y2="48"/>'
    + text("text", "about.diag.nobackend", 'x="596" y="136" text-anchor="middle" class="vd-node-title vd-muted-title"')
    + text("text", "about.diag.noupload", 'x="596" y="152" text-anchor="middle" class="vd-probe-sub"')
    + '</g>'
    + '<g class="vd-badge-strip">'
    + '<rect class="vd-strip-pill" x="156" y="175" width="128" height="24" rx="12"/>'
    + '<circle class="vd-strip-dot vd-strip-1 vd-dot-ok" cx="172" cy="187" r="3.4"/>'
    + text("text", "about.diag.badge.local", 'x="226" y="191" text-anchor="middle" class="vd-strip-text"')
    + '<rect class="vd-strip-pill" x="296" y="175" width="128" height="24" rx="12"/>'
    + '<circle class="vd-strip-dot vd-strip-2 vd-dot-accent" cx="312" cy="187" r="3.4"/>'
    + text("text", "about.diag.badge.uploads", 'x="366" y="191" text-anchor="middle" class="vd-strip-text"')
    + '<rect class="vd-strip-pill" x="436" y="175" width="128" height="24" rx="12"/>'
    + '<circle class="vd-strip-dot vd-strip-3 vd-dot-region" cx="452" cy="187" r="3.4"/>'
    + text("text", "about.diag.badge.license", 'x="506" y="191" text-anchor="middle" class="vd-strip-text"')
    + '</g>'
    + '</svg>'
  );
}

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
 * Full content sections for ``how.html``: animated pipeline hero, 3-step flow
 * with mini-diagrams, status legend, and limits & privacy.
 *
 * Parameters
 * ----------
 * helpers
 *     Shell helpers ``{ text, icon }``.
 *
 * Returns
 * -------
 * The visual pipeline section plus three ``<section class="wrap info-section">`` blocks.
 */
export function howContentHtml({ text, icon }) {
  const steps = HOW_STEPS.map(
    ([num, ic, titleKey, bodyKey, idx]) =>
      `<li class="card info-card step-card">`
      + `<div class="info-card-head"><span class="step-num" aria-hidden="true">${num}</span>`
      + `<span class="info-glyph">${icon(ic, 20)}</span></div>`
      + `<div class="step-visual">${stepMiniSvg(idx)}</div>`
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
    `<section class="wrap visual-section">`
    + `<figure class="card visual-stage">${howPipelineSvg(text)}`
    + `${text("figcaption", "how.diag.caption", 'class="visual-caption"')}</figure>`
    + `</section>`
    + `<section class="wrap info-section">`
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
 * Full content sections for ``about.html``: animated privacy diagram,
 * highlights grid, architecture & open data credits, and author & project links.
 *
 * Parameters
 * ----------
 * helpers
 *     Shell helpers and constants ``{ text, icon, escapeHtml, AUTHOR_NAME, AUTHOR_URL, REPO_URL, DISCLAIMER_URL }``.
 *
 * Returns
 * -------
 * The visual privacy section plus three ``<section class="wrap info-section">`` blocks.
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
    + linkCard(REPO_URL, "github", text("h3", "about.link.source.title", 'class="info-card-title"'), "about.link.source.desc")
    + linkCard(DISCLAIMER_URL, "scale", text("h3", "about.link.disclaimer.title", 'class="info-card-title"'), "about.link.disclaimer.desc");

  return (
    `<section class="wrap visual-section">`
    + `<figure class="card visual-stage">${aboutPrivacySvg(text)}`
    + `${text("figcaption", "about.diag.caption", 'class="visual-caption"')}</figure>`
    + `</section>`
    + `<section class="wrap info-section">`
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
