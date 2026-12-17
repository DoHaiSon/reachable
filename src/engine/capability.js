/**
 * Capabilities as three-valued formulas (plan section 9.1).
 *
 * Each step is yes, no or unknown (Kleene logic). A step that cannot be
 * measured at all (``manual_unknown``: DRM, account, anti-cheat) counts as yes
 * inside the formula but turns a yes result into ``likely_ok``, never into a
 * certain ok. A provider that refuses the user's region is reported apart from
 * a network block. Steps marked ``context: true`` and steps left out of the
 * formula are shown but never decide (VNeID login: the auth step decides, the
 * web page is context only, DECISIONS 6).
 */

export const YES = "yes";
export const NO = "no";
export const UNKNOWN = "unknown";
/** Step value for a provider that rejects the user's region (plan 9.3). */
export const PROVIDER_REJECTS = "provider_rejects";
/** Step value for a step that can never be measured from a browser. */
export const MANUAL = "manual_unknown";

/** Step types measured from probe results. */
const PROBE_TYPES = new Set(["https", "ws"]);

/**
 * Kleene AND of two values.
 *
 * Parameters
 * ----------
 * a
 *     ``YES``, ``NO`` or ``UNKNOWN``.
 * b
 *     ``YES``, ``NO`` or ``UNKNOWN``.
 *
 * Returns
 * -------
 * ``NO`` if either is no, ``YES`` if both are yes, else ``UNKNOWN``.
 */
export function and3(a, b) {
  if (a === NO || b === NO) return NO;
  if (a === YES && b === YES) return YES;
  return UNKNOWN;
}

/**
 * Kleene OR of two values.
 *
 * Parameters
 * ----------
 * a
 *     ``YES``, ``NO`` or ``UNKNOWN``.
 * b
 *     ``YES``, ``NO`` or ``UNKNOWN``.
 *
 * Returns
 * -------
 * ``YES`` if either is yes, ``NO`` if both are no, else ``UNKNOWN``.
 */
export function or3(a, b) {
  if (a === YES || b === YES) return YES;
  if (a === NO && b === NO) return NO;
  return UNKNOWN;
}

/**
 * Kleene AND over a list.
 *
 * Parameters
 * ----------
 * values
 *     List of ``YES``, ``NO`` or ``UNKNOWN``.
 *
 * Returns
 * -------
 * The AND of every value, ``YES`` for an empty list.
 */
export function all3(values) {
  return values.reduce(and3, YES);
}

/**
 * Value of a probe step from the results of its hosts.
 *
 * Parameters
 * ----------
 * step
 *     Step with ``hosts`` and optional ``need`` (``"all"``, the default, or
 *     ``"any"`` when the hosts are alternatives).
 * results
 *     List of ProbeResult objects, any hosts.
 *
 * Returns
 * -------
 * ``YES``, ``NO`` or ``UNKNOWN``. With ``need: "all"`` a mix of reachable and
 * failing hosts is ``UNKNOWN``. A host with no result is ``UNKNOWN``.
 */
export function probeStepValue(step, results) {
  const hosts = step.hosts || [];
  if (hosts.length === 0) return UNKNOWN;
  const values = hosts.map((host) => {
    const own = (results || []).filter((result) => result.host === host);
    if (own.length === 0) return UNKNOWN;
    return own.some((result) => result.outcome === "ok") ? YES : NO;
  });
  if (step.need === "any") return values.reduce(or3, NO);
  if (values.every((value) => value === YES)) return YES;
  if (values.every((value) => value === NO)) return NO;
  return UNKNOWN;
}

/**
 * Split a formula into tokens.
 *
 * Parameters
 * ----------
 * formula
 *     Text such as ``"web AND (api OR cdn)"``.
 *
 * Returns
 * -------
 * List of tokens: ``"("``, ``")"``, ``"AND"``, ``"OR"`` and step ids.
 */
function tokenize(formula) {
  return formula.replace(/[()]/g, " $& ").split(/\s+/).filter(Boolean);
}

/**
 * Evaluate a formula of step ids with AND, OR and parentheses.
 *
 * AND binds tighter than OR. Ids are matched as written.
 *
 * Parameters
 * ----------
 * formula
 *     Formula text.
 * valueOf
 *     Function from a step id to ``YES``, ``NO`` or ``UNKNOWN``.
 *
 * Returns
 * -------
 * Object with ``value`` and ``ids``, the step ids the formula names.
 *
 * Raises
 * ------
 * Error
 *     When the formula is malformed.
 */
