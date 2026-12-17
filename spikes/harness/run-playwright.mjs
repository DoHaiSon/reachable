/**
 * Run the lab page in Playwright chromium, firefox and webkit at the same
 * time, then time page.route() aborts for comparison with real failures.
 * Needs setup-net.sh up and server.mjs running. Usage: node run-playwright.mjs
 */
import { chromium, firefox, webkit } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RESULTS = path.join(HERE, 'results');
const N = process.env.N || '8';
const ROUTE_CODES = ['failed', 'aborted', 'connectionrefused', 'connectionreset', 'connectionclosed',
  'timedout', 'namenotresolved', 'addressunreachable', 'internetdisconnected'];

/**
 * Open a browser context that trusts the lab CA where it can. Firefox gets
 * a fresh profile with the CA added by certutil, chromium reads the user
 * NSS store and webkit the system store (both set up beforehand).
 *
 * Parameters
 * ----------
 * name
 *     'chromium', 'firefox' or 'webkit'.
 * ignoreTls
 *     True to skip certificate checks (fallback when trust fails).
 *
 * Returns
 * -------
 * A promise of a Playwright browser context.
 */
async function openContext(name, ignoreTls) {
  const opts = { ignoreHTTPSErrors: ignoreTls };
  if (name === 'firefox') {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-lab-'));
    execFileSync('certutil', ['-N', '-d', `sql:${profile}`, '--empty-password']);
    execFileSync('certutil', ['-A', '-d', `sql:${profile}`, '-n', 'reachable-lab', '-t', 'C,,',
      '-i', path.join(HERE, 'certs', 'ca.crt')]);
    return firefox.launchPersistentContext(profile, opts);
  }
  const browser = await (name === 'chromium' ? chromium : webkit).launch();
  return browser.newContext(opts);
}

/**
 * Check that a context can load the lab page over trusted https.
 *
 * Parameters
 * ----------
 * ctx
 *     The browser context.
 *
 * Returns
 * -------
 * A promise of true when the lab origin loads without a certificate error.
 */
async function trusts(ctx) {
  const page = await ctx.newPage();
  try {
    await page.goto('https://lab.test:8443/ok', { timeout: 10000 });
    return true;
  } catch (err) {
    console.log(`trust check failed: ${err.message.split('\n')[0]}`);
    return false;
  } finally {
    await page.close();
  }
}

/**
 * Time page.route() aborts with each error code inside the lab page.
 *
 * Parameters
 * ----------
 * page
 *     A page already on the lab origin.
 *
 * Returns
 * -------
 * A promise of per-code fetch time and error name.
 */
async function routeAborts(page) {
  const out = {};
  for (const code of ROUTE_CODES) {
    await page.route('https://routed.test/**', (route) => route.abort(code));
    out[code] = await page.evaluate(async () => {
      const t0 = performance.now();
      try {
        await fetch(`https://routed.test/x?r=${Math.random()}`, { mode: 'no-cors', cache: 'no-store' });
        return { outcome: 'ok', t_ms: Math.round(performance.now() - t0) };
      } catch (err) {
        return { outcome: 'fail', t_ms: Math.round((performance.now() - t0) * 10) / 10, error: err.name };
      }
    });
    await page.unroute('https://routed.test/**');
  }
  return out;
}

/**
 * Run the full lab in one engine and save the route() results.
 *
 * Parameters
 * ----------
 * name
 *     'chromium', 'firefox' or 'webkit'.
 */
async function runEngine(name) {
  let ctx = await openContext(name, false);
  let engine = `pw-${name}`;
  if (!(await trusts(ctx))) {
    await ctx.close();
    ctx = await openContext(name, true);
    engine += '-ignoretls'; // certificate results of this run are not valid
  }
  const page = await ctx.newPage();
  await page.goto(`https://lab.test:8443/lab.html?engine=${engine}&n=${N}`);
  await page.waitForFunction(() => document.title === 'DONE' || document.getElementById('state').textContent.startsWith('error'),
    null, { timeout: 15 * 60 * 1000, polling: 1000 });
  const route = await routeAborts(page);
  fs.mkdirSync(RESULTS, { recursive: true });
  fs.writeFileSync(path.join(RESULTS, `${engine}-route.json`), JSON.stringify(route, null, 1));
  console.log(`${engine} done`);
  await ctx.close();
}

const results = await Promise.allSettled(['chromium', 'firefox', 'webkit'].map(runEngine));
results.forEach((r, i) => { if (r.status === 'rejected') console.log(`engine ${i} failed: ${r.reason}`); });
process.exit(0);
