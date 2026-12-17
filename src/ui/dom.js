/**
 * Tiny DOM helper, from File Drop. Text always goes in as textContent, never
 * as markup.
 */
import { bind } from "../i18n/index.js";

/**
 * Make an element.
 *
 * Parameters
 * ----------
 * tag
 *     Tag name.
 * attrs
 *     Attributes. ``class`` sets the class name, ``text`` the text content,
 *     ``t`` binds the text to a translation key (or ``[key, params]``),
 *     ``tattr`` binds attributes to keys (``{ "aria-label": key }``), and
 *     ``on<event>`` adds a listener. Null or false values are skipped.
 * children
 *     Nodes or strings, nested arrays allowed. Null and false are skipped.
 *
 * Returns
 * -------
 * The element.
 */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (name === "class") el.className = value;
    else if (name === "t") bind(el, ...(Array.isArray(value) ? value : [value]));
    else if (name === "tattr") {
      for (const [attr, key] of Object.entries(value)) {
        const [k, params] = Array.isArray(key) ? key : [key, {}];
        bind(el, k, params || {}, attr);
      }
    } else if (name.startsWith("on")) el.addEventListener(name.slice(2), value);
    else if (name === "text") el.textContent = value;
    else el.setAttribute(name, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}
