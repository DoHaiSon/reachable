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

## Next week

- Phase 2: verify-hosts on the runner to set sample_ok, the VNeID app login host, build-registry, icons.
- User checks: S4 VPN, S13 on a real phone, S14 GA Realtime.

Tests: unit tests (`npm test`), smoke end to end tests (`npm run test:e2e`).
