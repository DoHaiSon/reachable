import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createEngine, planRealRun, targetsOf, verdictOf } from "../../../src/engine/run.js";
import { fakePeerConnection } from "./probe-fakes.js";

const registry = JSON.parse(readFileSync(join(process.cwd(), "public/registry/registry.json"), "utf8"));
const CONTROLS = ["connectivitycheck.gstatic.com", "www.cloudflare.com", "www.microsoft.com", "www.apple.com"];
const DOH = ["cloudflare-dns.com", "dns.google", "dns.alidns.com"];

/**
 * Host names of the services of some categories.
 *
 * Parameters
 * ----------
 * categories
 *     Category ids.
 *
 * Returns
 * -------
 * Set of host names.
 */
function hostsOf(categories) {
  const ids = new Set(registry.services.filter((s) => categories.includes(s.category)).map((s) => s.id));
  return new Set(registry.hosts.filter((h) => ids.has(h.service)).map((h) => h.host));
}

/**
 * Simulated network: a fetch that answers by host name.
 *
 * Parameters
 * ----------
 * behaviour
 *     Function(host, url) returning "ok", "fail", "hang" or a DoH body object.
 *
 * Returns
 * -------
 * fetch stand-in with a calls list of the hosts asked and a WebSocket
 * class that answers the same way.
 */
function network(behaviour) {
  const calls = [];
  const impl = (url, init = {}) => {
    const host = new URL(url).hostname;
    calls.push(host);
    const answer = behaviour(host, url);
    return new Promise((resolve, reject) => {
      if (init.signal) init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
      if (answer === "hang") return;
      setTimeout(() => {
        if (answer === "fail") reject(new TypeError("Failed to fetch"));
        else if (answer && typeof answer === "object") resolve({ ok: true, status: 200, json: async () => answer });
        else resolve({ ok: false, status: 0, type: "opaque" });
      }, 1);
    });
  };
  impl.calls = calls;
  impl.WebSocket = class {
    constructor(url) {
      const answer = behaviour(new URL(url).hostname, url);
      calls.push(new URL(url).hostname);
      if (answer === "hang") return;
      setTimeout(() => (answer === "fail" ? this.onerror?.({}) : this.onopen?.({})), 1);
    }

    close() {}
  };
  return impl;
}

/**
 * Run the real engine to its end.
 *
 * Parameters
 * ----------
 * behaviour
 *     As for network().
 * options
 *     Run options: mode, categories, hosts.
 * extra
 *     More createEngine options.
 *
 * Returns
 * -------
 * Object with events, end (the end event), states (last CategoryState by id),
 * services (service events by id) and fetch.
 */
async function runEngine(behaviour, options, extra = {}) {
  const fetchImpl = network(behaviour);
  const engine = createEngine({
    registry,
    ctx: { fetchImpl, WebSocketImpl: fetchImpl.WebSocket, sleep: () => Promise.resolve() },
    timeoutMs: 40,
    ...extra,
  });
  const events = [];
  const handle = engine.start({ mode: "quick", hosts: [], ...options }, (event) => events.push(event));
  await handle.done;
  const states = {};
  const services = {};
  for (const event of events) {
    if (event.type === "category") states[event.state.id] = event.state;
    if (event.type === "service") services[event.service] = event;
  }
  return { events, end: events.at(-1), states, services, fetch: fetchImpl };
}

/**
 * Check that a blocked verdict only comes from services whose probes failed.
 *
 * Parameters
 * ----------
 * services
 *     Service events by id.
 * failed
 *     Set of host names the network failed.
 */
function expectNoFalseBlock(services, failed) {
  for (const event of Object.values(services)) {
    if (event.verdict.verdict !== "blocked") continue;
    expect(event.planes.every((p) => failed.has(p.host)), event.service).toBe(true);
  }
}

