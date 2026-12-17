/**
 * Glass prototype of the results screen (spike S13). Settings come from
 * the address, so a phone and the Playwright test open the same page:
 *
 * - ``tier``: 1 blur and saturate (default), 0 solid.
 * - ``theme``: light, dark, or the device's (default).
 * - ``glass``: number of glass surfaces on screen, 3 (default) or 6.
 * - ``tileblur=1``: a backdrop filter on every tile, the layout the plan
 *   rules out, kept only to compare.
 * - ``level``: glass slider, 0 (solid tint) to 100 (clearest), default 50.
 */
import { buildData } from "./data.js";

const STATE_LABELS = { ok: "Reachable", partial: "Partial", blocked: "Blocked", region: "Region refused", unknown: "Unknown" };

/**
 * Read the settings from a query string.
 *
 * Parameters
 * ----------
 * search
 *     The query string, as ``location.search``.
 *
 * Returns
 * -------
 * ``{ tier, theme, glass, tileBlur, level }``.
 */
export function readSettings(search) {
  const params = new URLSearchParams(search);
  const level = Number(params.get("level"));
  return {
    tier: params.get("tier") === "0" ? 0 : 1,
    theme: ["light", "dark"].includes(params.get("theme")) ? params.get("theme") : "",
    glass: params.get("glass") === "6" ? 6 : 3,
    tileBlur: params.get("tileblur") === "1",
    level: Number.isFinite(level) && params.has("level") ? Math.min(100, Math.max(0, level)) : 50,
  };
}

/**
 * Glass values for a slider position: the tint gets clearer and the blur
 * and rim stronger as the slider moves right.
 *
 * Parameters
 * ----------
 * level
 *     Slider position, 0 to 100.
 *
 * Returns
 * -------
 * ``{ alpha, blur, rim }``: tint opacity, blur radius in px, rim opacity.
 */
export function glassValues(level) {
  const share = level / 100;
  return {
    alpha: Number((0.9 - 0.4 * share).toFixed(3)),
    blur: Math.round(12 + 16 * share),
    rim: Number((0.25 + 0.5 * share).toFixed(3)),
  };
}

/**
 * Put the slider values on the page as CSS variables.
 *
 * Parameters
 * ----------
 * root
 *     The ``<html>`` element.
 * level
 *     Slider position, 0 to 100.
 */
function applyLevel(root, level) {
  const values = glassValues(level);
  root.style.setProperty("--glass-alpha", String(values.alpha));
  root.style.setProperty("--glass-blur", `${values.blur}px`);
  root.style.setProperty("--glass-rim-alpha", String(values.rim));
}

/**
 * Build one service tile.
 *
 * Parameters
 * ----------
 * service
 *     ``{ id, name, hue, state }``.
 *
 * Returns
 * -------
 * The tile element.
 */
function tile(service) {
  const link = document.createElement("a");
  link.className = `tile s-${service.state}`;
  link.href = "#";
  const plate = document.createElement("span");
  plate.className = "plate";
  plate.style.setProperty("--h", String(service.hue));
  plate.textContent = service.name.slice(-2);
  const badge = document.createElement("span");
  badge.className = "badge";
  badge.title = STATE_LABELS[service.state];
  plate.append(badge);
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = service.name;
  link.append(plate, name);
  return link;
}

/**
 * Build the category cards.
 *
 * Parameters
 * ----------
 * box
 *     Element that receives the cards.
 * data
 *     Result of ``buildData``.
 */
function render(box, data) {
  const fragment = document.createDocumentFragment();
  for (const category of data) {
    const card = document.createElement("section");
    card.className = "card cat";
    const head = document.createElement("h2");
    const blocked = category.services.filter((item) => item.state === "blocked").length;
    head.textContent = category.name;
    const count = document.createElement("span");
    count.className = "muted";
    count.textContent = blocked ? `${blocked} blocked` : "All reachable";
    head.append(count);
    const grid = document.createElement("div");
    grid.className = "grid";
    grid.append(...category.services.map(tile));
    card.append(head, grid);
    fragment.append(card);
  }
  box.append(fragment);
}

/**
 * Start the page.
 */
function start() {
  const root = document.documentElement;
  const settings = readSettings(location.search);
  root.dataset.glassTier = String(settings.tier);
  if (settings.theme) root.dataset.theme = settings.theme;
  if (settings.tileBlur) root.dataset.tileBlur = "1";
  applyLevel(root, settings.level);
  render(document.getElementById("cats"), buildData());

  const extra = document.getElementById("extra");
  for (let index = 0; index < settings.glass - 3; index += 1) {
    const chip = document.createElement("div");
    chip.className = `float-chip chip-${index + 1} glass`;
    chip.textContent = ["Filter", "Share", "Report"][index];
    extra.append(chip);
  }

  const slider = document.getElementById("level");
  slider.value = String(settings.level);
  slider.addEventListener("input", () => applyLevel(root, Number(slider.value)));
  document.getElementById("tier").addEventListener("click", () => {
    root.dataset.glassTier = root.dataset.glassTier === "1" ? "0" : "1";
  });
  document.getElementById("theme").addEventListener("click", () => {
    const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    root.dataset.theme = dark ? "light" : "dark";
  });
  root.dataset.ready = "1";
}

if (typeof document !== "undefined") start();