export function evaluateFormula(formula, valueOf) {
  const tokens = tokenize(formula);
  const ids = [];
  let index = 0;

  const term = () => {
    const token = tokens[index++];
    if (token === "(") {
      const value = orExpr();
      if (tokens[index++] !== ")") throw new Error("Missing ) in formula: " + formula);
      return value;
    }
    if (token === undefined || token === ")" || token === "AND" || token === "OR") {
      throw new Error("Bad formula: " + formula);
    }
    ids.push(token);
    return valueOf(token);
  };
  const andExpr = () => {
    let value = term();
    while (tokens[index] === "AND") {
      index++;
      value = and3(value, term());
    }
    return value;
  };
  const orExpr = () => {
    let value = andExpr();
    while (tokens[index] === "OR") {
      index++;
      value = or3(value, andExpr());
    }
    return value;
  };

  const value = orExpr();
  if (index !== tokens.length) throw new Error("Bad formula: " + formula);
  return { value, ids };
}

/**
 * Raw value of every step.
 *
 * Parameters
 * ----------
 * capability
 *     Capability with ``steps``.
 * results
 *     List of ProbeResult objects for the probe steps.
 * given
 *     Object mapping a step id to a value for steps that are not probes
 *     (discover, throughput, region policy). Missing ones are ``UNKNOWN``.
 *
 * Returns
 * -------
 * Object mapping each step id to ``YES``, ``NO``, ``UNKNOWN``,
 * ``PROVIDER_REJECTS`` or ``MANUAL``.
 */
export function stepValues(capability, results, given = {}) {
  const values = {};
  for (const step of capability.steps || []) {
    if (step.type === MANUAL) values[step.id] = MANUAL;
    else if (step.id in given) values[step.id] = given[step.id];
    else if (PROBE_TYPES.has(step.type)) values[step.id] = probeStepValue(step, results);
    else values[step.id] = UNKNOWN;
  }
  return values;
}

/**
 * Verdict for one capability (plan 9.1, 9.3, DECISIONS 6).
 *
 * Parameters
 * ----------
 * capability
 *     Capability with ``id``, ``steps`` and optional ``formula``. Without a
 *     formula every step not marked ``context`` is joined with AND.
 * input
 *     Object with ``results`` (ProbeResult list), ``stepValues`` (values for
 *     non-probe steps) and ``geoRestricted`` (country code or null).
 *
 * Returns
 * -------
 * Verdict object ``{verdict, reason, excluded, confidence, steps}`` where
 * ``steps`` maps each step id to its value, context steps included.
 */
export function capabilityVerdict(capability, input = {}) {
  const { results = [], stepValues: given = {}, geoRestricted = null } = input;
  const steps = stepValues(capability, results, given);
  const deciding = (capability.steps || []).filter((step) => !step.context).map((step) => step.id);
  const formula = capability.formula || deciding.join(" AND ");
  const make = (verdict, reason, confidence) => ({ verdict, reason, excluded: false, confidence, steps });

  if (!formula) return make("unknown", "not_tested", "low");

  // Kleene value with region rejection counted as no, or as yes to see the network alone.
  const toKleene = (rejectsAs) => (id) => {
    const value = steps[id];
    if (value === MANUAL) return YES;
    if (value === PROVIDER_REJECTS) return rejectsAs;
    if (value === YES || value === NO) return value;
    return UNKNOWN;
  };
  const { value, ids } = evaluateFormula(formula, toKleene(NO));
  const manual = ids.some((id) => steps[id] === MANUAL);

  if (value === YES) return manual ? make("likely_ok", "unmeasured_steps", "low") : make("ok", "all_steps_ok", "high");
  if (value === UNKNOWN) return make("unknown", "steps_unknown", "low");

  const network = evaluateFormula(formula, toKleene(YES)).value;
  if (network !== NO) return make("provider_rejects", "provider_rejects", "high");
  if (geoRestricted) {
    // Only a failing login host itself gives high confidence.
    const authFailed = (capability.steps || []).some(
      (step) => (step.id === "auth" || step.plane === "auth") && ids.includes(step.id) && steps[step.id] === NO,
    );
    return make("blocked", "geo_ip_blocked", authFailed ? "high" : "low");
  }
  return make("blocked", "step_blocked", "high");
}

/** Reasons a capability verdict can carry, for ``reason.<id>`` in the UI. */
export const CAPABILITY_REASONS = [
  "not_tested",
  "all_steps_ok",
  "unmeasured_steps",
  "steps_unknown",
  "provider_rejects",
  "geo_ip_blocked",
  "step_blocked",
];
