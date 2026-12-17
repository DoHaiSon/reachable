/**
 * The check page fills in after the first paint. The shell is static HTML, so
 * nothing here may hold up the first view: each section shows its loading
 * state from the start and is filled once its data arrives.
 */
import { bind } from "./i18n/index.js";

/**
 * Wait until the browser has painted the page once.
 *
 * Parameters
 * ----------
 * win
 *     The window.
 *
 * Returns
 * -------
 * Promise that settles after two animation frames, or after a short timer
 * where frames are not available.
 */
export function afterFirstPaint(win) {
  return new Promise((resolve) => {
    if (typeof win.requestAnimationFrame === "function") win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve()));
    else win.setTimeout(resolve, 0);
  });
}

/**
 * Fill one section: loading state while its loader runs, then the result or an error line.
 *
 * Parameters
 * ----------
 * section
 *     The section element (``data-section``).
 * loader
 *     Async function that gets the section and draws into it.
 *
 * Returns
 * -------
 * Promise of "ready" or "error", also written to ``data-state``.
 */
export async function fillSection(section, loader) {
  section.setAttribute("aria-busy", "true");
  section.dataset.state = "loading";
  let state = "ready";
  try {
    await loader(section);
  } catch (error) {
    state = "error";
    const line = section.ownerDocument.createElement("p");
    line.className = "load-error";
    line.setAttribute("role", "status");
    bind(line, "load.error");
    section.replaceChildren(line);
  }
  section.dataset.state = state;
  section.setAttribute("aria-busy", "false");
  return state;
}

/**
 * Loader of the results section: wires the start controls and the results
 * to the fake engine (src/ui/fake-engine.js) until the real engine is ready.
 * ``?fake-speed=0.1`` in the address makes the fake run faster (tests).
 *
 * Parameters
 * ----------
 * section
 *     The section element to draw into.
 *
 * Returns
 * -------
 * The app controller.
 */
async function loadServices(section) {
  const [{ mountApp }, { createFakeEngine }] = await Promise.all([import("./ui/app.js"), import("./ui/fake-engine.js")]);
  const speed = Number(new URLSearchParams(globalThis.location?.search || "").get("fake-speed"));
  const engine = createFakeEngine({ speed: Number.isFinite(speed) && speed > 0 ? speed : 1 });
  return mountApp(section.ownerDocument, section, { engine });
}

/** Loader of each section, by its ``data-section`` name. */
export const LOADERS = { services: loadServices };

/**
 * Fill every section of the page after the first paint.
 *
 * Parameters
 * ----------
 * win
 *     The window.
 * doc
 *     The document.
 * loaders
 *     Loader of each section by name.
 *
 * Returns
 * -------
 * Promise of the sections' final states, in page order.
 */
export async function fillPage(win, doc, loaders = LOADERS) {
  await afterFirstPaint(win);
  const sections = [...doc.querySelectorAll("[data-section]")].filter((el) => loaders[el.dataset.section]);
  return Promise.all(sections.map((el) => fillSection(el, loaders[el.dataset.section])));
}

if (typeof window !== "undefined" && typeof document !== "undefined" && document.querySelector("[data-section]")) fillPage(window, document);
