/**
 * The check page: immediately runs a full check across categories and fills
 * results in as the engine reports them, alongside the user's current public
 * IP and network metadata. All text is bound to i18n keys, so a language
 * switch during a run updates it in place.
 *
 * The engine is passed in: the fake engine for demo mode (src/ui/fake-engine.js),
 * or the real one (src/engine/run.js). Both take start(options, listener) and plan(options).
 */
import { bind, onLangChange, t } from "../i18n/index.js";
import {
  LABEL_LOOK, VERDICT_LOOK, applyEvent, band, categoryMetrics, countryFlag, createResults, deserializeResults,
  formatLocation, hasClientBlocked, monogram, serializeResults, servicesOf, sortPlanes, summarize, summaryKey,
} from "./view.js";

const SVG = "http://www.w3.org/2000/svg";
const PHONE = "(max-width: 640px)";
export const RUN_CACHE_KEY = "reachable.lastRun";

/**
 * Whether a translation key exists.
 *
 * Parameters
 * ----------
 * key
 *     Translation key.
 *
 * Returns
 * -------
 * True when the current or English dictionary has it.
 */
function hasKey(key) {
  return t(key) !== key;
}

/**
 * Make an element.
 *
 * Parameters
 * ----------
 * doc
 *     The document.
 * tag
 *     Tag name.
 * props
 *     Class name (string) or an object of attributes, ``class`` and ``text`` included.
 * children
 *     Child nodes.
 *
 * Returns
 * -------
 * The element.
 */
function el(doc, tag, props = {}, ...children) {
  const node = doc.createElement(tag);
  const attrs = typeof props === "string" ? { class: props } : props;
  for (const [name, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (name === "text") node.textContent = value;
    else node.setAttribute(name, value === true ? "" : value);
  }
  node.append(...children.filter(Boolean));
  return node;
}

/**
 * An icon from the page sprite (``<symbol id="i-name">`` drawn by src/shell.js).
 *
 * Parameters
 * ----------
 * doc
 *     The document.
 * name
 *     Sprite name, such as "ok".
 * size
 *     Width and height in CSS pixels.
 *
 * Returns
 * -------
 * The ``<svg>`` element, hidden from screen readers.
 */
export function spriteIcon(doc, name, size = 16) {
  const svg = doc.createElementNS(SVG, "svg");
  for (const [k, v] of Object.entries({ class: "icon", width: size, height: size, "aria-hidden": "true", focusable: "false" })) svg.setAttribute(k, v);
  const use = doc.createElementNS(SVG, "use");
  use.setAttribute("href", "#i-" + name);
  svg.append(use);
  return svg;
}

/**
 * Make an SVG element with attributes and children.
 *
 * Parameters
 * ----------
 * doc
 *     The document.
 * tag
 *     SVG tag name.
 * attrs
 *     Attributes object.
 * children
 *     Child SVG nodes.
 *
 * Returns
 * -------
 * The SVG element.
 */
function svgEl(doc, tag, attrs = {}, ...children) {
  const node = doc.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined && v !== false) node.setAttribute(k, String(v));
  }
  node.append(...children.filter(Boolean));
  return node;
}

/**
 * Sleek category icon badge from the page sprite.
 *
 * Parameters
 * ----------
 * doc
 *     The document.
 * id
 *     Category id.
 * size
 *     Icon size in CSS pixels.
 *
 * Returns
 * -------
 * The ``<span class="cat-icon">`` element.
 */
function catIcon(doc, id, size = 18) {
  return el(doc, "span", { class: "cat-icon", "aria-hidden": "true" }, spriteIcon(doc, "cat_" + id, size));
}

/**
 * Lightweight inline SVG illustration of a person working at a laptop with
 * pulsing signal waves, shown while probes run.
 *
 * Parameters
 * ----------
 * doc
 *     The document.
 *
 * Returns
 * -------
 * The ``<div class="worker-anim">`` element.
 */
function workerIllustration(doc) {
  const svg = svgEl(doc, "svg", {
    class: "worker-svg", viewBox: "0 0 92 72", width: "78", height: "61",
    "aria-hidden": "true", focusable: "false",
  },
    svgEl(doc, "path", { class: "w-wave w-wave-1", d: "M68 25a7 7 0 0 1 6 6" }),
    svgEl(doc, "path", { class: "w-wave w-wave-2", d: "M70 19a13 13 0 0 1 11 11" }),
    svgEl(doc, "path", { class: "w-wave w-wave-3", d: "M72 13a19 19 0 0 1 16 16" }),
    svgEl(doc, "line", { class: "w-desk", x1: "6", y1: "58", x2: "86", y2: "58" }),
    svgEl(doc, "rect", { class: "w-mug", x: "10", y: "48", width: "8", height: "10", rx: "2" }),
    svgEl(doc, "path", { class: "w-mug-handle", d: "M18 50.5h2a2 2 0 0 1 0 4h-2" }),
    svgEl(doc, "path", { class: "w-torso", d: "M24 58c0-11 6-18 14-18s14 7 14 18" }),
    svgEl(doc, "g", { class: "w-head" },
      svgEl(doc, "circle", { class: "w-face", cx: "38", cy: "28", r: "9" }),
      svgEl(doc, "path", { class: "w-hair", d: "M29.5 26.5c1-6.5 16-7.5 17 0-3.5-2.5-11.5-2.5-17 0z" }),
    ),
    svgEl(doc, "rect", { class: "w-laptop-base", x: "45", y: "53", width: "26", height: "5", rx: "2" }),
    svgEl(doc, "path", { class: "w-laptop-screen", d: "M63 53l6-20a2 2 0 0 1 2-1.4h3a1.5 1.5 0 0 1 1.4 2l-6.4 19.4z" }),
    svgEl(doc, "rect", { class: "w-hand w-hand-l", x: "45", y: "48.5", width: "7", height: "4", rx: "2" }),
    svgEl(doc, "rect", { class: "w-hand w-hand-r", x: "53", y: "48.5", width: "7", height: "4", rx: "2" }),
  );
  return el(doc, "div", { class: "worker-anim", "aria-hidden": "true" }, svg);
}

