/**
 * The few icons the site uses (Lucide, ISC licence), drawn as inline SVG, and
 * the Reachable mark, which is the same drawing as public/favicon.svg.
 */
import {
  createElement, ArrowUp, BookOpen, ChevronDown, Copyright, Github, Globe, Info, Monitor, Moon, Radar, Scale, Sun,
} from "lucide";

const ICONS = {
  up: ArrowUp, how: BookOpen, chevron: ChevronDown, copyright: Copyright, github: Github, globe: Globe,
  about: Info, system: Monitor, dark: Moon, check: Radar, scale: Scale, light: Sun,
};

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * One icon as an SVG element.
 *
 * Parameters
 * ----------
 * name
 *     Key in the icon table above.
 * size
 *     Width and height in CSS pixels.
 *
 * Returns
 * -------
 * The SVG element, hidden from screen readers.
 */
export function icon(name, size = 20) {
  return createElement(ICONS[name], { width: size, height: size, "aria-hidden": "true", focusable: "false", class: "icon" });
}

/**
 * The Reachable mark: a signal over a tick, on a rounded blue plate.
 *
 * Parameters
 * ----------
 * size
 *     Width and height in CSS pixels.
 *
 * Returns
 * -------
 * The SVG element, hidden from screen readers.
 */
export function logo(size = 28) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 32 32");
  svg.setAttribute("width", size);
  svg.setAttribute("height", size);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("class", "logo");
  const parts = [
    ["rect", { width: 32, height: 32, rx: 8, class: "logo-plate" }],
    ["path", { d: "M8 13.5a11 11 0 0 1 16 0", class: "logo-ink" }],
    ["path", { d: "M11.5 17a6 6 0 0 1 9 0", class: "logo-ink" }],
    ["path", { d: "M11.5 22.5l3 3 6-6.5", class: "logo-ink" }],
  ];
  for (const [tag, attrs] of parts) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    svg.append(node);
  }
  return svg;
}
