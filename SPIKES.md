# Spikes

Phase 0 checks from the plan. Evidence is in each spike's file under `spikes/`.

| ID | Question | Status | Result | Details |
|---|---|---|---|---|
| S1 | Does a `no-cors` fetch to a blocked host fail after a different time than an open one? | partial | Only three bands: fast fail, DNS timeout, silent drop. Timeout sits above the DNS timeout | [S1-S2-S6-S7](spikes/S1-S2-S6-S7.md) |
| S2 | Is `http://` from an HTTPS page blocked as mixed content? | pass | Blocked in every engine, so no port 80 probes | [S1-S2-S6-S7](spikes/S1-S2-S6-S7.md) |
| S3 | Which AI endpoints return readable CORS, also on errors? | partial | OpenAI and Gemini readable. Anthropic only with its browser header, still needs a real browser check | [S3-S4-S5-S10](spikes/S3-S4-S5-S10-doh.md) |
| S4 | Do keyless OpenAI and Gemini requests return the region error before the auth error? | user check needed | Needs a run from an unsupported country | [S3-S4-S5-S10](spikes/S3-S4-S5-S10-doh.md) |
| S5 | Is there a lasting IP-to-country source that allows CORS? | pass | Cloudflare trace and meta, DB-IP | [S3-S4-S5-S10](spikes/S3-S4-S5-S10-doh.md) |
| S6 | Is Resource Timing `duration` reliable for throughput, and does `Range` work with `no-cors`? | fail | No entry in Chromium and `Range` is dropped. Speed needs a CORS-readable body | [S1-S2-S6-S7](spikes/S1-S2-S6-S7.md) |
| S7 | Does `https://<IP>/` fail fast when the IP is open and slowly when it is dropped? | pass | Fast fail when the IP answers, timeout when dropped | [S1-S2-S6-S7](spikes/S1-S2-S6-S7.md) |
| S8 | v2fly licence and coverage for games, social networks and Vietnamese domains | partial | MIT. 146 of 181 services found, Vietnamese services need a hand list | [S8-S9-S11-S12](spikes/S8-S9-S11-S12.md) |
| S9 | Exact rule for GitHub disabling scheduled workflows in inactive public repos | pass | 60 days without activity. Data commits keep the repo active | [S8-S9-S11-S12](spikes/S8-S9-S11-S12.md) |
| S10 | Are YouTube and Steam discovery endpoints readable from the browser? | fail | None readable at runtime. Sample hosts come from build time | [S3-S4-S5-S10](spikes/S3-S4-S5-S10-doh.md) |
| S11 | Can Cloudflare Radar country rankings be fetched as data, and on what terms? | partial | No country data without copying by hand. CC BY-NC | [S8-S9-S11-S12](spikes/S8-S9-S11-S12.md) |
| S12 | Share of services with an official icon from their homepage (target 85%) | phase 2 (first build-icons run) | Not measured, homepages unreachable from the build container | [S8-S9-S11-S12](spikes/S8-S9-S11-S12.md) |
| S13 | Liquid Glass scroll performance on mid-range phones | partial | 60 fps in Chromium with glass on bars only. Real phone still open | [S13-S14](spikes/S13-S14.md) |
| S14 | Does the Google tag load under the planned CSP, with signals off? | pass | No CSP violation in three engines. GA4 Realtime check waits for the live site | [S13-S14](spikes/S13-S14.md) |
