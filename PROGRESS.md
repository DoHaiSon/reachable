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

## Next week

- User checks: S4 VPN, S13 on a real phone, S14 GA Realtime.

Tests: unit tests (`npm test`), smoke end to end tests (`npm run test:e2e`), Python tools (`pytest tools/tests`).