/**
 * A status badge: icon and text, coloured by tone, so status is never colour alone.
 *
 * Parameters
 * ----------
 * doc
 *     The document.
 * look
 *     Object with icon and tone.
 * key
 *     Translation key of the text.
 * params
 *     Placeholder values.
 *
 * Returns
 * -------
 * The ``<span class="badge">`` element.
 */
function badge(doc, look, key, params = {}) {
  const label = bind(el(doc, "span"), key, params);
  const node = el(doc, "span", { class: "badge", "data-tone": look.tone }, spriteIcon(doc, look.icon, 16), label);
  node.dataset.icon = look.icon;
  return node;
}

/**
 * Open a dialog as a modal where the browser can, else just show it.
 *
 * Parameters
 * ----------
 * dialog
 *     The ``<dialog>`` element.
 */
function openDialog(dialog) {
  if (dialog.open) return;
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
}

/**
 * Close a dialog.
 *
 * Parameters
 * ----------
 * dialog
 *     The ``<dialog>`` element.
 */
function closeDialog(dialog) {
  if (typeof dialog.close === "function") dialog.close();
  else {
    dialog.removeAttribute("open");
    dialog.dispatchEvent(new dialog.ownerDocument.defaultView.Event("close"));
  }
}

/**
 * Let a sheet be dragged down to close on phones.
 *
 * Parameters
 * ----------
 * dialog
 *     The sheet ``<dialog>``.
 * handles
 *     Elements that start a drag.
 * win
 *     The window.
 */
function dragToClose(dialog, handles, win) {
  let startY = null;
  let delta = 0;
  let rafId = null;
  const body = dialog.querySelector(".sheet-body");
  const flushDrag = () => {
    rafId = null;
    if (startY === null) return;
    dialog.style.setProperty("--drag", delta + "px");
  };
  const move = (event) => {
    if (startY === null) return;
    delta = Math.max(0, event.clientY - startY);
    if (rafId === null) {
      if (typeof win.requestAnimationFrame === "function") {
        rafId = win.requestAnimationFrame(flushDrag);
      } else {
        flushDrag();
      }
    }
  };
  const up = () => {
    if (startY === null) return;
    startY = null;
    if (rafId !== null) {
      win.cancelAnimationFrame?.(rafId);
      rafId = null;
    }
    dialog.classList.remove("dragging");
    dialog.style.removeProperty("--drag");
    if (delta > 90) closeDialog(dialog);
    delta = 0;
  };
  for (const handle of handles) {
    handle.addEventListener("pointerdown", (event) => {
      if (!win.matchMedia?.(PHONE).matches || event.target.closest("button")) return;
      if (body && body.scrollTop > 0) return;
      startY = event.clientY;
      delta = 0;
      dialog.classList.add("dragging");
      handle.setPointerCapture?.(event.pointerId);
    });
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  }
}

/**
 * A sheet: a ``<dialog>`` that is a bottom sheet on phones and a side panel
 * or centred card on wider screens (CSS), with a grip and a head row.
 *
 * Parameters
 * ----------
 * doc
 *     The document.
 * className
 *     Extra class.
 * titleId
 *     Id for the title element.
 *
 * Returns
 * -------
 * Object with dialog, head, title, body, back and close elements.
 */
function sheet(doc, className, titleId) {
  const back = el(doc, "button", { type: "button", class: "icon-btn sheet-back", hidden: true }, spriteIcon(doc, "back", 20));
  const close = el(doc, "button", { type: "button", class: "icon-btn sheet-close" }, spriteIcon(doc, "close", 20));
  bind(back, "panel.back", {}, "aria-label");
  bind(close, "panel.close", {}, "aria-label");
  const sheetCatIcon = el(doc, "span", { class: "cat-icon sheet-cat-icon", "aria-hidden": "true", hidden: true });
  const title = el(doc, "h2", { class: "sheet-title", id: titleId });
  const head = el(doc, "div", "sheet-head", back, sheetCatIcon, title, close);
  const body = el(doc, "div", "sheet-body");
  const dialog = el(doc, "dialog", { class: "sheet glass " + className, "aria-labelledby": titleId },
    el(doc, "div", { class: "sheet-grip", "aria-hidden": "true" }), head, body);
  close.addEventListener("click", () => closeDialog(dialog));
  // A click on the dimmed backdrop lands on the dialog itself.
  dialog.addEventListener("click", (event) => { if (event.target === dialog) closeDialog(dialog); });
  dragToClose(dialog, [dialog.querySelector(".sheet-grip"), head], doc.defaultView);
  doc.body.append(dialog);
  return { dialog, head, catIcon: sheetCatIcon, title, body, back, close };
}

