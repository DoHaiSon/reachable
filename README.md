<p align="center">
  <img src="public/favicon.svg" width="80" height="80" alt="Reachable logo">
</p>

<h1 align="center">Reachable</h1>

<p align="center">
  Check which services your network lets through, right in your browser.<br>
  <a href="https://dohaison.github.io/reachable/"><b>Open Reachable</b></a> ·
  <a href="https://dohaison.github.io/reachable/how.html">How it works</a> ·
  <a href="https://dohaison.github.io/reachable/about.html">About</a> ·
  <a href="DISCLAIMER.md">Disclaimer</a>
</p>

<p align="center">
  <a href="https://github.com/DoHaiSon/reachable/actions/workflows/build-site.yml"><img alt="Build and deploy" src="https://img.shields.io/github/actions/workflow/status/DoHaiSon/reachable/build-site.yml?branch=master&style=flat-square&label=deploy"></a>
  <a href="https://dohaison.github.io/reachable/"><img alt="Live" src="https://img.shields.io/badge/site-live-059669?style=flat-square"></a>
  <a href="LICENSE"><img alt="License: GPL v3" src="https://img.shields.io/badge/license-GPLv3-blue?style=flat-square"></a>
</p>

<p align="center">
  <img src="https://dohaison.github.io/reachable/og/index.png" alt="Reachable: check which services your network lets through" width="600">
</p>

## How it works

<p align="center">
  <img src="docs/assets/how-pipeline.svg" alt="Reachable probe pipeline: browser to baseline canary, 187 services, and DoH plus region policy to smart verdict" width="720">
</p>

<p align="center">
  <img src="docs/assets/probe-steps.svg" alt="Three probe stages: 01 Baseline and Canary, 02 Parallel Browser Probes, 03 Ad-Blocker and Region Guard" width="720">
</p>

<p align="center">
  Open <a href="https://dohaison.github.io/reachable/">Reachable</a> and it starts checking automatically (add <code>?demo</code> to view sample results). Results are a guide based on what your browser can reach, not final proof.
</p>

## Privacy

<p align="center">
  <img src="docs/assets/privacy-sandbox.svg" alt="Local browser sandbox with no backend server, 0 uploads, and GPL-3.0 license" width="720">
</p>

<p align="center">
  Static site on GitHub Pages with no backend, no account, and no logs, and results stay on your device. Probed services and your network admin still see requests from your IP address.
</p>

## Features

- 🌐 **187 services · 18 categories** with 180 bundled icons
- 🔒 **Runs in your browser** — no backend, no account, and no saved logs
- 🛡️ **Ad-blocker aware** — tells browser extensions apart from network blocks
- 🌍 **Region check for AI apps** — separates country restrictions from blocks for OpenAI, Gemini, and Claude
- 📡 **Connection overview** — shows your public network details and connectivity status
- 🚧 **Network redirect check** — helps spot Wi-Fi sign-in pages and intercepted connections
- 🗣️ **English & Vietnamese** — switch languages anytime without reloading
- 🌗 **Light & dark themes** — follows System, Light, or Dark mode

## Develop

```sh
npm ci
npm run dev                        # site at http://localhost:5173/reachable/
npm test                           # unit tests (Vitest)
npm run build                      # build dist/ with OG images, robots.txt and sitemap.xml
npx playwright install chromium
npm run test:e2e                   # browser smoke tests on dist/
npm run verify:live                # live + simulated accuracy checks against dist/
```

Python registry and icon tools (PyYAML required for `build_registry.py`):

```sh
python3 tools/build_registry.py            # rebuild public/registry/registry.json
python3 tools/build_registry.py --check    # verify registry.json matches services.yaml
python3 tools/fetch_icons.py --registry registry/services.yaml --report report.json --save public/icons
pytest tools/tests                         # Python tool tests
```

`npm run build` outputs to `dist/`, including 1200 × 630 share cards in `dist/og/`, `robots.txt`, and `sitemap.xml` via [tools/og/plugin.js](tools/og/plugin.js).

## Project layout

```
index.html  how.html  about.html   the three pages
docs/assets/    animated SVG diagrams embedded in README.md
src/
  engine/       probe engine, baseline/canary, DoH, region refusal, scheduler, verdicts, IP info
  ui/           check page UI, category modal, styles, sample registry and demo playback
  i18n/         English and Vietnamese dictionaries
  bg.js  gtag.js  page.js  pages-content.js  shell.js  theme.js
public/         favicon.svg, theme.js, icons/ (180 icons), registry/registry.json
registry/       services.yaml source of truth
tools/          build_registry.py, fetch_icons.py, verify_live.mjs, og/, tests/
test/           unit/, e2e/, fixtures/
spikes/         prototype experiments (summarised in SPIKES.md)
.github/        PR checks (pr-tests.yml) and Pages deploy (build-site.yml)
```

## Licence and disclaimer

Copyright (C) 2026 [Do Hai Son](https://dohaison.github.io/). Free software under the [GNU GPL v3 or later](LICENSE). Results are a guide, not proof. Service names and icons belong to their owners. See the [Disclaimer](DISCLAIMER.md).
