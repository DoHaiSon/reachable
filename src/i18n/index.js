/**
 * Translations, the File Drop way (plan section 11.6).
 *
 * English is built in, other languages load on demand. Text in the page is
 * bound to its key, so switching language updates it in place without a
 * reload, which would end a check that is running. The choice is kept in
 * ``localStorage`` under ``reachable.lang``.
 */
import en from "./en.js";

/**
 * Languages planned, in menu order: code, the language's own name, writing
 * direction. Only those with a file under src/i18n/ (a loader below) show in
 * the menu.
 */
export const LANGUAGES = [
  ["en", "English", "ltr"],
  ["vi", "Tiếng Việt", "ltr"],
  ["zh", "简体中文", "ltr"],
  ["hi", "हिन्दी", "ltr"],
  ["es", "Español", "ltr"],
  ["ar", "العربية", "rtl"],
  ["fr", "Français", "ltr"],
  ["bn", "বাংলা", "ltr"],
];

const loaders = {
  vi: () => import("./vi.js"),
};

export const LANG_KEY = "reachable.lang";

let lang = "en";
let dict = en;
const bound = new Map();
const listeners = new Set();

/**
 * Language shown now.
 *
 * Returns
 * -------
 * Its code, such as "en".
 */
export function currentLang() {
  return lang;
}

/**
 * Whether a language code is offered.
 *
 * Parameters
 * ----------
 * code
 *     Language code.
 *
 * Returns
 * -------
 * True for English and every language that has a loader.
 */
export function isSupported(code) {
  return code === "en" || Object.hasOwn(loaders, code);
}

/**
 * Writing direction of a language.
 *
 * Parameters
 * ----------
 * code
 *     Language code.
 *
 * Returns
 * -------
 * "rtl" for right-to-left languages such as Arabic, "ltr" otherwise.
 */
export function dirOf(code) {
  const entry = LANGUAGES.find(([item]) => item === code);
  return entry ? entry[2] : "ltr";
}

/**
 * Language to start with: the saved choice, else the first supported browser language.
 *
 * Parameters
 * ----------
 * list
 *     Browser languages in order of preference, such as navigator.languages.
 * storage
 *     Object with getItem, usually localStorage, or null.
 *
 * Returns
 * -------
 * A supported language code, "en" when nothing else fits.
 */
export function detectLang(
  list = globalThis.navigator?.languages || [globalThis.navigator?.language || "en"],
  storage = globalThis.localStorage,
) {
  try {
    const saved = storage?.getItem(LANG_KEY);
    if (saved && isSupported(saved)) return saved;
  } catch {
    // Storage can be blocked. Fall back to the browser languages.
  }
  for (const item of list) {
    const base = String(item || "").toLowerCase().split("-")[0];
    if (isSupported(base)) return base;
  }
  return "en";
}

/**
 * Switch language and update every bound text in place.
 *
 * Parameters
 * ----------
 * next
 *     Language code. An unsupported code means English.
 * options
 *     ``save`` true keeps the choice in localStorage.
 *
 * Returns
 * -------
 * Promise that settles once the page shows the new language.
 */
export async function setLang(next, { save = false } = {}) {
  if (!isSupported(next)) next = "en";
  dict = next === "en" ? en : (await loaders[next]()).default;
  lang = next;
  if (save) {
    try {
      globalThis.localStorage?.setItem(LANG_KEY, next);
    } catch {
      // Storage can be blocked. The language still applies for this visit.
    }
  }
  if (globalThis.document) {
    document.documentElement.lang = next;
    document.documentElement.dir = dirOf(next);
    for (const [el, bindings] of bound) {
      if (!el.isConnected) {
        bound.delete(el);
        continue;
      }
      for (const binding of bindings.values()) apply(el, binding);
    }
  }
  for (const listener of listeners) listener(next);
}

/**
 * Call a function after each language change.
 *
 * Parameters
 * ----------
 * fn
 *     Called with the new language code.
 *
 * Returns
 * -------
 * A function that removes the listener.
 */
export function onLangChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * Text for a key in the current language, with its placeholders filled.
 *
 * Parameters
 * ----------
 * key
 *     Translation key.
 * params
 *     Values for ``{name}`` placeholders. A function is called each time, so
 *     a value can itself be translated or formatted.
 *
 * Returns
 * -------
 * The text, the English text when the key is missing, or the key itself.
 */
export function t(key, params = {}) {
  const text = dict[key] ?? en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, name) => {
    const value = params[name];
    return value === undefined ? "" : String(typeof value === "function" ? value() : value);
  });
}

/**
 * Write a binding's text into its element.
 *
 * Parameters
 * ----------
 * el
 *     The element.
 * binding
 *     Key, params and attribute (null means the text content).
 */
function apply(el, { key, params, attr }) {
  const text = t(key, params);
  if (attr) el.setAttribute(attr, text);
  else el.textContent = text;
}

/**
 * Bind an element's text, or one of its attributes, to a key.
 *
 * Parameters
 * ----------
 * el
 *     The element.
 * key
 *     Translation key.
 * params
 *     Placeholder values, see ``t``.
 * attr
 *     Attribute to fill, or null for the text content.
 *
 * Returns
 * -------
 * The element.
 */
export function bind(el, key, params = {}, attr = null) {
  if (!bound.has(el)) bound.set(el, new Map());
  const binding = { key, params, attr };
  bound.get(el).set(attr || "", binding);
  apply(el, binding);
  return el;
}

/**
 * Bind every element under a root that the static HTML marked with
 * ``data-i18n`` (its text) or ``data-i18n-attr`` ("name=key name=key").
 *
 * Parameters
 * ----------
 * root
 *     Element or document to search.
 *
 * Returns
 * -------
 * The number of bindings made.
 */
export function bindAll(root) {
  let count = 0;
  for (const el of root.querySelectorAll("[data-i18n]")) {
    bind(el, el.dataset.i18n);
    count += 1;
  }
  for (const el of root.querySelectorAll("[data-i18n-attr]")) {
    for (const pair of el.dataset.i18nAttr.split(" ").filter(Boolean)) {
      const [attr, key] = pair.split("=");
      bind(el, key, {}, attr);
      count += 1;
    }
  }
  return count;
}
