/**
 * Spike S13: scroll frame times of the glass results screen on a phone
 * sized screen (390 x 844).
 *
 * The page scrolls itself in ``requestAnimationFrame`` at a steady speed,
 * down then up, and every frame stamp is kept. Chromium runs as it is and
 * with the CPU slowed 4 and 6 times (CDP ``Emulation.setCPUThrottlingRate``),
 * WebKit runs as it is. Each case is run 3 times after one warm up run and
 * the median is kept:
 *
 * - ``fps``: frames drawn per second.
 * - ``dropped``: frames missed, from the gaps between frames.
 * - ``p95``: 95th percentile of the gap between frames in ms.
 * - ``worst``: longest gap in ms.
 *
 * Results are printed and saved in test-results/s13.
 */
import fs from "node:fs";
import path from "node:path";
import { test } from "@playwright/test";
import { serveSpikes } from "../serve.js";

const ORIGIN = "https://spike.reachable.test";
const BASE = "/spikes/";
const OUT = path.join("test-results", "s13");
const FRAME_MS = 1000 / 60;
/** Scroll speed in px per second, about a quick flick that has slowed. */
const SPEED = 1800;
/** Time of each leg (down, then up) in ms. */
const LEG_MS = 2000;
const RUNS = 3;

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });

/** Cases: query string and label. */
const CASES = [
  ["tier=0&theme=light", "tier 0 light"],
  ["tier=1&theme=light", "tier 1 light"],
  ["tier=0&theme=dark", "tier 0 dark"],
  ["tier=1&theme=dark", "tier 1 dark"],
  ["tier=1&theme=light&glass=6", "tier 1 light, 6 glass"],
  ["tier=1&theme=dark&glass=6", "tier 1 dark, 6 glass"],
  ["tier=1&theme=light&tileblur=1", "tier 1 light, blur on tiles (ruled out)"],
];

/**
 * Scroll the page in the browser and return the frame stamps.
 *
 * Parameters
 * ----------
 * page
 *     Playwright page.
 *
 * Returns
 * -------
 * Frame stamps in ms.
 */
function scrollOnce(page) {
  return page.evaluate(({ speed, legMs }) => new Promise((resolve) => {
    const scroller = document.scrollingElement;
    scroller.scrollTop = 0;
    const room = scroller.scrollHeight - innerHeight;
    const stamps = [];
    let first = 0;
    const tick = (now) => {
      if (!first) first = now;
      stamps.push(now);
      const spent = now - first;
      const distance = Math.min(room, speed * Math.min(spent, legMs) / 1000);
      const back = Math.max(0, spent - legMs) * speed / 1000;
      scroller.scrollTop = Math.max(0, distance - back);
      if (spent < legMs * 2) requestAnimationFrame(tick);
      else resolve(stamps);
    };
    requestAnimationFrame(tick);
  }), { speed: SPEED, legMs: LEG_MS });
}

/**
 * Sum up frame stamps.
 *
 * Parameters
 * ----------
 * stamps
 *     Frame stamps in ms.
 *
 * Returns
 * -------
 * ``{ fps, dropped, p95, worst }``.
 */
export function frameStats(stamps) {
  const gaps = [];
  let dropped = 0;
  for (let index = 1; index < stamps.length; index += 1) {
    const gap = stamps[index] - stamps[index - 1];
    gaps.push(gap);
    dropped += Math.max(0, Math.round(gap / FRAME_MS) - 1);
  }
  gaps.sort((a, b) => a - b);
  const seconds = (stamps[stamps.length - 1] - stamps[0]) / 1000;
  return {
    fps: Number(((stamps.length - 1) / seconds).toFixed(1)),
    dropped,
    p95: Number(gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * 0.95))].toFixed(1)),
    worst: Number(gaps[gaps.length - 1].toFixed(1)),
  };
}

/**
 * Median of each number over some runs.
 *
 * Parameters
 * ----------
 * runs
 *     Results of ``frameStats``.
 *
 * Returns
 * -------
 * One result with the median of each field.
 */
function median(runs) {
  const pick = (key) => runs.map((run) => run[key]).sort((a, b) => a - b)[Math.floor(runs.length / 2)];
  return { fps: pick("fps"), dropped: pick("dropped"), p95: pick("p95"), worst: pick("worst") };
}

for (const rate of [1, 4, 6]) {
  test(`scroll frame times, CPU x${rate}`, async ({ page, browserName }, testInfo) => {
    test.skip(rate > 1 && browserName !== "chromium", "CPU throttling is a Chromium feature.");
    test.setTimeout(240000);
    await serveSpikes(page, ORIGIN, BASE);
    if (rate > 1) {
      const client = await page.context().newCDPSession(page);
      await client.send("Emulation.setCPUThrottlingRate", { rate });
    }
    const results = {};
    for (const [query, label] of CASES) {
      await page.goto(`${ORIGIN}${BASE}glass/?${query}`);
      await page.waitForSelector("html[data-ready='1']");
      await page.waitForTimeout(500);
      await scrollOnce(page);
      const runs = [];
      for (let run = 0; run < RUNS; run += 1) runs.push(frameStats(await scrollOnce(page)));
      results[label] = median(runs);
    }
    const name = `${testInfo.project.name}-x${rate}`;
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(results, null, 2));
    for (const [label, value] of Object.entries(results)) {
      console.log(`s13 ${name} | ${label} | fps ${value.fps} | dropped ${value.dropped} | p95 ${value.p95} | worst ${value.worst}`);
    }
  });
}
