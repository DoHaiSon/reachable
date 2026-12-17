/**
 * The check page: start controls, the confirmation sheet, then results that
 * fill in as the engine reports them. The start controls are static HTML
 * (src/shell.js), so they show before this module runs. All text is bound to
 * i18n keys, so a language switch during a run updates it in place.
 *
 * The engine is passed in: the fake engine for now (src/ui/fake-engine.js),
 * the real one later. Both take start(options, listener) and plan(options).
 */
import { bind, currentLang, onLangChange, t } from "../i18n/index.js";
import {
  LABEL_LOOK, VERDICT_LOOK, applyEvent, band, cardLabel, createResults, joinNames, monogram, parseHosts,
  servicesOf, sortPlanes, summarize, summaryKey,
} from "./view.js";

const SVG = "http://www.w3.org/2000/svg";
const PHONE = "(max-width: 640px)";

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
  const move = (event) => {
    if (startY === null) return;
    delta = Math.max(0, event.clientY - startY);
    dialog.style.setProperty("--drag", delta + "px");
  };
  const up = () => {
    if (startY === null) return;
    startY = null;
    dialog.classList.remove("dragging");
    dialog.style.removeProperty("--drag");
    if (delta > 90) closeDialog(dialog);
    delta = 0;
  };
  for (const handle of handles) {
    handle.addEventListener("pointerdown", (event) => {
      if (!win.matchMedia?.(PHONE).matches || event.target.closest("button")) return;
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
  const title = el(doc, "h2", { class: "sheet-title", id: titleId });
  const head = el(doc, "div", "sheet-head", back, title, close);
  const body = el(doc, "div", "sheet-body");
  const dialog = el(doc, "dialog", { class: "sheet glass " + className, "aria-labelledby": titleId },
    el(doc, "div", { class: "sheet-grip", "aria-hidden": "true" }), head, body);
  close.addEventListener("click", () => closeDialog(dialog));
  // A click on the dimmed backdrop lands on the dialog itself.
  dialog.addEventListener("click", (event) => { if (event.target === dialog) closeDialog(dialog); });
  dragToClose(dialog, [dialog.querySelector(".sheet-grip"), head], doc.defaultView);
  doc.body.append(dialog);
  return { dialog, head, title, body, back, close };
}

/**
 * Wire up the check page.
 *
 * Parameters
 * ----------
 * doc
 *     The document, with the static ``#home`` controls.
 * section
 *     The results section (``data-section="services"``).
 * options
 *     engine: object with registry, plan(options) and start(options, listener).
 *     demo: true when the engine plays back made up results, shown as a line.
 *
 * Returns
 * -------
 * Controller for tests: confirm(mode), start(mode), results(), openCategory(id), openService(id).
 */
export function mountApp(doc, section, { engine, demo = false }) {
  const win = doc.defaultView;
  const registry = engine.registry;
  const byId = new Map(registry.services.map((s) => [s.id, s]));
  const home = doc.getElementById("home");
  const chips = [...home.querySelectorAll(".chip")];
  const runButtons = [...home.querySelectorAll("[data-run]")];
  const need = home.querySelector(".run-need");
  const count = home.querySelector("[data-count]");
  const hostInput = doc.getElementById("custom-host");
  const hostError = doc.getElementById("host-error");

  let results = null;
  let run = null;
  let lastMode = "quick";
  let panelView = null;

  // ---------- Start controls ----------
  const chosen = () => chips.filter((c) => c.getAttribute("aria-pressed") === "true").map((c) => c.dataset.cat);
  const refresh = () => {
    const n = chosen().length;
    bind(count, "cats.count", { n, total: chips.length });
    const someHost = parseHosts(hostInput.value).hosts.length > 0;
    for (const button of runButtons) button.disabled = n === 0 && !someHost;
    need.hidden = n > 0 || someHost;
  };
  const showHostError = (invalid) => {
    hostError.hidden = invalid.length === 0;
    hostInput.setAttribute("aria-invalid", invalid.length ? "true" : "false");
    if (invalid.length) bind(hostError, "host.invalid", { list: invalid.join(", ") });
  };
  for (const chip of chips) {
    chip.disabled = false;
    chip.addEventListener("click", () => {
      chip.setAttribute("aria-pressed", chip.getAttribute("aria-pressed") === "true" ? "false" : "true");
      refresh();
    });
  }
  for (const button of home.querySelectorAll("[data-cats]")) {
    button.disabled = false;
    button.addEventListener("click", () => {
      for (const chip of chips) chip.setAttribute("aria-pressed", String(button.dataset.cats === "all"));
      refresh();
    });
  }
  hostInput.addEventListener("input", () => {
    if (!hostError.hidden && parseHosts(hostInput.value).invalid.length === 0) showHostError([]);
    refresh();
  });
  hostInput.addEventListener("change", () => showHostError(parseHosts(hostInput.value).invalid));
  hostInput.addEventListener("keydown", (event) => { if (event.key === "Enter") runButtons[0].click(); });
  for (const button of runButtons) button.addEventListener("click", () => confirm(button.dataset.run));

  // ---------- Confirmation sheet ----------
  const confirmSheet = sheet(doc, "confirm", "confirm-title");
  bind(confirmSheet.title, "confirm.title");
  const confirmCount = el(doc, "p", "confirm-count");
  const startButton = el(doc, "button", { type: "button", class: "btn primary", "data-start": "" });
  const cancelButton = el(doc, "button", { type: "button", class: "btn" });
  bind(startButton, "confirm.start");
  bind(cancelButton, "confirm.cancel");
  confirmSheet.body.append(
    confirmCount,
    el(doc, "ul", "confirm-points", bind(el(doc, "li"), "confirm.ip"), bind(el(doc, "li"), "confirm.local")),
    el(doc, "div", "sheet-actions", cancelButton, startButton),
  );
  cancelButton.addEventListener("click", () => closeDialog(confirmSheet.dialog));
  startButton.addEventListener("click", () => {
    closeDialog(confirmSheet.dialog);
    start(lastMode);
  });

  /**
   * Show the confirmation sheet for a run.
   *
   * Parameters
   * ----------
   * mode
   *     "quick" or "full".
   *
   * Returns
   * -------
   * False when the host field holds something that is not a host, else true.
   */
  function confirm(mode) {
    const { hosts, invalid } = parseHosts(hostInput.value);
    showHostError(invalid);
    if (invalid.length) {
      hostInput.focus();
      return false;
    }
    lastMode = mode;
    const plan = engine.plan({ mode, categories: chosen(), hosts });
    bind(confirmCount, "confirm.count", { services: plan.services, categories: plan.categories.length });
    openDialog(confirmSheet.dialog);
    startButton.focus();
    return true;
  }

  // ---------- Results ----------
  const summaryLine = el(doc, "p", { class: "summary-line", "aria-live": "polite" });
  const progressText = el(doc, "p", { class: "progress-text", id: "progress-text" });
  const progressFill = el(doc, "span", "progress-fill");
  const progress = el(doc, "div", { class: "progress", role: "progressbar", "aria-valuemin": "0", "aria-labelledby": "progress-text" }, progressFill);
  const stopButton = el(doc, "button", { type: "button", class: "btn" }, spriteIcon(doc, "stop", 16), bind(el(doc, "span"), "run.stop"));
  const againButton = el(doc, "button", { type: "button", class: "btn primary", hidden: true }, spriteIcon(doc, "again", 16), bind(el(doc, "span"), "run.again"));
  const stoppedNote = bind(el(doc, "p", { class: "stopped-note", hidden: true }), "run.stopped");
  const demoNote = demo ? bind(el(doc, "p", { class: "demo-note", "data-demo": "" }), "run.demo") : null;
  const summaryCard = el(doc, "div", "card summary", demoNote, summaryLine, progress,
    el(doc, "div", "summary-foot", progressText, el(doc, "div", "summary-actions", stopButton, againButton)), stoppedNote);
  const customTiles = el(doc, "ul", "tiles");
  const customBox = el(doc, "section", { class: "custom", hidden: true }, bind(el(doc, "h3", "block-title"), "custom.title"), customTiles);
  const grid = el(doc, "ul", "cat-grid");
  const gridTitle = bind(el(doc, "h3", "block-title"), "results.grid");
  const resultsBox = el(doc, "div", { class: "results", hidden: true },
    bind(el(doc, "h2", "visually-hidden"), "results.title"), summaryCard, customBox, gridTitle, grid);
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
    resultsBox.hidden = true;
    home.hidden = false;
    results = null;
    updatePill();
    runButtons[0].focus();
  });

  const catName = (id) => t("cat." + id);
  const listParam = (key) => () => joinNames(summarize(results)[key].map(catName), currentLang(), (n) => t("summary.more", { n }));

  function updateSummary() {
    const summary = summarize(results);
    let key = summaryKey(summary);
    if (summary.phase === "running" && key === "summary.unclear") key = "summary.checking";
    const params = { blocked: listParam("blocked"), open: listParam("open"), mixed: listParam("mixed") };
    // Same sentence: leave the live region alone so screen readers do not repeat it.
    if (summaryLine.textContent !== t(key, params)) bind(summaryLine, key, params);
    bind(progressText, "progress.text", { checked: results.checked, total: results.total });
    bind(pillText, "progress.text", { checked: results.checked, total: results.total });
    progress.setAttribute("aria-valuemax", String(results.total));
    progress.setAttribute("aria-valuenow", String(results.checked));
    progressFill.style.setProperty("--done", results.total ? (results.checked / results.total) : 1);
    const ended = results.ended;
    stopButton.hidden = ended;
    againButton.hidden = !ended;
    stoppedNote.hidden = !results.stopped;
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
        bind(el(doc, "span", "cat-name"), "cat." + id),
        el(doc, "span", "badge-slot"),
        el(doc, "span", { class: "band", role: "img" }, el(doc, "span", "band-range"), el(doc, "span", "band-mark")),
        el(doc, "span", "cat-count"));
      card.addEventListener("click", () => openCategory(id, card));
      grid.append(el(doc, "li", "cat-cell", card));
    }
    const label = cardLabel(state);
    const look = LABEL_LOOK[label];
    card.dataset.tone = look.tone;
    card.dataset.label = label;
    const key = label === "waiting" || label === "checking" ? "card." + label : "label." + label;
    card.querySelector(".badge-slot").replaceChildren(badge(doc, look, key));
    const pos = band(state);
    const track = card.querySelector(".band");
    track.style.setProperty("--lo", pos.lo + "%");
    track.style.setProperty("--hi", pos.hi + "%");
    track.style.setProperty("--mark", (pos.mark ?? 0) + "%");
    track.dataset.mark = pos.mark === null ? "none" : "show";
    bind(track, "band.label", { lo: pos.lo, hi: pos.hi }, "aria-label");
    const countLine = card.querySelector(".cat-count");
    if (state && state.n > 0) bind(countLine, "card.count", { k: state.k, n: state.n });
    else countLine.textContent = "";
    const few = state?.confidence === "low" && (label === "mostly_blocked" || label === "mostly_open");
    let fewNote = card.querySelector(".cat-few");
    if (few && !fewNote) card.append(fewNote = bind(el(doc, "span", "cat-few note"), "card.few"));
    if (!few && fewNote) fewNote.remove();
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
    const mark = monogram(service.name, service.id);
    const plate = el(doc, "span", { class: "plate", "aria-hidden": "true", text: mark.letter });
    plate.style.setProperty("--hue", mark.hue);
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

  const customService = (id) => {
    const host = id.slice("custom:".length);
    return { id, name: host, homepage: "https://" + host + "/", geo_restricted: null };
  };
  const serviceById = (id) => byId.get(id) || (id.startsWith("custom:") ? customService(id) : null);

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
    bind(panel.title, "cat." + id);
    const state = results?.categories.get(id) || null;
    const label = cardLabel(state);
    const head = el(doc, "div", "panel-sub", badge(doc, LABEL_LOOK[label], label === "waiting" || label === "checking" ? "card." + label : "label." + label));
    if (state && state.n > 0) head.append(bind(el(doc, "span", "cat-count"), "card.count", { k: state.k, n: state.n }));
    if (state?.confidence === "low" && state.done) head.append(bind(el(doc, "span", "note"), "card.few"));
    const services = servicesOf(registry, id);
    const list = el(doc, "ul", "tiles", ...services.map(tile));
    const parts = [head, list];
    if (results?.ended && services.some((s) => !results.services.has(s.id))) parts.push(bind(el(doc, "p", "panel-note"), "panel.sample"));
    panel.body.replaceChildren(...parts);
    openDialog(panel.dialog);
  }

  /**
   * Show one service's parts in the panel.
   *
   * Parameters
   * ----------
   * id
   *     Service id, or "custom:<host>".
   */
  function openService(id) {
    const service = serviceById(id);
    const entry = results?.services.get(id);
    if (!service || !entry) return;
    const from = panelView?.type === "category" && panel.dialog.open ? panelView.id : panelView?.from || null;
    panelView = { type: "service", id, from };
    panel.back.hidden = !from;
    panel.title.textContent = service.name;
    const { verdict, reason, excluded, confidence } = entry.verdict;
    const top = el(doc, "div", "panel-sub", badge(doc, VERDICT_LOOK[verdict], "verdict." + verdict));
    if (confidence === "low") top.append(bind(el(doc, "span", "note"), "details.low"));
    const parts = [top];
    if (reason && hasKey("reason." + reason)) parts.push(bind(el(doc, "p", "reason"), "reason." + reason));
    if (excluded) parts.push(bind(el(doc, "p", "note"), "details.excluded"));
    const rows = sortPlanes(entry.planes).map((p) => {
      // A timeout or a stopped probe says nothing sure, so it reads as unknown.
      const tone = p.outcome === "ok" ? "ok" : p.outcome === "fail" ? "blocked" : "unknown";
      const icon = tone;
      const row = el(doc, "li", "plane",
        bind(el(doc, "span", "plane-name"), "plane." + p.plane),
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
    if (change.kind === "category") updateCard(change.id);
    if (change.kind === "service" && change.category === "custom") {
      customBox.hidden = false;
      const old = customTiles.querySelector(`[data-service="${change.id}"]`);
      const fresh = tile(serviceById(change.id));
      if (old) old.replaceWith(fresh);
      else customTiles.append(fresh);
    }
    if (change.kind === "service" && panelView && panel.dialog.open) {
      if (panelView.type === "category" && panelView.id === change.category) {
        const old = panel.body.querySelector(`.tile[data-service="${change.id}"]`);
        old?.replaceWith(tile(serviceById(change.id)));
      }
    }
    if (change.kind === "category" && panelView?.type === "category" && panelView.id === change.id && panel.dialog.open) {
      const focused = doc.activeElement?.closest?.(".tile")?.dataset.service;
      openCategory(change.id);
      if (focused) panel.body.querySelector(`.tile[data-service="${focused}"] .tile-link`)?.focus();
    }
    updateSummary();
  }

  /**
   * Start a run with the chosen categories and hosts.
   *
   * Parameters
   * ----------
   * mode
   *     "quick" or "full".
   *
   * Returns
   * -------
   * The engine's run handle.
   */
  function start(mode) {
    const options = { mode, categories: chosen(), hosts: parseHosts(hostInput.value).hosts };
    const plan = engine.plan(options);
    results = createResults(plan.categories, plan.services);
    grid.replaceChildren();
    customTiles.replaceChildren();
    customBox.hidden = true;
    for (const id of plan.categories) updateCard(id);
    updateSummary();
    home.hidden = true;
    resultsBox.hidden = false;
    summaryLine.setAttribute("tabindex", "-1");
    summaryLine.focus({ preventScroll: true });
    win.scrollTo?.({ top: 0 });
    run = engine.start(options, onEvent);
    return run;
  }

  // Lists joined with the language's own "and" need a redraw on a language change.
  onLangChange(() => { if (results) updateSummary(); });

  refresh();
  return {
    confirm,
    start,
    results: () => results,
    openCategory,
    openService,
    panel: panel.dialog,
    confirmDialog: confirmSheet.dialog,
  };
}
