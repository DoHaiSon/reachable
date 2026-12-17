// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderShell } from "../../../src/shell.js";
import { setLang } from "../../../src/i18n/index.js";
import { createFakeEngine } from "../../../src/ui/fake-engine.js";
import { mountApp } from "../../../src/ui/app.js";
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
    await setLang("en");
  });

  it("draws the start controls statically, disabled until wired", () => {
    const html = pageHtml();
    expect(html).toContain('data-run="quick" disabled');
    expect(html).toContain('id="custom-host"');
    expect((html.match(/class="chip"/g) || []).length).toBe(18);
    expect(html).toContain('<symbol id="i-blocked"');
    const how = pageHtml("how.html");
    expect(how).not.toContain('id="home"');
    expect(how).not.toContain('class="sprite"');
  });

  it("enables the run buttons and keeps the category count", () => {
    const { $, $$ } = mount();
    expect($('[data-run="quick"]').disabled).toBe(false);
    expect($("[data-count]").textContent).toBe("18 of 18");
    $('[data-cats="none"]').click();
    expect($("[data-count]").textContent).toBe("0 of 18");
    expect($('[data-run="quick"]').disabled).toBe(true);
    expect($(".run-need").hidden).toBe(false);
    $$(".chip")[5].click();
    expect($$(".chip")[5].getAttribute("aria-pressed")).toBe("true");
    expect($('[data-run="full"]').disabled).toBe(false);
    $('[data-cats="all"]').click();
    expect($("[data-count]").textContent).toBe("18 of 18");
  });

  it("asks before running, with the service count and the IP warning", () => {
    const { app, $ } = mount();
    $('[data-run="quick"]').click();
    const dialog = app.confirmDialog;
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain("IP address");
    expect(dialog.querySelector(".confirm-count").textContent).toMatch(/about \d+ services in 18 categories/);
    expect(app.results()).toBeNull();
    dialog.querySelector(".btn:not([data-start])").click();
    expect(dialog.open).toBe(false);
    expect(app.results()).toBeNull();
  });

  it("refuses a bad host and points at the field", () => {
    const { app, $ } = mount();
    $("#custom-host").value = "not a host!";
    expect(app.confirm("quick")).toBe(false);
    expect($("#host-error").hidden).toBe(false);
    expect($("#host-error").textContent).toContain("not");
    expect($("#custom-host").getAttribute("aria-invalid")).toBe("true");
    expect(app.confirmDialog.open).toBe(false);
  });

  it("fills the grid progressively and ends with a summary sentence", () => {
    const { app, timers, $, $$ } = mount();
    $('[data-run="quick"]').click();
    app.confirmDialog.querySelector("[data-start]").click();
    expect($("#home").hidden).toBe(true);
    expect($(".results").hidden).toBe(false);
    expect($$(".cat-card")).toHaveLength(18);
    expect($$(".cat-card").every((c) => c.dataset.label === "waiting")).toBe(true);
    expect($(".summary-line").textContent).toBe("Checking your network…");
    timers.step(6);
    expect(app.results().checked).toBe(5);
    expect($(".progress-text").textContent).toMatch(/^5 of \d+ checked$/);
    expect($$(".cat-card").some((c) => c.dataset.label === "checking")).toBe(true);
    timers.flush();
    const games = $('.cat-card[data-cat="games"]');
    expect(games.dataset.label).toBe("mostly_blocked");
    expect(games.querySelector(".badge").textContent).toBe("Mostly blocked");
    expect(games.querySelector(".band").getAttribute("aria-label")).toMatch(/^Blocked share \d+% to \d+%$/);
    expect(games.querySelector(".cat-count").textContent).toBe("4 of 4 blocked");
    expect($(".summary-line").textContent).toMatch(/^This network blocks .*Games.* and lets .* through\.$/);
    expect($(".summary-actions .btn.primary").hidden).toBe(false);
  });

  it("opens a category with tiles that link to the homepage, and details per part", () => {
    const { app, timers } = mount();
    app.start("quick");
    timers.flush();
    app.openCategory("social");
    const panel = app.panel;
    expect(panel.open).toBe(true);
    expect(panel.querySelector(".sheet-title").textContent).toBe("Social");
    const fb = panel.querySelector('.tile[data-service="facebook"] .tile-link');
    expect(fb.getAttribute("href")).toBe("https://www.facebook.com/");
    expect(fb.getAttribute("target")).toBe("_blank");
    expect(fb.getAttribute("rel")).toBe("noopener noreferrer");
    expect(fb.getAttribute("aria-label")).toBe("Facebook, Blocked, opens in a new tab");
    // Quick runs test one service per owner, so Instagram waits for a full run.
    expect(panel.querySelector('.tile[data-service="instagram"] .badge').textContent).toBe("Not checked");
    expect(panel.querySelector('.tile[data-service="instagram"] .tile-info')).toBeNull();
    expect(panel.querySelector(".panel-note")).not.toBeNull();
    panel.querySelector('.tile[data-service="facebook"] .tile-info').click();
    expect(panel.querySelector(".sheet-title").textContent).toBe("Facebook");
    expect(panel.querySelector(".sheet-back").hidden).toBe(false);
    expect(panel.querySelector(".reason").textContent).toBe("No part answered here, but it works from elsewhere");
    const parts = [...panel.querySelectorAll(".plane-name")].map((n) => n.textContent);
    expect(parts).toEqual(["Website", "Sign in"]);
    expect(panel.querySelector(".plane .badge").textContent).toMatch(/^Failed after \d+ ms$/);
    panel.querySelector(".sheet-back").click();
    expect(panel.querySelector(".sheet-title").textContent).toBe("Social");
  });

  it("opens details with the i key on a focused tile", () => {
    const { app, timers } = mount();
    app.start("full");
    timers.flush();
    app.openCategory("ai");
    const link = app.panel.querySelector('.tile[data-service="chatgpt"] .tile-link');
    link.focus();
    link.dispatchEvent(new KeyboardEvent("keydown", { key: "i", bubbles: true }));
    expect(app.panel.querySelector(".sheet-title").textContent).toBe("ChatGPT");
    expect(app.panel.querySelector(".panel-sub .badge").textContent).toBe("Provider refuses this region");
  });

  it("shows custom hosts in their own box", () => {
    const { app, timers, $ } = mount();
    $('[data-cats="none"]').click();
    $("#custom-host").value = "relay.example.com";
    $("#custom-host").dispatchEvent(new Event("input"));
    expect($('[data-run="quick"]').disabled).toBe(false);
    expect(app.confirm("quick")).toBe(true);
    app.confirmDialog.querySelector("[data-start]").click();
    timers.flush();
    expect($(".custom").hidden).toBe(false);
    const link = $('.custom .tile[data-service="custom:relay.example.com"] .tile-link');
    expect(link.getAttribute("href")).toBe("https://relay.example.com/");
  });

  it("stops a run and offers a new one", () => {
    const { app, timers, $ } = mount();
    app.start("full");
    timers.step(4);
    $(".summary-actions .btn:not(.primary)").click();
    expect(app.results().stopped).toBe(true);
    expect($(".stopped-note").hidden).toBe(false);
    $(".summary-actions .btn.primary").click();
    expect($("#home").hidden).toBe(false);
    expect($(".results").hidden).toBe(true);
  });

  it("switches language mid run without losing results", async () => {
    const { app, timers, $ } = mount();
    app.start("quick");
    timers.flush();
    const card = $('.cat-card[data-cat="games"]');
    await setLang("vi");
    expect(card.querySelector(".cat-name").textContent).toBe("Game");
    expect(card.querySelector(".badge").textContent).toBe("Chủ yếu bị chặn");
    expect($(".summary-line").textContent).toMatch(/^Mạng này chặn .* và cho qua .*\.$/);
    expect($('.cat-card[data-cat="games"]')).toBe(card);
    await setLang("en");
    expect(card.querySelector(".cat-name").textContent).toBe("Games");
  });

  it("shows a demo line only for the demo engine", () => {
    const plain = mount();
    plain.app.start("quick");
    expect(plain.$("[data-demo]")).toBeNull();
    const demo = mount({ demo: true });
    demo.app.start("quick");
    expect(demo.$("[data-demo]").textContent).toContain("Demo data");
  });

  it("notes few services on a low confidence card and hides the grid when offline", () => {
    const { app, $ } = mount();
    const engine = { registry: sampleRegistry(), plan: () => ({ categories: ["search"], services: 1 }), start: (o, l) => { app.listener = l; return { stop() {} }; } };
    document.querySelector('[data-section="services"]').replaceChildren();
    const app2 = mountApp(document, document.querySelector('[data-section="services"]'), { engine });
    app2.start("quick");
    app.listener({ type: "category", state: { id: "search", n: 4, k: 0, lo: 0.01, hi: 0.45, label: "mostly_open", confidence: "low", done: true } });
    expect($('.cat-card[data-cat="search"] .cat-few').textContent).toBe("Few services");
    app.listener({ type: "end", stopped: false, offline: true });
    expect($(".summary-line").textContent).toContain("No connection");
    expect([...document.querySelectorAll(".cat-grid")].at(-1).hidden).toBe(true);
  });
});
