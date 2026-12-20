# Progress

## Phase 0: done

- Repo skeleton: three pages, theme, header, footer, tab bar, Google tag module, CSP, PR and build workflows.
- Languages: 8 listed, en and vi shipped. Logical CSS, so right to left works.
- Spikes S1 to S14 recorded in [SPIKES.md](SPIKES.md). Open: S4 needs a user check, S13 a real phone. S12 is measured by the first build-icons run (phase 2).

## Phase 1: done

- Probe engine, baseline, DoH chain, scheduler, verdicts, registry (181 services) and the check page.
- The page runs the real engine. `?demo` plays back made up results, marked "Demo data".
- Network simulation tests: all open, blocked categories, silent drop, public DNS blocked, offline.
- Open: VNeID login host not verified (reports unknown). No runner snapshot yet. Small categories get a low confidence label.

## Phase 2: done

- Probe accuracy overhaul: clean `cache: "no-store"` HTTPS probes without `?r=`, fallback retry chain (`/favicon.ico` -> `/robots.txt` -> `/`), and client-side adblocker/tracking-protection detection (`client_blocked` hint + UI notice).
- Registry verification: 283/292 hosts live-verified (`sample_ok: true`), fixed CORP/dead/private-CA hosts (`gmail`, `huggingface`, `signal`, `grok`, `mistral`, `ea`, `minecraft`, `coingecko`, `bybit`, `stackoverflow`, `npm`, `anydesk`, `screenconnect`, `acm`, `wiley`, `nordvpn`, `udemy`), and removed `unverified` flag from VNeID login.
- Service icons: 174/181 official icons bundled under `public/icons/` and wired in `build_registry.py` + UI with monogram fallback.
- Check page UX: auto-starts full check on page load, removed manual custom host input, and added current public IP / location / ISP strip (`src/engine/ipinfo.js`).
- CI quota: dropped Playwright E2E from PR tests (fast unit + build + Python tools check ~23s); full E2E runs locally and on manual `workflow_dispatch` deploys.

## Phase 3: done

- Interactive ambient background: replaced CSS orb layer with a mouse-reactive HTML5 constellation canvas (`src/bg.js`) visible beneath all Liquid Glass surfaces in light and dark modes.
- Prominent Loading Stage: added a centered Liquid Glass card with an animated working-person desk SVG (`src/ui/app.js`), live progress bar, "View live results" toggle, and Stop control while probes run in the background.
- Navigation & info pages: compacted the desktop floating navbar, replaced the check page lead with compact hero highlight chips, and shipped full bilingual `how.html` and `about.html` content pages.
- Responsive category modal: upgraded desktop category dialogs to centered Liquid Glass modals with an `auto-fill` multi-column tile grid (1 column on phones, 2 on tablets, 3 on PC) while preserving the mobile bottom sheet layout.
- Diagnostics & publishing hardening: rich `ipwho.is` IP metadata card, adblocker-safe `client_blocked` verdict, RFC 6761 `.invalid` captive-portal canary, `verify:live` script, icon contrast fixes, and registry/icon publish checks in `build-site.yml`.

## Phase 4 (Waves 7 & 8): done

- Registry & engine accuracy: expanded to 187 services (including Douyin and high-risk additions), added AI region-refusal detection (`blocked_regions` + `userCountry` wiring), UDP/STUN transport detection (`HTTPS` and `UDP` status pills in the connection bar), faster parallel probes, and stronger uBlock/ad-blocker detection.
- Full-screen splash loading page: static `#splash` overlay on the check page (`src/shell.js`) with an animated working-person desk SVG, rotating natural loading phrases, progress bar, and subtle Skip (`Open now`) button while checks start immediately underneath.
- Always-interactive desktop canvas & mobile 60fps perf: desktop canvas stays mouse-reactive even with OS `prefers-reduced-motion` (calm `0.25x` ambient drift, boosted spotlight/link contrast), pauses while any `<dialog open>` is visible, and renders one static frame on coarse-pointer/mobile screens; mobile bottom sheets disable `backdrop-filter`, add CSS containment, and throttle drag-to-close with `requestAnimationFrame` gated on `scrollTop <= 0`.

## Phase 5 (Docs & social preview): done

- Build-time SEO and social preview cards (`tools/og/plugin.js` + bundled Inter OFL fonts): per-page 1200 × 630 PNG cards (`dist/og/index.png`, `how.png`, `about.png`), Open Graph, Twitter Card, canonical, `image_src`, JSON-LD `WebApplication`, `robots.txt` and `sitemap.xml`, keeping CSP intact.
- Neutralised `src/gtag.js` comments and `test/unit/gtag.test.js` wording while keeping the shared measurement ID and privacy-safe `TAG_CONFIG`.
- Rewrote `README.md` with badges, live links, preview card, features, usage, check overview, development commands, project layout, and adding-a-service guide.
- Added unit tests in `test/unit/og.test.js` covering head tags, build output PNG dimensions, CSP, `robots.txt` and `sitemap.xml`.

## Next week

- User checks: S4 VPN, S13 on a real phone, S14 GA Realtime.

Tests: unit tests (`npm test`), smoke end to end tests (`npm run test:e2e`), Python tools (`pytest tools/tests`).
