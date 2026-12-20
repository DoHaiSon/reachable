/**
 * Service registry: load ``registry/registry.json`` and read it (plan section 4.1).
 *
 * The file is built by ``tools/build_registry.py``. Loading checks its shape,
 * so a broken file fails here with a clear message instead of somewhere in the UI.
 */

export const REGISTRY_URL = "registry/registry.json";

const PLANES = new Set(["web", "auth", "api", "data", "realtime"]);
const PROTOCOLS = new Set(["https", "ws", "stun"]);
const ROLES = new Set(["primary", "cdn", "api"]);

/**
 * Whether a value is a non-empty string.
 *
 * Parameters
 * ----------
 * value
 *     Any value.
 *
 * Returns
 * -------
 * True for a string with at least one non-space character.
 */
const isText = (value) => typeof value === "string" && value.trim() !== "";

/**
 * Check that data has the registry shape.
 *
 * Parameters
 * ----------
 * data
 *     Parsed JSON.
 *
 * Returns
 * -------
 * The list of problems found, empty when the shape is right.
 */
export function registryProblems(data) {
  const problems = [];
  if (!data || typeof data !== "object" || Array.isArray(data)) return ["registry is not an object"];
  for (const key of ["categories", "services", "hosts", "capabilities"]) {
    if (!Array.isArray(data[key])) problems.push(`${key} is not a list`);
  }
  if (problems.length) return problems;

  const categories = new Set();
  for (const cat of data.categories) {
    if (!cat || !isText(cat.id) || !Number.isInteger(cat.order)) problems.push(`bad category ${JSON.stringify(cat)}`);
    else categories.add(cat.id);
  }
  const services = new Set();
  for (const s of data.services) {
    const id = s && s.id;
    if (!s || !isText(id)) { problems.push(`service without id`); continue; }
    if (services.has(id)) problems.push(`service ${id}: duplicate id`);
    services.add(id);
    if (!isText(s.name)) problems.push(`service ${id}: no name`);
    if (!categories.has(s.category)) problems.push(`service ${id}: unknown category ${s.category}`);
    if (!isText(s.owner)) problems.push(`service ${id}: no owner`);
    if (!Number.isInteger(s.popularity_rank) || s.popularity_rank < 1) problems.push(`service ${id}: bad popularity_rank`);
    if (!isText(s.homepage) || !s.homepage.startsWith("https://")) problems.push(`service ${id}: homepage is not https`);
    if (s.geo_restricted !== null && !/^[A-Z]{2}$/.test(String(s.geo_restricted))) problems.push(`service ${id}: bad geo_restricted`);
    if (!s.icon || !isText(s.icon.source)) problems.push(`service ${id}: no icon source`);
  }
  const hostService = new Map();
  const hostCombos = new Map();
  for (const h of data.hosts) {
    const name = h && h.host;
    if (!h || !isText(name)) { problems.push(`host without name`); continue; }
    if (h.port !== undefined && h.port !== null) {
      if (!Number.isInteger(h.port) || h.port < 1 || h.port > 65535) problems.push(`host ${name}: bad port ${h.port}`);
    }
    if (h.subprotocol !== undefined && h.subprotocol !== null && !isText(h.subprotocol)) {
      problems.push(`host ${name}: bad subprotocol`);
    }
    if (h.protocol !== undefined && h.protocol !== null && !PROTOCOLS.has(h.protocol)) {
      problems.push(`host ${name}: bad protocol ${h.protocol}`);
    }
    const effProtocol = h.protocol || (h.plane === "realtime" ? "ws" : "https");
    const combo = `${h.plane}|${effProtocol}|${h.port ?? ""}`;
    if (hostService.has(name)) {
      if (hostService.get(name) !== h.service || hostCombos.get(name).has(combo)) {
        problems.push(`host ${name}: listed twice`);
      } else {
        hostCombos.get(name).add(combo);
      }
    } else {
      hostService.set(name, h.service);
      hostCombos.set(name, new Set([combo]));
    }
    if (!services.has(h.service)) problems.push(`host ${name}: unknown service ${h.service}`);
    if (!PLANES.has(h.plane)) problems.push(`host ${name}: bad plane ${h.plane}`);
    if (!ROLES.has(h.role)) problems.push(`host ${name}: bad role ${h.role}`);
    if (typeof h.sample_ok !== "boolean") problems.push(`host ${name}: sample_ok is not true or false`);
  }
  for (const c of data.capabilities) {
    const id = c && c.id;
    if (!c || !isText(id)) { problems.push(`capability without id`); continue; }
    if (!services.has(c.service)) problems.push(`capability ${id}: unknown service ${c.service}`);
    if (!Array.isArray(c.steps) || c.steps.length === 0) { problems.push(`capability ${id}: no steps`); continue; }
    for (const step of c.steps) {
      if (!step || !isText(step.id) || !isText(step.type)) { problems.push(`capability ${id}: bad step`); continue; }
      if (step.type !== "manual_unknown" && (!Array.isArray(step.hosts) || step.hosts.length === 0)) {
        problems.push(`capability ${id}: step ${step.id} has no hosts`);
        continue;
      }
      for (const host of step.hosts || []) {
        if (hostService.get(host) !== c.service) problems.push(`capability ${id}: host ${host} is not a host of ${c.service}`);
      }
    }
    if (!isText(c.formula)) problems.push(`capability ${id}: no formula`);
  }
  return problems;
}

/**
 * Fetch the registry and check its shape.
 *
 * Parameters
 * ----------
 * fetchImpl
 *     A function with the ``fetch`` signature, the browser's by default.
 * url
 *     Where the registry is, relative to the page by default.
 *
 * Returns
 * -------
 * A promise of the registry object.
 *
 * Throws
 * ------
 * Error when the download fails or the shape is wrong. The message lists the problems.
 */
export async function loadRegistry(fetchImpl = globalThis.fetch, url = REGISTRY_URL) {
  const response = await fetchImpl(url, { cache: "no-cache" });
  if (!response || !response.ok) throw new Error(`registry: download failed (${response ? response.status : "no response"})`);
  const data = await response.json();
  const problems = registryProblems(data);
  if (problems.length) throw new Error(`registry: ${problems.length} problem(s): ${problems.slice(0, 5).join("; ")}`);
  return data;
}

/**
 * Services grouped by category, in category order then popularity order.
 *
 * Parameters
 * ----------
 * registry
 *     A loaded registry.
 *
 * Returns
 * -------
 * A Map from category id to its services, most popular first. Every category
 * is present, also when it has no service.
 */
export function servicesByCategory(registry) {
  const groups = new Map();
  for (const cat of [...registry.categories].sort((a, b) => a.order - b.order)) groups.set(cat.id, []);
  for (const s of registry.services) {
    if (groups.has(s.category)) groups.get(s.category).push(s);
  }
  for (const list of groups.values()) list.sort((a, b) => a.popularity_rank - b.popularity_rank);
  return groups;
}

/**
 * Services that share one owner's infrastructure.
 *
 * Parameters
 * ----------
 * registry
 *     A loaded registry.
 *
 * Returns
 * -------
 * A Map from owner to its services, only for owners with two or more
 * services, in registry order.
 */
export function clustersOf(registry) {
  const owners = new Map();
  for (const s of registry.services) {
    if (!owners.has(s.owner)) owners.set(s.owner, []);
    owners.get(s.owner).push(s);
  }
  for (const [owner, list] of owners) if (list.length < 2) owners.delete(owner);
  return owners;
}
