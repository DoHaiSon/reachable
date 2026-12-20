/**
 * Adaptive sampling scheduler (plan section 7).
 *
 * Each category has an unknown blocked rate with a Beta(1, 1) prior. The unit
 * of sampling is an owner cluster: services of one owner in one category share
 * a fate, so they count once. A cluster is blocked only if every tested service
 * in it is blocked. Categories take turns (round robin, fewest probes in flight
 * first) so each one advances.
 * Quick mode samples clusters until the 90% interval is narrow enough or the
 * time budget runs out. Full mode tests every service of the chosen categories. The probe itself is injected, so this file has no network
 * or DOM code.
 */

import { betaInterval } from "./stats.js";

/** Default tuning, from plan sections 7.3 and 7.4. */
export const DEFAULTS = {
  level: 0.9,
  stopWidth: 0.35,
  minClusters: 4,
  blockedAbove: 0.7,
  openBelow: 0.3,
  window: 8,
  jump: 0.5,
  smallMin: 2,
};

/** Verdicts that make a service count as blocked. */
export const BLOCKED_VERDICTS = new Set(["blocked"]);

/** Verdicts that say nothing about the network, so they do not count. */
export const UNCOUNTED_VERDICTS = new Set(["unknown"]);

/**
 * Whether a result looks like a congestion failure.
 *
 * A blocked result in a category that so far looks mostly blocked is expected
 * and says nothing about congestion. An inconclusive result, or a block where
 * most clusters passed, does.
 *
 * Parameters
 * ----------
 * result
 *     Result of probeService.
 * before
 *     Object with n and k of the category before this result.
 *
 * Returns
 * -------
 * True when the result counts as a failure for the concurrency controller.
 */
export function congestionFailure(result, before) {
  if (result.verdict === "unknown") return true;
  if (!BLOCKED_VERDICTS.has(result.verdict)) return false;
  return (1 + before.k) / (2 + before.n) < 0.5;
}

/**
 * Category label from its interval (plan section 7.4).
 *
 * Parameters
 * ----------
 * lo
 *     Lower end of the interval.
 * hi
 *     Upper end of the interval.
 * n
 *     Number of clusters that counted.
 * enough
 *     True when sampling stopped by the rule or ran out of clusters.
 * tuning
 *     Object with blockedAbove and openBelow.
 *
 * Returns
 * -------
 * "mostly_blocked", "mostly_open", "mixed" or "insufficient".
 */
export function categoryLabel(lo, hi, n, enough, tuning = DEFAULTS) {
  if (n > 0 && lo > tuning.blockedAbove) return "mostly_blocked";
  if (n > 0 && hi < tuning.openBelow) return "mostly_open";
  if (enough && n > 0) return "mixed";
  return "insufficient";
}

/**
 * Label of a small category whose clusters ran out with unanimous results.
 *
 * With fewer clusters than the decisive labels need, all blocked or all open
 * would read "mixed". It gets the majority label instead, marked low
 * confidence by the caller.
 *
 * Parameters
 * ----------
 * n
 *     Number of clusters that counted.
 * k
 *     Number of those clusters that are blocked.
 * tuning
 *     Object with smallMin, the fewest counted clusters for this label.
 *
 * Returns
 * -------
 * "mostly_blocked" or "mostly_open" when the results agree, else null.
 */
export function smallUnanimousLabel(n, k, tuning = DEFAULTS) {
  if (n < tuning.smallMin) return null;
  if (k === n) return "mostly_blocked";
  if (k === 0) return "mostly_open";
  return null;
}

/**
 * Whether the stop rule holds for one category.
 *
 * Parameters
 * ----------
 * lo
 *     Lower end of the interval.
 * hi
 *     Upper end of the interval.
 * n
 *     Number of clusters that counted.
 * tuning
 *     Object with stopWidth and minClusters.
 *
 * Returns
 * -------
 * True when the interval is at most stopWidth wide and at least minClusters counted.
 */
export function stopRuleMet(lo, hi, n, tuning = DEFAULTS) {
  return n >= tuning.minClusters && hi - lo <= tuning.stopWidth + 1e-12;
}