describe("targets and plan", () => {
  it("probes realtime as wss and everything else as https", () => {
    const rows = [
      { host: "a.example", plane: "web" },
      { host: "b.example", plane: "realtime", path: "/ws" },
      { host: "c.example", plane: "realtime", path: "/apiws", port: 9443, subprotocol: "binary" },
      { host: "stun.example", plane: "realtime", protocol: "stun", port: 3478 },
    ];
    expect(targetsOf(rows)).toEqual([
      { host: "a.example", plane: "web", type: "https" },
      { host: "b.example", plane: "realtime", type: "ws", path: "/ws" },
      { host: "c.example", plane: "realtime", type: "ws", path: "/apiws", port: 9443, subprotocol: "binary" },
      { host: "stun.example", plane: "realtime", type: "stun", port: 3478 },
    ]);
  });

  it("counts clusters in quick mode and services in full mode", () => {
    const quick = planRealRun(registry, { mode: "quick", categories: ["search", "social"], hosts: ["x.example"] });
    expect(quick.categories).toEqual(["social", "search"]);
    const social = registry.services.filter((s) => s.category === "social");
    const owners = new Set(social.map((s) => s.owner)).size;
    const searchOwners = new Set(registry.services.filter((s) => s.category === "search").map((s) => s.owner)).size;
    expect(quick.services).toBe(owners + searchOwners + 1);
    const full = planRealRun(registry, { mode: "full", categories: ["social"] });
    expect(full.services).toBe(social.length);
  });
});

describe("verdictOf", () => {
  const lookup = async () => ({ status: "nxdomain", answers: [], source: "cloudflare" });

  it("an unverified capability step reports unknown, never blocked", async () => {
    const vneid = registry.services.find((s) => s.id === "vneid");
    const capability = registry.capabilities.find((c) => c.id === "vneid_login");
    const unverifiedCap = {
      ...capability,
      steps: capability.steps.map((s) => (s.id === "auth" ? { ...s, unverified: true } : s)),
    };
    const results = [
      { host: "vneid.gov.vn", plane: "web", outcome: "ok" },
      { host: "sso.dancuquocgia.gov.vn", plane: "auth", outcome: "fail" },
    ];
    const verdict = await verdictOf(vneid, results, unverifiedCap, lookup);
    expect(verdict.verdict).toBe("unknown");
    expect(verdict).not.toHaveProperty("steps");
  });

  it("vneid_login capability evaluates its verified auth step", async () => {
    const vneid = registry.services.find((s) => s.id === "vneid");
    const capability = registry.capabilities.find((c) => c.id === "vneid_login");
    const ok = await verdictOf(vneid, [
      { host: "vneid.gov.vn", plane: "web", outcome: "ok" },
      { host: "sso.dancuquocgia.gov.vn", plane: "auth", outcome: "ok" },
    ], capability, lookup);
    expect(ok.verdict).toBe("ok");
    const fail = await verdictOf(vneid, [
      { host: "vneid.gov.vn", plane: "web", outcome: "ok" },
      { host: "sso.dancuquocgia.gov.vn", plane: "auth", outcome: "fail" },
    ], capability, lookup);
    expect(fail.verdict).not.toBe("ok");
  });

  it("asks public DNS only when every plane failed", async () => {
    let asked = 0;
    const count = async () => { asked += 1; return { status: "nxdomain", answers: [], source: "x" }; };
    const ok = await verdictOf({ id: "a" }, [{ host: "a.example", plane: "web", outcome: "ok" }], undefined, count);
    expect(ok.verdict).toBe("ok");
    expect(asked).toBe(0);
    const gone = await verdictOf({ id: "a" }, [{ host: "a.example", plane: "web", outcome: "fail" }], undefined, count);
    expect(asked).toBe(1);
    expect(gone).toMatchObject({ verdict: "unknown", excluded: true });
  });

  it("skips public DNS when every probe is client_blocked", async () => {
    let asked = 0;
    const count = async () => { asked += 1; return { status: "ok", answers: ["192.0.2.1"], source: "x" }; };
    const blocked = await verdictOf(
      { id: "a" },
      [{ host: "a.example", plane: "web", outcome: "fail", hint: "client_blocked" }],
      undefined,
      count,
    );
    expect(asked).toBe(0);
    expect(blocked).toEqual({ verdict: "unknown", reason: "client_blocked", excluded: true, confidence: "low" });
  });
});