/**
 * Service icon plate: renders the bundled local icon when available, with a
 * clean fallback to the colored monogram plate if loading fails.
 *
 * Parameters
 * ----------
 * doc
 *     The document.
 * service
 *     Service object.
 *
 * Returns
 * -------
 * The ``<span class="plate">`` element.
 */
function servicePlate(doc, service) {
  const mark = monogram(service.name, service.id);
  const plate = el(doc, "span", { class: "plate", "aria-hidden": "true" });
  plate.style.setProperty("--hue", mark.hue);
  const iconPath = service.icon?.source === "local" && service.icon?.path;
  if (iconPath) {
    plate.classList.add("plate-has-icon");
    const img = el(doc, "img", {
      class: "plate-img",
      src: "./" + iconPath,
      alt: "",
      width: "32",
      height: "32",
      loading: "lazy",
      decoding: "async",
    });
    img.addEventListener("error", () => {
      plate.classList.remove("plate-has-icon");
      plate.textContent = mark.letter;
    }, { once: true });
    plate.append(img);
  } else {
    plate.textContent = mark.letter;
  }
  return plate;
}

/**
 * Wire up the check page and immediately start a full check.
 *
 * Parameters
 * ----------
 * doc
 *     The document.
 * section
 *     The results section (``data-section="services"``).
 * options
 *     engine: object with registry, plan(options) and start(options, listener).
 *     demo: true when the engine plays back made up results, shown as a line.
 *     categories: optional list of category ids to check (all categories when omitted).
 *     fetchIpInfo: optional async function({signal}) returning {ok, ip, country, city, asn, org}.
 *     splashMs: optional duration before auto-dismissing #splash (default 2800 ms; 0 hides immediately).
 *
 * Returns
 * -------
 * Controller for tests: start(mode), results(), openCategory(id), openService(id), panel, refreshIp().
 */