/**
 * Whether sampling of a category may stop (plan 7.3, with the master's rule
 * for unanimous results).
 *
 * While every counted cluster agrees, sampling goes on past the width rule
 * until the label is decisive, so all blocked or all open never ends "mixed".
 *
 * Parameters
 * ----------
 * n
 *     Number of clusters that counted.
 * k
 *     Number of those clusters that are blocked.
 * tuning
 *     Object with level, stopWidth, minClusters, blockedAbove and openBelow.
 *
 * Returns
 * -------
 * True when the category needs no more clusters.
 */
export function shouldStop(n, k, tuning = DEFAULTS) {
  const { lo, hi } = betaInterval(1 + k, 1 + n - k, tuning.level);
  if (!stopRuleMet(lo, hi, n, tuning)) return false;
  const unanimous = n > 0 && (k === 0 || k === n);
  if (!unanimous) return true;
  return lo > tuning.blockedAbove || hi < tuning.openBelow;
}

/**
 * Concurrency controller: halve on a jump in failures, add one after a calm window.
 *
 * Parameters
 * ----------
 * max
 *     Starting and highest concurrency.
 * window
 *     Number of results in one window.
 * jump
 *     Rise in failure rate, from the previous window to the last one, that halves.
 *
 * Returns
 * -------
 * Object with limit() and record(failed), which returns the limit after the result.
 */
export function createConcurrency(max = 8, window = DEFAULTS.window, jump = DEFAULTS.jump) {
  const history = [];
  let limit = max;
  let sinceChange = 0;
  const rate = (from, to) => {
    const slice = history.slice(Math.max(0, from), to);
    return slice.length ? slice.filter(Boolean).length / slice.length : 0;
  };
  return {
    limit: () => limit,
    record(failed) {
      history.push(Boolean(failed));
      sinceChange += 1;
      // Judge only a window that is fully after the last change.
      if (sinceChange < window) return limit;
      const end = history.length;
      // A jump needs a window before it to compare with, so the first window
      // (often failing because the network blocks a lot) never halves.
      if (end < 2 * window) return limit;
      const current = rate(end - window, end);
      const previous = rate(end - 2 * window, end - window);
      if (current - previous >= jump - 1e-12) {
        limit = Math.max(1, Math.floor(limit / 2));
        sinceChange = 0;
      } else if (current <= previous && limit < max) {
        limit += 1;
        sinceChange = 0;
      }
      return limit;
    },
  };
}

/**
 * Group the services of one category into owner clusters and popularity strata.
 *
 * Parameters
 * ----------
 * services
 *     Registry services of the category.
 * hostsByService
 *     Map from service id to its host names.
 *
 * Returns
 * -------
 * Clusters sorted by popularity, each with key, rank, stratum and its services
 * (most popular first, each with id, service and hosts).
 */
export function buildClusters(services, hostsByService) {
  const byOwner = new Map();
  for (const service of services) {
    const key = service.owner || service.id;
    if (!byOwner.has(key)) byOwner.set(key, []);
    byOwner.get(key).push(service);
  }
  const rankOf = (service) => (Number.isFinite(service.popularity_rank) ? service.popularity_rank : Infinity);
  const clusters = [...byOwner.entries()].map(([key, members]) => {
    members.sort((x, y) => rankOf(x) - rankOf(y) || x.id.localeCompare(y.id));
    return {
      key,
      rank: rankOf(members[0]),
      members: members.map((service) => ({
        id: service.id, service, hosts: hostsByService.get(service.id) || [],
      })),
    };
  });
  clusters.sort((x, y) => x.rank - y.rank || x.key.localeCompare(y.key));
  clusters.forEach((cluster, index) => {
    cluster.stratum = Math.min(2, Math.floor((3 * index) / clusters.length));
  });
  return clusters;
}