describe("simulated networks", () => {
  const cats = ["social", "games", "dev", "search"];

  it("all open: every category mostly open, nothing blocked", async () => {
    const { end, states, services } = await runEngine(() => "ok", { categories: cats });
    expect(end).toEqual({ type: "end", stopped: false, offline: false });
    for (const id of cats) expect(states[id]).toMatchObject({ label: "mostly_open", done: true });
    expect(Object.values(services).some((e) => e.verdict.verdict === "blocked")).toBe(false);
    expect(Object.keys(services).length).toBeGreaterThan(0);
  });

  it("category blocked: social and games blocked, dev and search open", async () => {
    const failed = hostsOf(["social", "games"]);
    const { states, services } = await runEngine((host) => (failed.has(host) ? "fail" : "ok"), { categories: cats });
    expect(states.social.label).toBe("mostly_blocked");
    expect(states.games.label).toBe("mostly_blocked");
    expect(states.dev.label).toBe("mostly_open");
    expect(states.search.label).toBe("mostly_open");
    expect(states.search.confidence).toBe("low");
    expectNoFalseBlock(services, failed);
    const facebook = Object.values(services).find((e) => e.category === "social");
    expect(facebook.planes.every((p) => p.hint === "fast_fail")).toBe(true);
  });

  it("silent drop: hanging probes time out and read as blocked", async () => {
    const failed = hostsOf(["games"]);
    const { states, services } = await runEngine((host) => (failed.has(host) ? "hang" : "ok"), { categories: ["games", "dev"] });
    expect(states.games.label).toBe("mostly_blocked");
    expect(states.dev.label).toBe("mostly_open");
    const game = Object.values(services).find((e) => e.category === "games");
    expect(game.planes[0]).toMatchObject({ outcome: "timeout", hint: "silent_drop", attempt: 2 });
    expectNoFalseBlock(services, failed);
  });

  it("caps HTTPS timeout retries at six services per run", async () => {
    const miniRegistry = {
      categories: [{ id: "slow", order: 0 }],
      services: Array.from({ length: 8 }, (_, idx) => ({
        id: `s${idx}`,
        name: `Slow ${idx}`,
        category: "slow",
        owner: `o${idx}`,
        popularity_rank: idx + 1,
      })),
      hosts: Array.from({ length: 8 }, (_, idx) => ({
        host: `s${idx}.example`,
        service: `s${idx}`,
        plane: "web",
        role: "primary",
      })),
      capabilities: [],
    };
    const { services } = await runEngine(
      (host) => (host.endsWith(".example") ? "hang" : "ok"),
      { mode: "full", categories: ["slow"] },
      { registry: miniRegistry, runOptions: { maxConcurrency: 1 } },
    );
    const attempts = Object.values(services).map((e) => e.planes[0].attempt);
    expect(attempts.filter((a) => a === 2)).toHaveLength(6);
    expect(attempts.filter((a) => a === 1)).toHaveLength(2);
  });

  it("DoH blocked: blocked services keep their verdict, open ones stay open", async () => {
    const failed = hostsOf(["social"]);
    const doh = new Set(DOH);
    const { states, services, fetch } = await runEngine(
      (host) => (failed.has(host) || doh.has(host) ? "fail" : "ok"),
      { categories: ["social", "dev"] },
    );
    expect(fetch.calls.some((host) => doh.has(host))).toBe(true);
    expect(states.social.label).toBe("mostly_blocked");
    expect(states.dev.label).toBe("mostly_open");
    expectNoFalseBlock(services, failed);
  });

  it("public DNS says the name is gone: the service is left out, not blocked", async () => {
    const failed = hostsOf(["search"]);
    const body = { Status: 3, Answer: [] };
    const { services } = await runEngine(
      (host) => (DOH.includes(host) ? body : failed.has(host) ? "fail" : "ok"),
      { categories: ["search"] },
    );
    const verdicts = Object.values(services).map((e) => e.verdict);
    expect(verdicts.length).toBeGreaterThan(0);
    expect(verdicts.every((v) => v.verdict === "unknown" && v.excluded)).toBe(true);
  });

  it("offline: the run stops after the baseline and nothing is blocked", async () => {
    const { events, end, fetch } = await runEngine(() => "fail", { categories: cats, hosts: ["x.example"] });
    expect(end).toEqual({ type: "end", stopped: false, offline: true });
    expect(events.filter((e) => e.type === "service")).toEqual([]);
    expect(new Set(fetch.calls)).toEqual(new Set(CONTROLS));
  });

  it("custom hosts are probed as https web and land in the custom category", async () => {
    const { services } = await runEngine((host) => (host === "relay.example" ? "fail" : "ok"), {
      categories: [], hosts: ["relay.example", "ok.example"],
    });
    expect(services["custom:ok.example"]).toMatchObject({ category: "custom", verdict: { verdict: "ok" } });
    expect(services["custom:relay.example"].verdict.verdict).toBe("blocked");
    expect(services["custom:relay.example"].planes[0]).toMatchObject({ plane: "web", type: "https" });
  });

  it("probes the realtime plane over WebSocket", async () => {
    const { services } = await runEngine(() => "ok", { mode: "full", categories: ["social", "messaging"] });
    const discord = services.discord;
    expect(discord.planes.find((p) => p.plane === "realtime")).toMatchObject({ type: "ws", outcome: "ok" });
  });

  it("stop ends the run at once and closes the open categories", async () => {
    const fetchImpl = network(() => "hang");
    const engine = createEngine({ registry, ctx: { fetchImpl, WebSocketImpl: null, sleep: () => Promise.resolve() }, timeoutMs: 10000 });
    const events = [];
    const handle = engine.start({ mode: "quick", categories: ["dev"], hosts: [] }, (e) => events.push(e));
    handle.stop();
    await handle.done;
    expect(events.at(-1)).toEqual({ type: "end", stopped: true, offline: false });
    expect(events.filter((e) => e.type === "end")).toHaveLength(1);
  });

  it("emits baseline event with intercepted flag and raises ResourceTiming buffer size", async () => {
    const perf = globalThis.performance;
    const original = perf?.setResourceTimingBufferSize;
    let bufferSize = null;
    if (perf) perf.setResourceTimingBufferSize = (size) => { bufferSize = size; };
    try {
      const honest = await runEngine((host) => (host.endsWith(".invalid") ? "fail" : "ok"), { categories: ["search"] });
      const honestBase = honest.events.find((e) => e.type === "baseline");
      expect(honestBase).toMatchObject({ type: "baseline", intercepted: false, udp: null, altPorts: "ok", ws: "ok" });
      expect(Number.isFinite(honestBase.r0)).toBe(true);
      if (perf) expect(bufferSize).toBe(2000);

      const portal = await runEngine(() => "ok", { categories: ["search"] });
      expect(portal.events.find((e) => e.type === "baseline")).toMatchObject({ type: "baseline", intercepted: true, udp: null, altPorts: "ok", ws: "ok" });
    } finally {
      if (perf) {
        if (original === undefined) delete perf.setResourceTimingBufferSize;
        else perf.setResourceTimingBufferSize = original;
      }
    }
  });

  it("checks UDP during baseline and marks needs_udp services udp_blocked when HTTPS passes", async () => {
    const miniRegistry = {
      categories: [{ id: "remote", order: 0 }],
      services: [
        { id: "screenconnect", name: "ScreenConnect", category: "remote", owner: "sc", popularity_rank: 1, needs_udp: true },
        { id: "portal", name: "Portal", category: "remote", owner: "p", popularity_rank: 2 },
      ],
      hosts: [
        { host: "sc.example", service: "screenconnect", plane: "web", role: "primary" },
        { host: "portal.example", service: "portal", plane: "web", role: "primary" },
      ],
      capabilities: [],
    };
    const FailingPeer = fakePeerConnection({
      "stun:stun.l.google.com:19302": { completeAt: 5 },
      "stun:stun.cloudflare.com:3478": { completeAt: 5 },
    });
    const failedRun = await runEngine(
      () => "ok",
      { mode: "full", categories: ["remote"] },
      { registry: miniRegistry, ctx: { fetchImpl: network(() => "ok"), WebSocketImpl: null, RTCPeerConnectionImpl: FailingPeer, sleep: () => Promise.resolve() } },
    );
    expect(failedRun.events.find((e) => e.type === "baseline")).toMatchObject({ type: "baseline", udp: "fail", altPorts: "ok", ws: null });
    expect(failedRun.services.screenconnect.verdict).toEqual({
      verdict: "partial",
      reason: "udp_blocked",
      excluded: false,
      confidence: "high",
    });
    expect(failedRun.services.screenconnect.planes.at(-1)).toMatchObject({ type: "stun", outcome: "fail" });
    expect(failedRun.services.portal.verdict).toMatchObject({ verdict: "ok", reason: "reachable" });

    const OkPeer = fakePeerConnection({
      "stun:stun.l.google.com:19302": { srflxAt: 5 },
      "stun:stun.cloudflare.com:3478": {},
    });
    const okRun = await runEngine(
      () => "ok",
      { mode: "full", categories: ["remote"] },
      { registry: miniRegistry, ctx: { fetchImpl: network(() => "ok"), WebSocketImpl: null, RTCPeerConnectionImpl: OkPeer, sleep: () => Promise.resolve() } },
    );
    expect(okRun.events.find((e) => e.type === "baseline")).toMatchObject({ type: "baseline", udp: "ok", altPorts: "ok", ws: null });
    expect(okRun.services.screenconnect.verdict).toMatchObject({ verdict: "ok", reason: "reachable" });
  });

  it("detects blocked non-443 ports and ws baseline failure and appends transport evidence", async () => {
    const miniRegistry = {
      categories: [{ id: "remote", order: 0 }],
      services: [
        { id: "screenconnect", name: "ScreenConnect", category: "remote", owner: "sc", popularity_rank: 1, needs_udp: true, needs_alt_ports: true },
        { id: "portal", name: "Portal", category: "remote", owner: "p", popularity_rank: 2 },
      ],
      hosts: [
        { host: "sc.example", service: "screenconnect", plane: "web", role: "primary" },
        { host: "portal.example", service: "portal", plane: "web", role: "primary" },
      ],
      capabilities: [],
    };
    const FailingPeer = fakePeerConnection({
      "stun:stun.l.google.com:19302": { completeAt: 5 },
      "stun:stun.cloudflare.com:3478": { completeAt: 5 },
    });
    const altBlockedFetch = network((host, url) => {
      const port = new URL(url).port;
      if (port === "2053" || port === "2096") return "fail";
      if (host === "echo.websocket.org") return "fail";
      return "ok";
    });
    const res = await runEngine(
      () => "ok",
      { mode: "full", categories: ["remote"] },
      {
        registry: miniRegistry,
        ctx: {
          fetchImpl: altBlockedFetch,
          WebSocketImpl: altBlockedFetch.WebSocket,
          RTCPeerConnectionImpl: FailingPeer,
          sleep: () => Promise.resolve(),
        },
      },
    );
    expect(res.events.find((e) => e.type === "baseline")).toMatchObject({
      type: "baseline",
      udp: "fail",
      altPorts: "fail",
      ws: "fail",
    });
    expect(res.services.screenconnect.verdict).toEqual({
      verdict: "partial",
      reason: "alt_ports_blocked",
      excluded: false,
      confidence: "high",
    });
    expect(res.services.screenconnect.planes.map((p) => p.type)).toEqual(["https", "alt_ports", "stun", "ws"]);
    expect(res.services.portal.verdict).toMatchObject({ verdict: "ok", reason: "reachable" });

    const OkPeer = fakePeerConnection({
      "stun:stun.l.google.com:19302": { srflxAt: 5 },
      "stun:stun.cloudflare.com:3478": {},
    });
    const wsOnlyBlockedFetch = network((host) => (host === "echo.websocket.org" ? "fail" : "ok"));
    const wsRes = await runEngine(
      () => "ok",
      { mode: "full", categories: ["remote"] },
      {
        registry: miniRegistry,
        ctx: {
          fetchImpl: wsOnlyBlockedFetch,
          WebSocketImpl: wsOnlyBlockedFetch.WebSocket,
          RTCPeerConnectionImpl: OkPeer,
          sleep: () => Promise.resolve(),
        },
      },
    );
    expect(wsRes.services.screenconnect.verdict).toEqual({
      verdict: "partial",
      reason: "ws_blocked",
      excluded: false,
      confidence: "high",
    });
    expect(wsRes.services.screenconnect.planes.map((p) => p.type)).toEqual(["https", "ws"]);
    expect(wsRes.services.portal.verdict).toMatchObject({ verdict: "ok", reason: "reachable" });
  });

  it("reports provider_rejects from userCountry policy and live AI region probes", async () => {
    const miniRegistry = {
      categories: [{ id: "ai", order: 0 }],
      services: [
        { id: "openai", name: "OpenAI", category: "ai", owner: "openai", popularity_rank: 1, blocked_regions: ["HK"] },
        { id: "claude", name: "Claude", category: "ai", owner: "anthropic", popularity_rank: 2 },
        { id: "custom_ai", name: "Custom AI", category: "ai", owner: "cai", popularity_rank: 3, blocked_regions: ["HK"] },
      ],
      hosts: [
        { host: "chatgpt.com", service: "openai", plane: "web", role: "primary" },
        { host: "claude.ai", service: "claude", plane: "web", role: "primary" },
        { host: "cai.example", service: "custom_ai", plane: "web", role: "primary" },
      ],
      capabilities: [],
    };
    const calls = [];
    const customFetch = (url, init = {}) => {
      calls.push(url);
      const parsed = new URL(url);
      if (parsed.hostname === "api.anthropic.com") {
        return Promise.resolve({
          status: 403,
          ok: false,
          text: async () => '{"error":{"message":"Not available in your region"}}',
        });
      }
      if (init.signal?.aborted) return Promise.reject(new DOMException("aborted", "AbortError"));
      return new Promise((resolve) => setTimeout(() => resolve({ ok: false, status: 0, type: "opaque" }), 1));
    };
    const engine = createEngine({
      registry: miniRegistry,
      ctx: { fetchImpl: customFetch, WebSocketImpl: null, sleep: () => Promise.resolve() },
      timeoutMs: 40,
    });
    const events = [];
    await engine.start({ mode: "full", categories: ["ai"], hosts: [], userCountry: Promise.resolve("hk") }, (e) => events.push(e)).done;
    const services = Object.fromEntries(events.filter((e) => e.type === "service").map((e) => [e.service, e]));
    expect(services.openai.verdict).toEqual({
      verdict: "provider_rejects",
      reason: "provider_rejects",
      excluded: false,
      confidence: "high",
    });
    expect(calls.some((u) => u.startsWith("https://api.openai.com/"))).toBe(false);
    expect(services.claude.verdict).toEqual({
      verdict: "provider_rejects",
      reason: "provider_rejects",
      excluded: false,
      confidence: "high",
    });
    expect(services.custom_ai.verdict).toEqual({
      verdict: "provider_rejects",
      reason: "provider_rejects",
      excluded: false,
      confidence: "high",
    });
  });

  it("forwards baseline r0 into probeHost for r0-relative client_blocked detection", async () => {
    const miniRegistry = {
      categories: [{ id: "social", order: 0 }],
      services: [{ id: "fb", name: "FB", category: "social", owner: "meta", popularity_rank: 1 }],
      hosts: [{ host: "fb.example", service: "fb", plane: "web", role: "primary" }],
      capabilities: [],
    };
    const fetchImpl = (url) => {
      const host = new URL(url).hostname;
      if (host === "fb.example") {
        return new Promise((_resolve, reject) => setTimeout(() => reject(new TypeError("Failed to fetch")), 2));
      }
      return new Promise((resolve) => setTimeout(() => resolve({ ok: false, status: 0, type: "opaque" }), 25));
    };
    let readCount = 0;
    const engine = createEngine({
      registry: miniRegistry,
      ctx: {
        fetchImpl,
        WebSocketImpl: null,
        sleep: () => Promise.resolve(),
        getResourceEntries: (url) => {
          if (!url.includes("fb.example")) return [];
          return (readCount++ % 2 === 0) ? [] : [{ duration: 4 }];
        },
        getResourceCount: () => 10,
      },
      timeoutMs: 100,
    });
    const events = [];
    await engine.start({ mode: "full", categories: ["social"], hosts: [] }, (e) => events.push(e)).done;
    const fb = events.find((e) => e.type === "service" && e.service === "fb");
    expect(fb.planes[0].hint).toBe("client_blocked");
    expect(fb.verdict).toEqual({ verdict: "unknown", reason: "client_blocked", excluded: true, confidence: "low" });
  });

  it("probes per-service stun targets via probeUdp and skips them when WebRTC is unavailable", async () => {
    const miniRegistry = {
      categories: [{ id: "remote", order: 0 }],
      services: [{ id: "parsec", name: "Parsec", category: "remote", owner: "parsec", popularity_rank: 1 }],
      hosts: [
        { host: "parsec.example", service: "parsec", plane: "web", role: "primary", sample_ok: true, path: null },
        { host: "stun.parsec.example", service: "parsec", plane: "realtime", role: "primary", sample_ok: true, path: null, protocol: "stun", port: 3478 },
      ],
      capabilities: [],
    };
    const fetchImpl = network(() => "ok");
    const Peer = fakePeerConnection({
      "stun:stun.l.google.com:19302": { srflxAt: 5 },
      "stun:stun.cloudflare.com:3478": { srflxAt: 5 },
      "stun:stun.parsec.example:3478": { srflxAt: 5 },
    });
    const engine = createEngine({
      registry: miniRegistry,
      ctx: { fetchImpl, WebSocketImpl: null, RTCPeerConnectionImpl: Peer, sleep: () => Promise.resolve() },
      timeoutMs: 100,
    });
    const events = [];
    await engine.start({ mode: "full", categories: ["remote"], hosts: [] }, (e) => events.push(e)).done;
    const svc = events.find((e) => e.type === "service" && e.service === "parsec");
    expect(svc.planes.find((p) => p.type === "stun")).toMatchObject({
      host: "stun.parsec.example",
      plane: "realtime",
      type: "stun",
      outcome: "ok",
    });
    expect(svc.verdict.verdict).toBe("ok");

    const noRtcEngine = createEngine({
      registry: miniRegistry,
      ctx: { fetchImpl: network(() => "ok"), WebSocketImpl: null, RTCPeerConnectionImpl: null, sleep: () => Promise.resolve() },
      timeoutMs: 100,
    });
    const noRtcEvents = [];
    await noRtcEngine.start({ mode: "full", categories: ["remote"], hosts: [] }, (e) => noRtcEvents.push(e)).done;
    const noRtcSvc = noRtcEvents.find((e) => e.type === "service" && e.service === "parsec");
    expect(noRtcSvc.planes.every((p) => p.type !== "stun")).toBe(true);
    expect(noRtcSvc.verdict.verdict).toBe("ok");
  });
});