export function mountApp(doc, section, { engine, demo = false, categories = undefined, fetchIpInfo = null, splashMs = 2800 }) {
  const win = doc.defaultView;
  const registry = engine.registry;
  const byId = new Map(registry.services.map((s) => [s.id, s]));

  let results = null;
  let run = null;
  let lastMode = "full";
  let panelView = null;
  let ipSeq = 0;
  let ipController = null;
  let lastIpInfo = null;
  const scope = JSON.stringify({ demo: Boolean(demo), categories: categories?.length ? [...categories] : null });

  function getSessionStorage() {
    try {
      return win?.sessionStorage || null;
    } catch {
      return null;
    }
  }

  function isReloadNavigation() {
    try {
      return win?.performance?.getEntriesByType?.("navigation")?.[0]?.type === "reload";
    } catch {
      return false;
    }
  }

  function readCachedRun() {
    try {
      const raw = getSessionStorage()?.getItem(RUN_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || parsed.v !== 1 || parsed.scope !== scope) return null;
      const restored = deserializeResults(parsed.results);
      if (!restored || !restored.ended || restored.stopped || restored.offline) return null;
      const ipInfo = parsed.ipInfo && typeof parsed.ipInfo === "object" && parsed.ipInfo.ok && typeof parsed.ipInfo.ip === "string" && parsed.ipInfo.ip
        ? parsed.ipInfo
        : null;
      return { results: restored, ipInfo };
    } catch {
      return null;
    }
  }

  function saveCachedRun() {
    if (!results || !results.ended || results.stopped || results.offline) return;
    const serialized = serializeResults(results);
    if (!serialized) return;
    try {
      getSessionStorage()?.setItem(RUN_CACHE_KEY, JSON.stringify({
        v: 1,
        scope,
        savedAt: Date.now(),
        results: serialized,
        ipInfo: lastIpInfo,
      }));
    } catch { /* ignore when storage is unavailable or full */ }
  }

  function clearCachedRun() {
    try {
      getSessionStorage()?.removeItem(RUN_CACHE_KEY);
    } catch { /* ignore when storage is unavailable */ }
  }

  // ---------- Full-screen splash overlay ----------
  const SPLASH_STEPS = ["splash.step1", "splash.step2", "splash.step3"];
  const splash = doc.getElementById("splash");
  const splashStatus = splash?.querySelector("#splash-status") || null;
  const splashSkip = splash?.querySelector("#splash-skip") || null;
  let splashDismissed = false;
  let splashStep = 0;
  let splashTimer = null;
  let splashRotateTimer = null;
  let splashFadeTimer = null;

  function clearSplashTimers() {
    if (splashTimer !== null) {
      win.clearTimeout?.(splashTimer);
      splashTimer = null;
    }
    if (splashRotateTimer !== null) {
      win.clearTimeout?.(splashRotateTimer);
      splashRotateTimer = null;
    }
    if (splashFadeTimer !== null) {
      win.clearTimeout?.(splashFadeTimer);
      splashFadeTimer = null;
    }
  }

  function dismissSplash({ immediate = false } = {}) {
    if (!splash || splashDismissed) return;
    splashDismissed = true;
    clearSplashTimers();
    splash.classList.add("splash-out");
    if (immediate || typeof win.setTimeout !== "function") {
      splash.hidden = true;
      return;
    }
    splashFadeTimer = win.setTimeout(() => {
      splashFadeTimer = null;
      splash.hidden = true;
    }, 400);
  }

  function scheduleSplashRotate() {
    if (!splash || splashDismissed || !splashStatus || splashStep >= SPLASH_STEPS.length - 1) return;
    if (typeof win.setTimeout !== "function") return;
    splashRotateTimer = win.setTimeout(() => {
      splashRotateTimer = null;
      if (splashDismissed) return;
      splashStep += 1;
      bind(splashStatus, SPLASH_STEPS[splashStep]);
      scheduleSplashRotate();
    }, 950);
  }

  function initSplash() {
    if (!splash) return;
    splashSkip?.addEventListener("click", () => dismissSplash());
    if (splashMs <= 0) {
      dismissSplash({ immediate: true });
    } else {
      splash.hidden = false;
      splash.classList.remove("splash-out");
      if (splashStatus) bind(splashStatus, SPLASH_STEPS[0]);
      scheduleSplashRotate();
      if (typeof win.setTimeout === "function") {
        splashTimer = win.setTimeout(() => {
          splashTimer = null;
          dismissSplash();
        }, splashMs);
      }
    }
  }

  // ---------- IP & network info card ----------
  const ipBar = el(doc, "div", { class: "card ip-bar", role: "status", "aria-live": "polite", hidden: !fetchIpInfo });
  bind(ipBar, "ip.label", {}, "aria-label");
  const transportRow = el(doc, "div", { class: "ip-transport", hidden: true });
  let copyTimer = null;
  let pingCell = null;
  let pingValue = null;

  function clearCopyTimer() {
    if (copyTimer !== null) {
      win.clearTimeout?.(copyTimer);
      copyTimer = null;
    }
  }

  function updatePing() {
    if (!pingCell || !pingValue) return;
    if (results && Number.isFinite(results.r0)) {
      pingCell.hidden = false;
      bind(pingValue, "ip.ping_ms", { ms: Math.round(results.r0) });
    } else {
      pingCell.hidden = true;
    }
  }

  function updateTransport() {
    const hasBaseline = Boolean(results && Number.isFinite(results.r0));
    if (!hasBaseline) {
      transportRow.hidden = true;
      transportRow.replaceChildren();
      if (!fetchIpInfo) ipBar.hidden = true;
      return;
    }
    const pills = [
      el(doc, "span", { class: "ip-pill ip-transport-pill", "data-tone": "ok" }, bind(el(doc, "span"), "transport.https")),
    ];
    if (results.altPorts === "ok") {
      pills.push(el(doc, "span", { class: "ip-pill ip-transport-pill", "data-tone": "ok" }, bind(el(doc, "span"), "transport.ports_ok")));
    } else if (results.altPorts === "fail" || results.altPorts === "timeout") {
      pills.push(el(doc, "span", { class: "ip-pill ip-transport-pill", "data-tone": "partial" }, bind(el(doc, "span"), "transport.ports_blocked")));
    }
    if (results.udp === "ok") {
      pills.push(el(doc, "span", { class: "ip-pill ip-transport-pill", "data-tone": "ok" }, bind(el(doc, "span"), "transport.udp_ok")));
    } else if (results.udp === "fail" || results.udp === "timeout") {
      pills.push(el(doc, "span", { class: "ip-pill ip-transport-pill", "data-tone": "partial" }, bind(el(doc, "span"), "transport.udp_blocked")));
    }
    if (results.ws === "ok") {
      pills.push(el(doc, "span", { class: "ip-pill ip-transport-pill", "data-tone": "ok" }, bind(el(doc, "span"), "transport.ws_ok")));
    } else if (results.ws === "fail" || results.ws === "timeout") {
      pills.push(el(doc, "span", { class: "ip-pill ip-transport-pill", "data-tone": "partial" }, bind(el(doc, "span"), "transport.ws_blocked")));
    }
    transportRow.replaceChildren(...pills);
    transportRow.hidden = false;
    if (!fetchIpInfo && !lastIpInfo) {
      ipBar.replaceChildren(transportRow);
      ipBar.hidden = false;
    }
  }

  function ipDetail(iconName, labelKey, ...valueChildren) {
    return el(doc, "div", "ip-cell",
      spriteIcon(doc, iconName, 16),
      el(doc, "div", "ip-cell-body",
        bind(el(doc, "span", "ip-k"), labelKey),
        el(doc, "span", "ip-v", ...valueChildren)));
  }

  function renderIpLoading() {
    clearCopyTimer();
    pingCell = null;
    pingValue = null;
    ipBar.dataset.state = "loading";
    ipBar.replaceChildren(el(doc, "div", "ip-status", spriteIcon(doc, "region", 16), bind(el(doc, "span", "ip-text"), "ip.loading")), transportRow);
  }

  function renderIpUnavailable() {
    clearCopyTimer();
    pingCell = null;
    pingValue = null;
    ipBar.dataset.state = "unavailable";
    ipBar.replaceChildren(el(doc, "div", "ip-status", spriteIcon(doc, "region", 16), bind(el(doc, "span", "ip-text"), "ip.unavailable")), transportRow);
  }

  function renderIpInfo(info) {
    clearCopyTimer();
    ipBar.dataset.state = "ready";
    const typeLabel = info.type || (info.ip.includes(":") ? "IPv6" : "IPv4");
    const copyBtn = el(doc, "button", { type: "button", class: "icon-btn ip-copy" }, spriteIcon(doc, "copy", 16));
    bind(copyBtn, "ip.copy", {}, "aria-label");
    bind(copyBtn, "ip.copy", {}, "title");
    copyBtn.addEventListener("click", () => {
      const done = () => {
        clearCopyTimer();
        copyBtn.dataset.copied = "true";
        copyBtn.replaceChildren(spriteIcon(doc, "check", 16));
        bind(copyBtn, "ip.copied", {}, "aria-label");
        bind(copyBtn, "ip.copied", {}, "title");
        copyTimer = win.setTimeout?.(() => {
          copyTimer = null;
          delete copyBtn.dataset.copied;
          copyBtn.replaceChildren(spriteIcon(doc, "copy", 16));
          bind(copyBtn, "ip.copy", {}, "aria-label");
          bind(copyBtn, "ip.copy", {}, "title");
        }, 1800) ?? null;
      };
      try {
        const result = win.navigator?.clipboard?.writeText(info.ip);
        if (result && typeof result.then === "function") result.then(done, () => {});
        else if (result !== undefined) done();
      } catch { /* ignore when clipboard access is unavailable */ }
    });

    const top = el(doc, "div", "ip-main",
      el(doc, "span", { class: "ip-glyph", "aria-hidden": "true" }, spriteIcon(doc, "region", 18)),
      el(doc, "div", "ip-primary",
        bind(el(doc, "span", "ip-k"), "ip.address"),
        el(doc, "div", "ip-val-row",
          el(doc, "span", { class: "ip-addr", text: info.ip }),
          el(doc, "span", { class: "ip-pill", text: typeLabel }))),
      copyBtn);

    const details = [];
    const loc = formatLocation(info);
    if (loc) {
      const flag = countryFlag(info.country);
      const locNodes = flag
        ? [el(doc, "span", { class: "ip-flag", "aria-hidden": "true", text: flag }), el(doc, "span", { text: loc })]
        : [el(doc, "span", { text: loc })];
      details.push(ipDetail("pin", "ip.location", ...locNodes));
    }
    const networkName = info.org || info.isp || "";
    if (networkName || info.asn) {
      const netNodes = [];
      if (networkName) netNodes.push(el(doc, "span", { class: "ip-org", text: networkName }));
      if (info.asn) netNodes.push(el(doc, "span", { class: "ip-pill ip-asn", text: `AS${info.asn}` }));
      details.push(ipDetail("network", "ip.network", ...netNodes));
    }
    if (info.timezone) {
      details.push(ipDetail("clock", "ip.timezone", el(doc, "span", { text: info.timezone })));
    }
    pingValue = el(doc, "span", "ip-ping-val");
    pingCell = ipDetail("ping", "ip.ping", pingValue);
    pingCell.hidden = true;
    details.push(pingCell);

    ipBar.replaceChildren(top, el(doc, "div", "ip-details", ...details), transportRow);
    updatePing();
    updateTransport();
  }

  function refreshIp() {
    if (!fetchIpInfo) {
      ipBar.hidden = true;
      return Promise.resolve(null);
    }
    ipBar.hidden = false;
    ipController?.abort();
    ipController = typeof AbortController === "function" ? new AbortController() : null;
    const seq = ++ipSeq;
    renderIpLoading();
    return new Promise((resolve) => {
      const settle = (info) => {
        if (seq !== ipSeq) {
          resolve(null);
          return;
        }
        if (info && info.ok && info.ip) {
          lastIpInfo = info;
          renderIpInfo(info);
          if (results?.ended && !results.stopped && !results.offline) saveCachedRun();
        } else {
          lastIpInfo = null;
          renderIpUnavailable();
        }
        resolve(info && info.ok && typeof info.country === "string" && info.country ? info.country : null);
      };
      const fail = () => {
        if (seq === ipSeq) {
          lastIpInfo = null;
          renderIpUnavailable();
        }
        resolve(null);
      };
      try {
        Promise.resolve(fetchIpInfo(ipController ? { signal: ipController.signal } : {})).then(settle, fail);
      } catch {
        fail();
      }
    });
  }

  // ---------- Results ----------
  const summaryLine = el(doc, "p", { class: "summary-line", "aria-live": "polite" });
  const summaryStats = el(doc, "div", { class: "summary-stats", hidden: true });
  const worker = workerIllustration(doc);
  const progressText = el(doc, "p", { class: "progress-text", id: "progress-text" });
  const progressFill = el(doc, "span", "progress-fill");
  const progress = el(doc, "div", { class: "progress", role: "progressbar", "aria-valuemin": "0", "aria-labelledby": "progress-text" }, progressFill);
  const stopButton = el(doc, "button", { type: "button", class: "btn" }, spriteIcon(doc, "stop", 16), bind(el(doc, "span"), "run.stop"));
  const againButton = el(doc, "button", { type: "button", class: "btn primary", hidden: true }, spriteIcon(doc, "again", 16), bind(el(doc, "span"), "run.again"));
  const stoppedNote = bind(el(doc, "p", { class: "stopped-note", hidden: true }), "run.stopped");
  const blockerWarn = el(doc, "p", { class: "blocker-warn", role: "status", hidden: true },
    spriteIcon(doc, "warn", 16), bind(el(doc, "span"), "warn.client_blocked"));
  const interceptWarn = el(doc, "p", { class: "blocker-warn intercept-warn", role: "status", hidden: true },
    spriteIcon(doc, "warn", 16), bind(el(doc, "span"), "warn.intercepted"));
  const demoNote = demo ? bind(el(doc, "p", { class: "demo-note", "data-demo": "" }), "run.demo") : null;
  const summaryHead = el(doc, "div", "summary-head",
    el(doc, "div", "summary-copy", summaryLine, summaryStats),
    worker);
  const summaryCard = el(doc, "div", "card summary", summaryHead, progress,
    el(doc, "div", "summary-foot", progressText, el(doc, "div", "summary-actions", stopButton, againButton)),
    stoppedNote, interceptWarn, blockerWarn);
  const grid = el(doc, "ul", "cat-grid");
  const gridTitle = bind(el(doc, "h3", "block-title"), "results.grid");
  const resultsBox = el(doc, "div", "results",
    bind(el(doc, "h2", "visually-hidden"), "results.title"), ipBar, demoNote, summaryCard, gridTitle, grid);
  section.replaceChildren(resultsBox);

  // Floating progress pill while the summary card is out of view (third glass surface).
  const pillText = el(doc, "span", "pill-text");
  const pillStop = el(doc, "button", { type: "button", class: "icon-btn" }, spriteIcon(doc, "stop", 18));
  bind(pillStop, "run.stop", {}, "aria-label");
  const pill = el(doc, "div", { class: "run-pill glass", hidden: true }, el(doc, "span", "pill-dot"), pillText, pillStop);
  doc.body.append(pill);
  let summaryVisible = true;
  const updatePill = () => { pill.hidden = !results || results.ended || summaryVisible; };
  if (typeof win.IntersectionObserver === "function") {
    new win.IntersectionObserver((entries) => {
      summaryVisible = entries[0].isIntersecting;
      updatePill();
    }).observe(summaryCard);
  }

  stopButton.addEventListener("click", () => run?.stop());
  pillStop.addEventListener("click", () => run?.stop());
  againButton.addEventListener("click", () => {
    clearCachedRun();
    start("full", { focus: true });
  });

  let lastStatsSig = "";

  function updateSummary() {
    const summary = summarize(results);
    const key = summaryKey(summary);
    const { ok, partial, blocked, unknown, total } = summary.counts;
    const params = { ok, total, blocked };
    // Same sentence: leave the live region alone so screen readers do not repeat it.
    if (summaryLine.textContent !== t(key, params)) bind(summaryLine, key, params);
    const showStats = !summary.offline && total > 0;
    summaryStats.hidden = !showStats;
    if (showStats) {
      const sig = `${ok},${partial},${blocked},${unknown}`;
      if (sig !== lastStatsSig) {
        lastStatsSig = sig;
        const chips = [badge(doc, { icon: "ok", tone: "ok" }, "stats.ok", { n: ok })];
        if (partial > 0) chips.push(badge(doc, { icon: "partial", tone: "partial" }, "stats.partial", { n: partial }));
        chips.push(badge(doc, { icon: "blocked", tone: "blocked" }, "stats.blocked", { n: blocked }));
        if (unknown > 0) chips.push(badge(doc, { icon: "unknown", tone: "unknown" }, "stats.unknown", { n: unknown }));
        summaryStats.replaceChildren(...chips);
      }
    } else {
      lastStatsSig = "";
    }
    bind(progressText, "progress.text", { checked: results.checked, total: results.total });
    bind(pillText, "progress.text", { checked: results.checked, total: results.total });
    const doneRatio = results.total ? (results.checked / results.total) : 1;
    progress.setAttribute("aria-valuemax", String(results.total));
    progress.setAttribute("aria-valuenow", String(results.checked));
    progressFill.style.setProperty("--done", doneRatio);
    const ended = results.ended;
    summaryCard.hidden = false;
    stopButton.hidden = ended;
    againButton.hidden = !ended;
    stoppedNote.hidden = !results.stopped;
    interceptWarn.hidden = !results.intercepted;
    blockerWarn.hidden = !hasClientBlocked(results);
    gridTitle.hidden = summary.offline;
    grid.hidden = summary.offline;
    resultsBox.dataset.phase = summary.phase;
    updatePill();
  }

  /**
   * Draw or update one category card.
   *
   * Parameters
   * ----------
   * id
   *     Category id.
   */
  function updateCard(id) {
    const state = results.categories.get(id);
    let card = grid.querySelector(`[data-cat="${id}"]`);
    if (!card) {
      card = el(doc, "button", { type: "button", class: "cat-card", "data-cat": id, "aria-haspopup": "dialog" },
        el(doc, "span", "cat-head", catIcon(doc, id, 18), bind(el(doc, "span", "cat-name"), "cat." + id)),
        el(doc, "span", "badge-slot"),
        el(doc, "span", { class: "band", role: "img" }, el(doc, "span", "band-range"), el(doc, "span", "band-mark")),
        el(doc, "span", "cat-count"));
      card.addEventListener("click", () => openCategory(id, card));
      grid.append(el(doc, "li", "cat-cell", card));
    }
    const metrics = categoryMetrics(results, id);
    const label = metrics.label;
    const look = LABEL_LOOK[label];
    card.dataset.tone = look.tone;
    card.dataset.label = label;
    const key = label === "waiting" || label === "checking" ? "card." + label : "label." + label;
    card.querySelector(".badge-slot").replaceChildren(badge(doc, look, key));
    const pos = band(state, metrics);
    const track = card.querySelector(".band");
    track.style.setProperty("--lo", pos.lo + "%");
    track.style.setProperty("--hi", pos.hi + "%");
    track.style.setProperty("--mark", (pos.mark ?? 0) + "%");
    track.dataset.mark = pos.mark === null ? "none" : "show";
    if (metrics.total > 0) bind(track, "band.connected", { pct: metrics.pct }, "aria-label");
    else bind(track, "band.label", { lo: pos.lo, hi: pos.hi }, "aria-label");
    const countLine = card.querySelector(".cat-count");
    if (metrics.total > 0) bind(countLine, "card.connected", { ok: metrics.ok, total: metrics.total });
    else countLine.textContent = "";
    card.querySelector(".cat-few")?.remove();
  }

  /**
   * A service tile: a link to the homepage, plus a details button.
   *
   * Parameters
   * ----------
   * service
   *     Service object (or a custom host stand-in with id, name and homepage).
   *
   * Returns
   * -------
   * The ``<li class="tile">`` element.
   */
  function tile(service) {
    const entry = results?.services.get(service.id);
    const value = entry ? entry.verdict.verdict : "untested";
    const look = VERDICT_LOOK[value];
    const statusKey = entry ? "verdict." + value : "tile.untested";
    const plate = servicePlate(doc, service);
    const link = el(doc, "a", { class: "tile-link", href: service.homepage, target: "_blank", rel: "noopener noreferrer", "aria-keyshortcuts": entry ? "i" : null },
      plate, el(doc, "span", { class: "tile-name", text: service.name }), badge(doc, look, statusKey));
    bind(link, "tile.link", { name: service.name, status: () => t(statusKey) }, "aria-label");
    const node = el(doc, "li", { class: "tile", "data-tone": look.tone, "data-service": service.id }, link);
    if (entry) {
      const info = el(doc, "button", { type: "button", class: "tile-info" }, el(doc, "span", "tile-info-dot", spriteIcon(doc, "info", 18)));
      bind(info, "tile.details", { name: service.name }, "aria-label");
      info.addEventListener("click", () => openService(service.id));
      node.append(info);
    }
    return node;
  }

  const serviceById = (id) => byId.get(id) || null;

  // ---------- Panel: a category's tiles, or one service's parts ----------
  const panel = sheet(doc, "panel", "panel-title");
  panel.dialog.addEventListener("close", () => { panelView = null; });
  panel.back.addEventListener("click", () => { if (panelView?.from) openCategory(panelView.from); });

  /**
   * Show a category's services in the panel.
   *
   * Parameters
   * ----------
   * id
   *     Category id.
   */
  function openCategory(id) {
    panelView = { type: "category", id };
    panel.back.hidden = true;
    panel.catIcon.replaceChildren(spriteIcon(doc, "cat_" + id, 18));
    panel.catIcon.hidden = false;
    bind(panel.title, "cat." + id);
    const state = results?.categories.get(id) || null;
    const metrics = categoryMetrics(results, id);
    const label = metrics.label;
    const head = el(doc, "div", "panel-sub", badge(doc, LABEL_LOOK[label], label === "waiting" || label === "checking" ? "card." + label : "label." + label));
    if (metrics.total > 0) head.append(bind(el(doc, "span", "cat-count"), "card.connected", { ok: metrics.ok, total: metrics.total }));
    if (state?.confidence === "low" && state.done) head.append(bind(el(doc, "span", "note"), "card.few"));
    const services = servicesOf(registry, id);
    const list = el(doc, "ul", "tiles", ...services.map(tile));
    const parts = [head, list];
    if (lastMode === "quick" && results?.ended && services.some((s) => !results.services.has(s.id))) parts.push(bind(el(doc, "p", "panel-note"), "panel.sample"));
    panel.body.replaceChildren(...parts);
    openDialog(panel.dialog);
  }

  /**
   * Show one service's parts in the panel.
   *
   * Parameters
   * ----------
   * id
   *     Service id.
   */
  function openService(id) {
    const service = serviceById(id);
    const entry = results?.services.get(id);
    if (!service || !entry) return;
    const from = panelView?.type === "category" && panel.dialog.open ? panelView.id : panelView?.from || null;
    panelView = { type: "service", id, from };
    panel.back.hidden = !from;
    panel.catIcon.hidden = true;
    panel.title.textContent = service.name;
    const { verdict, reason, excluded, confidence } = entry.verdict;
    const top = el(doc, "div", "panel-sub", servicePlate(doc, service), badge(doc, VERDICT_LOOK[verdict], "verdict." + verdict));
    if (confidence === "low") top.append(bind(el(doc, "span", "note"), "details.low"));
    const parts = [top];
    if (reason && hasKey("reason." + reason)) parts.push(bind(el(doc, "p", "reason"), "reason." + reason));
    if (excluded) parts.push(bind(el(doc, "p", "note"), "details.excluded"));
    const rows = sortPlanes(entry.planes).map((p) => {
      // A timeout or a stopped probe says nothing sure, so it reads as unknown.
      const tone = p.outcome === "ok" ? "ok" : p.outcome === "fail" ? "blocked" : "unknown";
      const icon = tone;
      const nameCol = el(doc, "div", "plane-info",
        bind(el(doc, "span", "plane-name"), "plane." + p.plane),
        p.host ? el(doc, "span", { class: "plane-host", text: p.host }) : null);
      const row = el(doc, "li", "plane",
        nameCol,
        badge(doc, { icon, tone }, "outcome." + p.outcome, { ms: Math.round(p.t_ms) }));
      if (p.hint && hasKey("hint." + p.hint)) row.append(bind(el(doc, "span", "plane-hint"), "hint." + p.hint));
      return row;
    });
    parts.push(bind(el(doc, "h3", "block-title"), "details.parts"), el(doc, "ul", "planes", ...rows));
    const open = el(doc, "a", { class: "btn", href: service.homepage, target: "_blank", rel: "noopener noreferrer" },
      bind(el(doc, "span"), "details.open", { name: service.name }), spriteIcon(doc, "external", 16));
    parts.push(el(doc, "div", "sheet-actions", open));
    panel.body.replaceChildren(...parts);
    openDialog(panel.dialog);
  }

  // "i" on a focused tile opens its details (plan 11.4).
  doc.addEventListener("keydown", (event) => {
    if (event.key !== "i" || event.altKey || event.ctrlKey || event.metaKey) return;
    const node = event.target.closest?.(".tile");
    if (!node || !event.target.classList.contains("tile-link") || !results?.services.has(node.dataset.service)) return;
    event.preventDefault();
    openService(node.dataset.service);
  });

  /**
   * Engine listener: fold the event into the results and redraw what it touched.
   *
   * Parameters
   * ----------
   * event
   *     Engine event.
   */
  function onEvent(event) {
    if (!results) return;
    const change = applyEvent(results, event);
    if (!change) return;
    if (change.kind === "baseline") {
      updatePing();
      updateTransport();
    }
    if (change.kind === "category") updateCard(change.id);
    if (change.kind === "service" && results.categories.has(change.category)) updateCard(change.category);
    if (change.kind === "service" && panelView && panel.dialog.open) {
      if (panelView.type === "category" && panelView.id === change.category) {
        const old = panel.body.querySelector(`.tile[data-service="${change.id}"]`);
        const service = serviceById(change.id);
        if (old && service) old.replaceWith(tile(service));
      }
    }
    if (change.kind === "category" && panelView?.type === "category" && panelView.id === change.id && panel.dialog.open) {
      const focused = doc.activeElement?.closest?.(".tile")?.dataset.service;
      openCategory(change.id);
      if (focused) panel.body.querySelector(`.tile[data-service="${focused}"] .tile-link`)?.focus();
    }
    if (change.kind === "end") {
      dismissSplash();
      saveCachedRun();
    }
    updateSummary();
  }

  /**
   * Start a run across the configured categories (all categories by default)
   * and refresh the public IP strip.
   *
   * Parameters
   * ----------
   * mode
   *     "full" (default) or "quick".
   * opts
   *     focus: true to move focus to the summary line and scroll to top.
   *
   * Returns
   * -------
   * The engine's run handle.
   */
  function start(mode = "full", { focus = false } = {}) {
    lastMode = mode;
    lastIpInfo = null;
    const planOptions = categories?.length ? { mode, categories } : { mode };
    const plan = engine.plan(planOptions);
    results = createResults(plan.categories, plan.services);
    grid.replaceChildren();
    for (const id of plan.categories) updateCard(id);
    updateSummary();
    const userCountry = refreshIp();
    updateTransport();
    if (focus) {
      summaryLine.setAttribute("tabindex", "-1");
      summaryLine.focus({ preventScroll: true });
      win.scrollTo?.({ top: 0 });
    }
    run = engine.start({ ...planOptions, userCountry }, onEvent);
    return run;
  }

  // Lists joined with the language's own "and" need a redraw on a language change.
  onLangChange(() => { if (results) updateSummary(); });

  const initialPlanOptions = categories?.length ? { mode: "full", categories } : { mode: "full" };
  const cached = !isReloadNavigation() ? readCachedRun() : null;
  const cachedPlan = cached ? engine.plan(initialPlanOptions) : null;
  const cachedIds = cached ? [...cached.results.categories.keys()] : [];
  const canRestore = Boolean(
    cached
    && cachedIds.length === cachedPlan.categories.length
    && cachedPlan.categories.every((id, i) => cachedIds[i] === id),
  );

  if (canRestore) {
    dismissSplash({ immediate: true });
    results = cached.results;
    grid.replaceChildren();
    for (const id of results.categories.keys()) updateCard(id);
    if (cached.ipInfo) {
      lastIpInfo = cached.ipInfo;
      ipBar.hidden = false;
      renderIpInfo(cached.ipInfo);
    } else if (fetchIpInfo) {
      refreshIp();
    }
    updatePing();
    updateTransport();
    updateSummary();
  } else {
    doc.documentElement?.removeAttribute("data-cached-run");
    initSplash();
    start("full", { focus: false });
  }
  return {
    start,
    results: () => results,
    openCategory,
    openService,
    panel: panel.dialog,
    refreshIp,
  };
}