/**
 * Create one sampling run.
 *
 * Parameters
 * ----------
 * options
 *     Object with:
 *     registry: the registry (categories, services, hosts).
 *     probeService: function(service) returning a promise of {verdict, excluded},
 *         optionally with failed, which overrides congestionFailure.
 *     mode: "quick" (sampling within the budget) or "full" (every service).
 *     categories: category ids to run, all registry categories by default.
 *     budgetMs: time budget of quick mode, 30000 by default.
 *     maxConcurrency: starting and highest number of probes in flight, 20 by default.
 *     now: clock in milliseconds, Date.now by default.
 *     onUpdate: function(state, event) called when a category changes; state is a
 *         CategoryState and event is {serviceId, result} or null when the run ends.
 *     setTimer, clearTimer: timer functions, setTimeout and clearTimeout by default.
 *     tuning: overrides for DEFAULTS.
 *
 * Returns
 * -------
 * Object with start() (a promise of {reason, categories, services}), cancel(),
 * states() (the CategoryState list), concurrency() and inFlight().
 */
export function createRun(options) {
  const {
    registry,
    probeService,
    mode = "quick",
    categories,
    budgetMs = 30000,
    maxConcurrency = 20,
    now = () => Date.now(),
    onUpdate = () => {},
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
    tuning: tuningOverrides = {},
  } = options;
  const tuning = { ...DEFAULTS, ...tuningOverrides };
  const full = mode === "full";

  const hostsByService = new Map();
  for (const entry of registry.hosts || []) {
    if (!hostsByService.has(entry.service)) hostsByService.set(entry.service, []);
    const list = hostsByService.get(entry.service);
    if (!list.includes(entry.host)) list.push(entry.host);
  }
  const orderedIds = [...(registry.categories || [])]
    .sort((x, y) => (x.order ?? 0) - (y.order ?? 0))
    .map((category) => category.id);
  const chosen = categories ? orderedIds.filter((id) => categories.includes(id)) : orderedIds;

  const cats = chosen.map((id) => {
    const services = (registry.services || []).filter((service) => service.category === id);
    const clusters = buildClusters(services, hostsByService);
    for (const cluster of clusters) {
      cluster.results = new Map();
      cluster.pending = 0;
      cluster.started = false;
    }
    return { id, clusters, pending: 0, done: false, stoppedByRule: false, ranOut: false, state: null };
  });

  const control = createConcurrency(maxConcurrency, tuning.window, tuning.jump);
  const busyHosts = new Set();
  const serviceResults = {};
  let inFlight = 0;
  let turn = 0;
  let running = false;
  let finished = false;
  let startedAt = 0;
  let timer = null;
  let resolveRun = () => {};

  /**
   * Count k and n of a category from its clusters.
   *
   * Parameters
   * ----------
   * cat
   *     Internal category record.
   *
   * Returns
   * -------
   * Object with n (clusters that counted) and k (clusters blocked).
   */
  function counts(cat) {
    let n = 0;
    let k = 0;
    for (const cluster of cat.clusters) {
      const counted = [...cluster.results.values()].filter((result) => result.counted);
      if (!counted.length) continue;
      n += 1;
      if (counted.every((result) => result.blocked)) k += 1;
    }
    return { n, k };
  }

  /**
   * Build the CategoryState of a category.
   *
   * Parameters
   * ----------
   * cat
   *     Internal category record.
   *
   * Returns
   * -------
   * CategoryState {id, n, k, lo, hi, label, confidence, done}. confidence is
 * "low" for a small unanimous category that ran out of clusters, else "high".
   */
  function stateOf(cat) {
    const { n, k } = counts(cat);
    const { lo, hi } = betaInterval(1 + k, 1 + n - k, tuning.level);
    const enough = cat.done && cat.stoppedByRule;
    let label = categoryLabel(lo, hi, n, enough, tuning);
    let confidence = "high";
    if (label === "mixed" && cat.ranOut) {
      const small = smallUnanimousLabel(n, k, tuning);
      if (small) {
        label = small;
        confidence = "low";
      }
    }
    return { id: cat.id, n, k, lo, hi, label, confidence, done: cat.done };
  }

  /**
   * Services of a cluster that are not tested and not in flight.
   *
   * Parameters
   * ----------
   * cluster
   *     Cluster record.
   *
   * Returns
   * -------
   * Member list, most popular first.
   */
  function untested(cluster) {
    return cluster.members.filter((member) => !cluster.results.has(member.id) && !member.inFlight);
  }

  /**
   * Whether a cluster already has a result that counts.
   *
   * Parameters
   * ----------
   * cluster
   *     Cluster record.
   *
   * Returns
   * -------
   * True when at least one tested service counted.
   */
  function hasCounted(cluster) {
    return [...cluster.results.values()].some((result) => result.counted);
  }

  /**
   * Clusters of a category that may get a probe now, in sampling order.
   *
   * Quick mode skips clusters that counted or have a probe in flight. Strata
   * are filled in proportion to their size, popular clusters first.
   *
   * Parameters
   * ----------
   * cat
   *     Internal category record.
   *
   * Returns
   * -------
   * Candidate clusters, best first.
   */
  function candidates(cat) {
    const size = [0, 0, 0];
    const started = [0, 0, 0];
    for (const cluster of cat.clusters) {
      size[cluster.stratum] += 1;
      if (cluster.started) started[cluster.stratum] += 1;
    }
    if (!full && settledByPending(cat)) return [];
    const open = cat.clusters.filter((cluster) => {
      if (!untested(cluster).length) return false;
      if (full) return true;
      return cluster.pending === 0 && !hasCounted(cluster);
    });
    const share = (cluster) => started[cluster.stratum] / size[cluster.stratum];
    return open.sort((x, y) => (Number(hasCounted(x)) - Number(hasCounted(y)))
      || share(x) - share(y)
      || x.stratum - y.stratum
      || x.rank - y.rank);
  }

  /**
   * Whether the probes in flight are likely to meet the stop rule by themselves.
   *
   * Each pending probe is taken as one more cluster at the current mean (or
   * agreeing, while the results are unanimous), so a category does not get
   * more probes than it probably needs.
   *
   * Parameters
   * ----------
   * cat
   *     Internal category record.
   *
   * Returns
   * -------
   * True when the projected interval meets the stop rule.
   */
  function settledByPending(cat) {
    if (!cat.pending) return false;
    const { n, k } = counts(cat);
    const projectedN = n + cat.pending;
    if (n > 0 && (k === 0 || k === n)) {
      // Unanimous so far: assume the pending clusters agree too.
      return shouldStop(projectedN, k === 0 ? 0 : projectedN, tuning);
    }
    const mean = (1 + k) / (2 + n);
    const projectedK = k + cat.pending * mean;
    const { lo, hi } = betaInterval(1 + projectedK, 1 + projectedN - projectedK, tuning.level);
    return stopRuleMet(lo, hi, projectedN, tuning);
  }

  /**
   * Mark categories done when they cannot or need not take more probes.
   *
   * Returns
   * -------
   * List of categories that became done.
   */
  function settle() {
    const changed = [];
    for (const cat of cats) {
      if (cat.done) continue;
      const { n, k } = counts(cat);
      if (!full && shouldStop(n, k, tuning)) {
        cat.done = true;
        cat.stoppedByRule = true;
      } else if (cat.pending === 0 && !candidates(cat).length) {
        // Clusters ran out (quick) or every service was tested (full).
        cat.done = true;
        cat.stoppedByRule = true;
        cat.ranOut = true;
      }
      if (cat.done) changed.push(cat);
    }
    return changed;
  }

  /**
   * Send the state of a category to onUpdate.
   *
   * Parameters
   * ----------
   * cat
   *     Internal category record.
   * event
   *     {serviceId, result} or null.
   *
   * Returns
   * -------
   * None.
   */
  function emit(cat, event) {
    cat.state = stateOf(cat);
    onUpdate(cat.state, event);
  }

  /**
   * End the run once, closing categories that are still open.
   *
   * Parameters
   * ----------
   * reason
   *     "complete", "budget" or "cancelled".
   *
   * Returns
   * -------
   * None.
   */
  function finish(reason) {
    if (finished) return;
    finished = true;
    if (timer !== null) clearTimer(timer);
    for (const cat of cats) {
      if (cat.done) continue;
      cat.done = true;
      emit(cat, null);
    }
    resolveRun({ reason, categories: cats.map(stateOf), services: { ...serviceResults } });
  }

  /**
   * Whether the quick budget is spent.
   *
   * Returns
   * -------
   * True in quick mode once budgetMs has passed since start.
   */
  function overBudget() {
    return !full && now() - startedAt >= budgetMs;
  }

  /**
   * Next probe, taking categories in turn so each one advances.
   *
   * The category with the fewest probes in flight goes first, ties in round
   * robin order, so slow (blocked) categories cannot hold every slot.
   *
   * Returns
   * -------
   * Object with cat, cluster and member, or null when nothing may start now
   * (all done, or every candidate waits for a busy host).
   */
  function nextProbe() {
    const order = cats
      .map((cat, index) => ({ cat, index, distance: (index - turn + cats.length) % cats.length }))
      .filter(({ cat }) => !cat.done)
      .sort((x, y) => x.cat.pending - y.cat.pending || x.distance - y.distance);
    for (const { cat, index } of order) {
      for (const cluster of candidates(cat)) {
        const member = untested(cluster).find((item) => item.hosts.every((host) => !busyHosts.has(host)));
        if (!member) continue;
        turn = index + 1;
        return { cat, cluster, member };
      }
    }
    return null;
  }

  /**
   * Start as many probes as the limits allow, then end the run if nothing is left.
   *
   * Returns
   * -------
   * None.
   */
  function pump() {
    if (finished) return;
    if (overBudget()) {
      finish("budget");
      return;
    }
    while (inFlight < control.limit()) {
      const pick = nextProbe();
      if (!pick) break;
      launch(pick.cat, pick.cluster, pick.member);
    }
    if (inFlight === 0 && cats.every((cat) => cat.done)) finish("complete");
  }

  /**
   * Probe one service and fold its result into its cluster.
   *
   * Parameters
   * ----------
   * cat
   *     Internal category record.
   * cluster
   *     Cluster of the service.
   * member
   *     Cluster member to probe.
   *
   * Returns
   * -------
   * None. The result arrives later.
   */
  function launch(cat, cluster, member) {
    inFlight += 1;
    cat.pending += 1;
    cluster.pending += 1;
    cluster.started = true;
    member.inFlight = true;
    for (const host of member.hosts) busyHosts.add(host);
    Promise.resolve()
      .then(() => probeService(member.service))
      .then((result) => result || { verdict: "unknown", excluded: true }, () => ({ verdict: "unknown", excluded: true, failed: false }))
      .then((result) => {
        inFlight -= 1;
        cat.pending -= 1;
        cluster.pending -= 1;
        member.inFlight = false;
        for (const host of member.hosts) busyHosts.delete(host);
        if (finished) return;
        const before = counts(cat);
        const counted = !result.excluded && !UNCOUNTED_VERDICTS.has(result.verdict);
        cluster.results.set(member.id, { counted, blocked: BLOCKED_VERDICTS.has(result.verdict) });
        serviceResults[member.id] = result;
        control.record("failed" in result ? result.failed : congestionFailure(result, before));
        const event = { serviceId: member.id, result };
        const closed = new Set(settle());
        emit(cat, event);
        for (const other of closed) if (other !== cat) emit(other, null);
        pump();
      });
  }

  return {
    start() {
      if (running) throw new Error("run already started");
      running = true;
      startedAt = now();
      const done = new Promise((resolve) => { resolveRun = resolve; });
      if (!full) timer = setTimer(() => { timer = null; finish("budget"); }, budgetMs);
      for (const cat of settle()) emit(cat, null);
      pump();
      return done;
    },
    cancel() {
      finish("cancelled");
    },
    states: () => cats.map(stateOf),
    concurrency: () => control.limit(),
    inFlight: () => inFlight,
  };
}
