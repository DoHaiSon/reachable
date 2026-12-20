// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderShell } from "../../../src/shell.js";
import { setLang } from "../../../src/i18n/index.js";
import { createFakeEngine } from "../../../src/ui/fake-engine.js";
import { RUN_CACHE_KEY, mountApp } from "../../../src/ui/app.js";
import { sampleRegistry } from "../../../src/ui/sample-registry.js";

/**
 * Timers that run callbacks only when asked.
 *
 * Returns
 * -------
 * Object with setTimeout, clearTimeout, flush (run all) and step(count).
 */
function manualTimers() {
  const queue = [];
  return {
    setTimeout(fn) { queue.push(fn); return queue.length; },
    clearTimeout() {},
    flush() { while (queue.length) queue.shift()(); },
    step(count) { for (let i = 0; i < count && queue.length; i += 1) queue.shift()(); },
  };
}

/**
 * The check page HTML, drawn the way Vite draws it.
 *
 * Parameters
 * ----------
 * file
 *     HTML file name at the repository root.
 *
 * Returns
 * -------
 * The page HTML.
 */
function pageHtml(file = "index.html") {
  return renderShell(readFileSync(join(process.cwd(), file), "utf8"));
}

/**
 * Put the check page into the jsdom document and mount the app on it.
 *
 * Returns
 * -------
 * Object with the app controller, the timers and query helpers.
 */
function mount(options = {}) {
  const html = pageHtml();
  const inner = html.slice(html.indexOf("<head>"), html.lastIndexOf("</body>") + "</body>".length);
  document.documentElement.innerHTML = inner;
  const timers = manualTimers();
  const engine = createFakeEngine({ timers, now: () => 0 });
  const app = mountApp(document, document.querySelector('[data-section="services"]'), { engine, ...options });
  return { app, timers, $: (sel) => document.querySelector(sel), $$: (sel) => [...document.querySelectorAll(sel)] };
}

