/**
 * Placeholder data for the glass prototype: the 18 categories of the plan
 * (section 17) with their service counts, 181 services in all. Names are
 * placeholders and icons are plain colored plates, so the page makes no
 * request to any third party.
 */

/** Categories and how many services each holds, in the plan's order. */
export const CATEGORIES = [
  ["Social", 13], ["Messaging", 8], ["AI tools", 13], ["Video and live", 11],
  ["Shopping", 10], ["Games", 15], ["Payments", 8], ["Crypto", 8],
  ["News", 8], ["Search", 4], ["Mail and office", 9], ["Cloud storage", 10],
  ["Dev and infra", 15], ["Academic", 16], ["Music", 6], ["Meetings", 9],
  ["Remote and VPN", 14], ["Local services", 4],
];

/** Result states of plan section 11.1 item 8. */
export const STATES = ["ok", "partial", "blocked", "region", "unknown"];

/**
 * Small stable hash of a text.
 *
 * Parameters
 * ----------
 * text
 *     Any string.
 *
 * Returns
 * -------
 * A non negative integer below 2 ** 32.
 */
export function hash(text) {
  let value = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 16777619) >>> 0;
  }
  return value;
}

/**
 * Build the placeholder services.
 *
 * Returns
 * -------
 * A list with one entry per category: ``{ name, services }``, where each
 * service is ``{ id, name, hue, state }``.
 */
export function buildData() {
  let number = 0;
  return CATEGORIES.map(([name, count], categoryIndex) => ({
    name,
    services: Array.from({ length: count }, (unused, index) => {
      number += 1;
      const id = `svc-${categoryIndex + 1}-${index + 1}`;
      const seed = hash(id);
      return {
        id,
        name: `Service ${number}`,
        hue: seed % 360,
        state: STATES[(seed >>> 9) % 7 < 4 ? 0 : (seed >>> 9) % STATES.length],
      };
    }),
  }));
}