describe("check page", () => {
  beforeEach(async () => {
    // jsdom has no scrolling, so keep its "not implemented" noise out of the log.
    window.scrollTo = () => {};
    sessionStorage.clear();
    document.documentElement.removeAttribute("data-cached-run");
    await setLang("en");
  });

  it("keeps the static shell clean without #home or manual host input, and includes #splash and the sprite", () => {
    const html = pageHtml();
    expect(html).not.toContain('id="home"');
    expect(html).not.toContain('id="custom-host"');
    expect(html).not.toContain("data-run=");
    expect(html).toContain('id="splash"');
    expect(html).toContain('id="splash-skip"');
    expect(html).toContain('class="stage-worker-svg"');
    expect(html).toContain('<symbol id="i-blocked"');
    expect(html).toContain('<symbol id="i-warn"');
    expect(html).toContain('<symbol id="i-cat_social"');
    expect(html).toContain('<symbol id="i-cat_vn_public"');
    expect(html).toContain('<symbol id="i-copy"');
    expect(html).toContain('<symbol id="i-ping"');
    const how = pageHtml("how.html");
    expect(how).not.toContain('id="home"');
    expect(how).not.toContain('id="splash"');
    expect(how).not.toContain('class="sprite"');
  });

  it("auto-starts a full check underneath #splash, fills the grid progressively, and dismisses #splash when done", () => {
    vi.useFakeTimers();
    try {
      const { app, timers, $, $$ } = mount();
      expect($("#splash").hidden).toBe(false);
      expect($("#splash .stage-worker-svg")).not.toBeNull();
      expect($("#splash-status").textContent).toBe("Loading workspace…");
      expect($(".loading-stage")).toBeNull();
      expect($(".results")).not.toBeNull();
      expect($$(".cat-card")).toHaveLength(18);
      expect($$(".cat-card .cat-icon")).toHaveLength(18);
      expect($('.cat-card[data-cat="games"] .cat-icon use').getAttribute("href")).toBe("#i-cat_games");
      expect($$(".cat-card").every((c) => c.dataset.label === "waiting")).toBe(true);
      expect($(".summary-line").textContent).toBe("Checking your network…");
      expect($(".summary").hidden).toBe(false);
      expect($(".cat-grid").hidden).toBe(false);
      expect($(".worker-anim .worker-svg")).not.toBeNull();
      expect($(".results").dataset.phase).toBe("running");
      expect($(".ip-bar").hidden).toBe(true);
      vi.advanceTimersByTime(950);
      expect($("#splash-status").textContent).toBe("Preparing network checks…");
      vi.advanceTimersByTime(950);
      expect($("#splash-status").textContent).toBe("Almost ready…");
      timers.step(6);
      expect(app.results().checked).toBe(5);
      expect($(".progress-text").textContent).toMatch(/^5 of \d+ checked$/);
      expect($$(".cat-card").some((c) => ["all_connected", "partial_connected", "mostly_blocked"].includes(c.dataset.label))).toBe(true);
      timers.flush();
      // Full mode checks every service in the sample registry and triggers splash fade-out immediately on end.
      expect(app.results().checked).toBe(sampleRegistry().services.length);
      expect($("#splash").classList.contains("splash-out")).toBe(true);
      vi.advanceTimersByTime(400);
      expect($("#splash").hidden).toBe(true);
      expect($(".summary").hidden).toBe(false);
      expect($(".cat-grid").hidden).toBe(false);
      const games = $('.cat-card[data-cat="games"]');
      expect(games.dataset.label).toBe("mostly_blocked");
      expect(games.querySelector(".badge").textContent).toBe("Mostly blocked");
      expect(games.querySelector(".band").getAttribute("aria-label")).toMatch(/^\d+% connected$/);
      expect(games.querySelector(".cat-count").textContent).toMatch(/^\d+\/\d+ connected$/);
      expect(games.querySelector(".band").dataset.mark).toBe("none");
      expect(games.querySelector(".cat-few")).toBeNull();
      expect($(".summary-line").textContent).toMatch(/^\d+ of \d+ services reachable, \d+ blocked$/);
      expect($(".summary-stats .badge")).not.toBeNull();
      expect($(".results").dataset.phase).toBe("done");
      expect($(".summary-actions .btn.primary").hidden).toBe(false);
      expect($(".summary-actions .btn.primary").textContent).toBe("Check again");
    } finally {
      vi.useRealTimers();
    }
  });

  it("dismisses #splash smoothly on Skip click or after splashMs, and hides immediately when splashMs is 0", () => {
    vi.useFakeTimers();
    try {
      const skipped = mount({ splashMs: 2800 });
      expect(skipped.$("#splash").hidden).toBe(false);
      skipped.$("#splash-skip").click();
      expect(skipped.$("#splash").classList.contains("splash-out")).toBe(true);
      expect(skipped.app.results().ended).toBe(false);
      vi.advanceTimersByTime(400);
      expect(skipped.$("#splash").hidden).toBe(true);

      const timed = mount({ splashMs: 2800 });
      vi.advanceTimersByTime(2799);
      expect(timed.$("#splash").classList.contains("splash-out")).toBe(false);
      vi.advanceTimersByTime(1);
      expect(timed.$("#splash").classList.contains("splash-out")).toBe(true);
      vi.advanceTimersByTime(400);
      expect(timed.$("#splash").hidden).toBe(true);

      const immediate = mount({ splashMs: 0 });
      expect(immediate.$("#splash").classList.contains("splash-out")).toBe(true);
      expect(immediate.$("#splash").hidden).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("supports an optional categories filter for targeted runs", () => {
    const { timers, $$ } = mount({ categories: ["games", "dev"] });
    expect($$(".cat-card").map((c) => c.dataset.cat)).toEqual(["games", "dev"]);
    timers.flush();
    expect($$(".cat-card").every((c) => c.dataset.label !== "waiting")).toBe(true);
  });

  it("opens a category with tiles that link to the homepage, and details per part", () => {
    const { app, timers } = mount();
    timers.flush();
    app.openCategory("social");
    const panel = app.panel;
    expect(panel.open).toBe(true);
    expect(panel.querySelector(".sheet-title").textContent).toBe("Social");
    expect(panel.querySelector(".sheet-cat-icon").hidden).toBe(false);
    expect(panel.querySelector(".sheet-cat-icon use").getAttribute("href")).toBe("#i-cat_social");
    const fb = panel.querySelector('.tile[data-service="facebook"] .tile-link');
    expect(fb.getAttribute("href")).toBe("https://www.facebook.com/");
    expect(fb.getAttribute("target")).toBe("_blank");
    expect(fb.getAttribute("rel")).toBe("noopener noreferrer");
    expect(fb.getAttribute("aria-label")).toBe("Facebook, Blocked, opens in a new tab");
    // Full runs test every service in the category, including Instagram.
    expect(panel.querySelector('.tile[data-service="instagram"] .badge').textContent).toBe("Blocked");
    expect(panel.querySelector('.tile[data-service="instagram"] .tile-info')).not.toBeNull();
    expect(panel.querySelector(".panel-note")).toBeNull();
    panel.querySelector('.tile[data-service="facebook"] .tile-info').click();
    expect(panel.querySelector(".sheet-title").textContent).toBe("Facebook");
    expect(panel.querySelector(".sheet-cat-icon").hidden).toBe(true);
    expect(panel.querySelector(".sheet-back").hidden).toBe(false);
    expect(panel.querySelector(".reason").textContent).toBe("No part answered here, but it works from elsewhere");
    const parts = [...panel.querySelectorAll(".plane-name")].map((n) => n.textContent);
    expect(parts).toEqual(["Website", "Sign in"]);
    expect(panel.querySelector(".plane-host").textContent).toMatch(/\./);
    expect(panel.querySelector(".plane .badge").textContent).toMatch(/^Failed after \d+ ms$/);
    panel.querySelector(".sheet-back").click();
    expect(panel.querySelector(".sheet-title").textContent).toBe("Social");
  });

  it("renders local service icons with monogram fallback on error, and keeps monogram otherwise", () => {
    const reg = sampleRegistry();
    const fb = reg.services.find((s) => s.id === "facebook");
    fb.icon = { source: "local", path: "icons/facebook.png" };
    const timers = manualTimers();
    const engine = createFakeEngine({ registry: reg, timers, now: () => 0 });
    const html = pageHtml();
    document.documentElement.innerHTML = html.slice(html.indexOf("<head>"), html.lastIndexOf("</body>") + "</body>".length);
    const app = mountApp(document, document.querySelector('[data-section="services"]'), { engine });
    timers.flush();
    app.openCategory("social");
    const fbPlate = app.panel.querySelector('.tile[data-service="facebook"] .plate');
    expect(fbPlate.classList.contains("plate-has-icon")).toBe(true);
    const img = fbPlate.querySelector("img.plate-img");
    expect(img).not.toBeNull();
    expect(img.getAttribute("src")).toBe("./icons/facebook.png");
    expect(img.getAttribute("loading")).toBe("lazy");
    // Monogram service stays a colored letter plate.
    const igPlate = app.panel.querySelector('.tile[data-service="instagram"] .plate');
    expect(igPlate.classList.contains("plate-has-icon")).toBe(false);
    expect(igPlate.textContent).toBe("I");
    // Broken image falls back cleanly to the monogram letter.
    img.dispatchEvent(new Event("error"));
    expect(fbPlate.classList.contains("plate-has-icon")).toBe(false);
    expect(fbPlate.textContent).toBe("F");
    // Service detail view also shows the plate.
    app.openService("facebook");
    expect(app.panel.querySelector(".panel-sub .plate img.plate-img")?.getAttribute("src")).toBe("./icons/facebook.png");
  });

  it("opens details with the i key on a focused tile", () => {
    const { app, timers } = mount();
    timers.flush();
    app.openCategory("ai");
    const link = app.panel.querySelector('.tile[data-service="chatgpt"] .tile-link');
    link.focus();
    link.dispatchEvent(new KeyboardEvent("keydown", { key: "i", bubbles: true }));
    expect(app.panel.querySelector(".sheet-title").textContent).toBe("ChatGPT");
    expect(app.panel.querySelector(".panel-sub .badge").textContent).toBe("Provider refuses this region");
  });

  it("stops a run early and Check again immediately starts a fresh full check and refreshes IP", async () => {
    let ipCalls = 0;
    const fetchIpInfo = async () => {
      ipCalls += 1;
      return { ok: true, ip: `203.0.113.${ipCalls}`, country: "VN", city: "Hanoi", asn: "7552", org: "Test ISP" };
    };
    const { app, timers, $ } = mount({ fetchIpInfo, splashMs: 0 });
    expect(ipCalls).toBe(1);
    timers.step(4);
    $(".summary-actions .btn:not(.primary)").click();
    expect(app.results().stopped).toBe(true);
    expect($(".summary").hidden).toBe(false);
    expect($(".stopped-note").hidden).toBe(false);
    await Promise.resolve();
    await Promise.resolve();
    expect($(".ip-addr").textContent).toBe("203.0.113.1");
    $(".summary-actions .btn.primary").click();
    expect(ipCalls).toBe(2);
    expect(app.results().ended).toBe(false);
    expect(app.results().stopped).toBe(false);
    expect(app.results().checked).toBe(0);
    expect($(".stopped-note").hidden).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect($(".ip-addr").textContent).toBe("203.0.113.2");
  });

  it("shows IP loading, info, and unavailable states without blocking the check", async () => {
    let resolveIp;
    const pending = new Promise((resolve) => { resolveIp = resolve; });
    const { timers, $ } = mount({ fetchIpInfo: () => pending });
    expect($(".ip-bar").hidden).toBe(false);
    expect($(".ip-bar").dataset.state).toBe("loading");
    expect($(".ip-text").textContent).toBe("Detecting your IP…");
    // Probes run while IP lookup is still pending.
    timers.flush();
    expect($(".summary-actions .btn.primary").hidden).toBe(false);
    resolveIp({
      ok: true, ip: "203.0.113.42", type: "IPv4", country: "VN", countryName: "Vietnam",
      region: "Ho Chi Minh", city: "Ho Chi Minh City", asn: "7552", org: "Example ISP",
      timezone: "Asia/Ho_Chi_Minh",
    });
    await Promise.resolve();
    await Promise.resolve();
    expect($(".ip-bar").dataset.state).toBe("ready");
    expect($(".ip-addr").textContent).toBe("203.0.113.42");
    expect($(".ip-bar").textContent).toContain("IPv4");
    expect($(".ip-bar").textContent).toContain("🇻🇳");
    expect($(".ip-bar").textContent).toContain("Ho Chi Minh City, Ho Chi Minh, Vietnam");
    expect($(".ip-bar").textContent).toContain("Example ISP");
    expect($(".ip-bar").textContent).toContain("AS7552");
    expect($(".ip-bar").textContent).toContain("Asia/Ho_Chi_Minh");

    // Copy button writes IP address to clipboard and flips feedback state.
    let copiedText = "";
    Object.defineProperty(window.navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text) => { copiedText = text; } },
    });
    $(".ip-copy").click();
    await Promise.resolve();
    expect(copiedText).toBe("203.0.113.42");
    expect($(".ip-copy").dataset.copied).toBe("true");

    // Unavailable when ok: false or fetch rejects.
    sessionStorage.clear();
    const failed = mount({ fetchIpInfo: async () => ({ ok: false, ip: null }) });
    await Promise.resolve();
    await Promise.resolve();
    expect(failed.$(".ip-bar").dataset.state).toBe("unavailable");
    expect(failed.$(".ip-text").textContent).toBe("IP info unavailable");

    sessionStorage.clear();
    const rejected = mount({ fetchIpInfo: () => Promise.reject(new Error("offline")) });
    await Promise.resolve();
    await Promise.resolve();
    expect(rejected.$(".ip-bar").dataset.state).toBe("unavailable");
  });

  it("passes userCountry promise to engine.start and shows ping, transport pills, and warning banners", async () => {
    let listener;
    const startCalls = [];
    const engine = {
      registry: sampleRegistry(),
      plan: () => ({ categories: ["search"], services: 2 }),
      start: (o, l) => { startCalls.push(o); listener = l; return { stop() {} }; },
    };
    const html = pageHtml();
    document.documentElement.innerHTML = html.slice(html.indexOf("<head>"), html.lastIndexOf("</body>") + "</body>".length);
    mountApp(document, document.querySelector('[data-section="services"]'), {
      engine,
      splashMs: 0,
      fetchIpInfo: async () => ({ ok: true, ip: "203.0.113.9", country: "VN", city: "Hanoi" }),
    });
    expect(startCalls).toHaveLength(1);
    expect(await startCalls[0].userCountry).toBe("VN");
    await Promise.resolve();
    expect(document.querySelector(".ip-transport").hidden).toBe(true);
    expect(document.querySelector(".blocker-warn:not(.intercept-warn)").hidden).toBe(true);
    expect(document.querySelector(".intercept-warn").hidden).toBe(true);

    listener({ type: "baseline", r0: 36.4, intercepted: true, udp: "ok", altPorts: "ok", ws: "ok" });
    expect(document.querySelector(".ip-ping-val").textContent).toBe("36 ms");
    expect(document.querySelector(".ip-transport").hidden).toBe(false);
    const okPills = [...document.querySelectorAll(".ip-transport-pill")];
    expect(okPills.map((p) => [p.textContent, p.dataset.tone])).toEqual([
      ["HTTPS", "ok"],
      ["Non-443 ports OK", "ok"],
      ["UDP", "ok"],
      ["WSS OK", "ok"],
    ]);
    expect(document.querySelector(".intercept-warn").hidden).toBe(false);
    expect(document.querySelector(".intercept-warn").textContent).toContain("captive portal");

    listener({ type: "baseline", r0: 28, intercepted: false, udp: "timeout", altPorts: "fail", ws: "timeout" });
    const warnPills = [...document.querySelectorAll(".ip-transport-pill")];
    expect(warnPills.map((p) => [p.textContent, p.dataset.tone])).toEqual([
      ["HTTPS", "ok"],
      ["Non-443 ports blocked", "partial"],
      ["UDP blocked", "partial"],
      ["WSS blocked", "partial"],
    ]);

    listener({
      type: "service",
      service: "google",
      category: "search",
      planes: [{ plane: "web", host: "www.google.com", outcome: "fail", t_ms: 2, hint: "client_blocked" }],
      verdict: { verdict: "blocked", reason: "blocked_here", excluded: false, confidence: "high" },
    });
    expect(document.querySelector(".blocker-warn:not(.intercept-warn)").hidden).toBe(false);
    expect(document.querySelector(".blocker-warn:not(.intercept-warn)").textContent).toContain("ad blocker");
  });

  it("switches language mid run without losing results", async () => {
    const { timers, $ } = mount({ fetchIpInfo: async () => ({ ok: false }) });
    timers.flush();
    await Promise.resolve();
    await Promise.resolve();
    const card = $('.cat-card[data-cat="games"]');
    await setLang("vi");
    expect(card.querySelector(".cat-name").textContent).toBe("Game");
    expect(card.querySelector(".badge").textContent).toBe("Phần lớn bị chặn");
    expect($(".summary-line").textContent).toMatch(/^\d+ trên \d+ dịch vụ truy cập được, \d+ bị chặn$/);
    expect($(".ip-text").textContent).toBe("Không lấy được thông tin IP");
    expect($('.cat-card[data-cat="games"]')).toBe(card);
    await setLang("en");
    expect(card.querySelector(".cat-name").textContent).toBe("Games");
    expect($(".ip-text").textContent).toBe("IP info unavailable");
  });

  it("shows a demo line only for the demo engine", () => {
    const plain = mount();
    expect(plain.$("[data-demo]")).toBeNull();
    const demo = mount({ demo: true });
    expect(demo.$("[data-demo]").textContent).toContain("Demo data");
  });

  it("shows connected labels without .cat-few on cards, updates on service events, and hides the grid when offline", () => {
    let listener;
    const engine = {
      registry: sampleRegistry(),
      plan: () => ({ categories: ["search"], services: 2 }),
      start: (o, l) => { listener = l; return { stop() {} }; },
    };
    const html = pageHtml();
    document.documentElement.innerHTML = html.slice(html.indexOf("<head>"), html.lastIndexOf("</body>") + "</body>".length);
    const app = mountApp(document, document.querySelector('[data-section="services"]'), { engine });
    listener({ type: "category", state: { id: "search", n: 4, k: 0, lo: 0.01, hi: 0.45, label: "mostly_open", confidence: "low", done: true } });
    const card = document.querySelector('.cat-card[data-cat="search"]');
    expect(card.dataset.label).toBe("all_connected");
    expect(card.dataset.tone).toBe("ok");
    expect(card.querySelector(".badge").textContent).toBe("Connected");
    expect(card.querySelector(".cat-count").textContent).toBe("4/4 connected");
    expect(card.querySelector(".band").getAttribute("aria-label")).toBe("100% connected");
    expect(card.querySelector(".cat-few")).toBeNull();

    listener({
      type: "service",
      service: "google",
      category: "search",
      planes: [],
      verdict: { verdict: "ok", reason: "reachable", excluded: false, confidence: "high" },
    });
    listener({
      type: "service",
      service: "bing",
      category: "search",
      planes: [],
      verdict: { verdict: "blocked", reason: "blocked_here", excluded: false, confidence: "high" },
    });
    expect(card.dataset.label).toBe("partial_connected");
    expect(card.dataset.tone).toBe("partial");
    expect(card.querySelector(".badge").textContent).toBe("Partial");
    expect(card.querySelector(".cat-count").textContent).toBe("1/2 connected");
    expect(card.querySelector(".band").style.getPropertyValue("--hi")).toBe("50%");

    app.openCategory("search");
    expect(app.panel.querySelector(".panel-sub .badge").textContent).toBe("Partial");
    expect(app.panel.querySelector(".panel-sub .cat-count").textContent).toBe("1/2 connected");

    listener({
      type: "service",
      service: "custom:example.com",
      category: "custom",
      planes: [],
      verdict: { verdict: "ok", reason: "reachable", excluded: false, confidence: "high" },
    });
    expect(document.querySelector('.cat-card[data-cat="custom"]')).toBeNull();

    listener({ type: "end", stopped: false, offline: true });
    expect(document.querySelector(".summary-line").textContent).toContain("No connection");
    expect(document.querySelector(".cat-grid").hidden).toBe(true);
  });

  it("caches a completed run and restores it immediately on the next mount without calling engine.start", async () => {
    let resolveIp;
    const ipPromise = new Promise((resolve) => { resolveIp = resolve; });
    const first = mount({ fetchIpInfo: () => ipPromise, splashMs: 2800 });
    first.timers.flush();
    // Saved immediately when run ends, before IP resolves.
    const savedBeforeIp = JSON.parse(sessionStorage.getItem(RUN_CACHE_KEY));
    expect(savedBeforeIp.v).toBe(1);
    expect(savedBeforeIp.ipInfo).toBeNull();
    const summaryBefore = first.$(".summary-line").textContent;

    // Re-saved once IP resolves after the run ended.
    resolveIp({
      ok: true, ip: "203.0.113.55", type: "IPv4", country: "VN", city: "Da Nang", asn: "7552", org: "Test ISP",
    });
    await Promise.resolve();
    await Promise.resolve();
    const savedAfterIp = JSON.parse(sessionStorage.getItem(RUN_CACHE_KEY));
    expect(savedAfterIp.ipInfo.ip).toBe("203.0.113.55");

    // Second mount restores from cache with no engine.start call and hidden splash.
    document.documentElement.setAttribute("data-cached-run", "");
    const html = pageHtml();
    document.documentElement.innerHTML = html.slice(html.indexOf("<head>"), html.lastIndexOf("</body>") + "</body>".length);
    const startCalls = [];
    const engine = {
      registry: sampleRegistry(),
      plan: () => createFakeEngine({ timers: manualTimers(), now: () => 0 }).plan({ mode: "full" }),
      start: (...args) => { startCalls.push(args); return { stop() {} }; },
    };
    const fetchIpInfo = vi.fn(async () => ({ ok: false }));
    const restored = mountApp(document, document.querySelector('[data-section="services"]'), {
      engine,
      fetchIpInfo,
      splashMs: 2800,
    });
    expect(startCalls).toHaveLength(0);
    expect(fetchIpInfo).not.toHaveBeenCalled();
    expect(document.querySelector("#splash").hidden).toBe(true);
    expect(document.querySelector("#splash").classList.contains("splash-out")).toBe(true);
    expect(document.querySelector(".results").dataset.phase).toBe("done");
    expect(document.querySelector(".summary-line").textContent).toBe(summaryBefore);
    expect(document.querySelector(".summary-actions .btn.primary").hidden).toBe(false);
    expect(document.querySelector(".ip-addr").textContent).toBe("203.0.113.55");
    expect(restored.results().checked).toBe(sampleRegistry().services.length);

    // Clicking Check again clears the cache key and starts a fresh run.
    document.querySelector(".summary-actions .btn.primary").click();
    expect(sessionStorage.getItem(RUN_CACHE_KEY)).toBeNull();
    expect(startCalls).toHaveLength(1);
    expect(restored.results().ended).toBe(false);
  });

  it("refreshes IP on restore when cached snapshot has no ipInfo", async () => {
    const first = mount();
    first.timers.flush();
    expect(JSON.parse(sessionStorage.getItem(RUN_CACHE_KEY)).ipInfo).toBeNull();

    const startSpy = vi.fn(() => ({ stop() {} }));
    const engine = {
      registry: sampleRegistry(),
      plan: () => createFakeEngine({ timers: manualTimers(), now: () => 0 }).plan({ mode: "full" }),
      start: startSpy,
    };
    const fetchIpInfo = vi.fn(async () => ({ ok: true, ip: "203.0.113.88", country: "US", city: "Austin" }));
    const html = pageHtml();
    document.documentElement.innerHTML = html.slice(html.indexOf("<head>"), html.lastIndexOf("</body>") + "</body>".length);
    mountApp(document, document.querySelector('[data-section="services"]'), { engine, fetchIpInfo });
    expect(startSpy).not.toHaveBeenCalled();
    expect(fetchIpInfo).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    expect(document.querySelector(".ip-addr").textContent).toBe("203.0.113.88");
    expect(JSON.parse(sessionStorage.getItem(RUN_CACHE_KEY)).ipInfo.ip).toBe("203.0.113.88");
  });

  it("does not cache or restore stopped runs, offline runs, wrong scope, or reload navigations", () => {
    // Stopped run is not cached.
    const stopped = mount({ splashMs: 0 });
    stopped.timers.step(4);
    stopped.$(".summary-actions .btn:not(.primary)").click();
    expect(stopped.app.results().stopped).toBe(true);
    expect(sessionStorage.getItem(RUN_CACHE_KEY)).toBeNull();

    // Offline run is not cached.
    let listener;
    const offlineEngine = {
      registry: sampleRegistry(),
      plan: () => ({ categories: ["search"], services: 1 }),
      start: (o, l) => { listener = l; return { stop() {} }; },
    };
    const html = pageHtml();
    document.documentElement.innerHTML = html.slice(html.indexOf("<head>"), html.lastIndexOf("</body>") + "</body>".length);
    mountApp(document, document.querySelector('[data-section="services"]'), { engine: offlineEngine });
    listener({ type: "end", stopped: false, offline: true });
    expect(sessionStorage.getItem(RUN_CACHE_KEY)).toBeNull();

    // Complete a normal run, then verify wrong scope clears data-cached-run and starts fresh.
    const done = mount();
    done.timers.flush();
    expect(sessionStorage.getItem(RUN_CACHE_KEY)).not.toBeNull();

    document.documentElement.setAttribute("data-cached-run", "");
    const demoRun = mount({ demo: true });
    expect(document.documentElement.hasAttribute("data-cached-run")).toBe(false);
    expect(demoRun.app.results().ended).toBe(false);
    expect(demoRun.$("#splash").hidden).toBe(false);

    // Reload navigation bypasses cache and removes data-cached-run.
    const origGetEntries = window.performance.getEntriesByType;
    window.performance.getEntriesByType = () => [{ type: "reload" }];
    try {
      document.documentElement.setAttribute("data-cached-run", "");
      const reloaded = mount();
      expect(document.documentElement.hasAttribute("data-cached-run")).toBe(false);
      expect(reloaded.app.results().ended).toBe(false);
      expect(reloaded.$("#splash").hidden).toBe(false);
    } finally {
      window.performance.getEntriesByType = origGetEntries;
    }
  });
});
