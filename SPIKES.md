# Spikes

Phase 0 checks from the plan. Each spike records pass or fail with evidence in its own file under `spikes/`.

| ID | Question | Status | Details |
|---|---|---|---|
| S1 | Does a `no-cors` fetch to a blocked host fail after a different time than an open one (Chrome, Firefox, Safari)? | pending | [spikes/S1-S2-S6-S7.md](spikes/S1-S2-S6-S7.md) |
| S2 | Is `http://` from an HTTPS page blocked as mixed content? | pending | [spikes/S1-S2-S6-S7.md](spikes/S1-S2-S6-S7.md) |
| S3 | Which endpoints (OpenAI, Gemini, Anthropic, fast.com) return readable CORS, also on errors? | pending | [spikes/S3-S4-S5-S10-doh.md](spikes/S3-S4-S5-S10-doh.md) |
| S4 | Do keyless OpenAI and Gemini requests return the region error before the auth error? | pending | [spikes/S3-S4-S5-S10-doh.md](spikes/S3-S4-S5-S10-doh.md) |
| S5 | Is there a lasting IP-to-country source that allows CORS? | pending | [spikes/S3-S4-S5-S10-doh.md](spikes/S3-S4-S5-S10-doh.md) |
| S6 | Is Resource Timing `duration` reliable for throughput, and does `Range` work with `no-cors`? | pending | [spikes/S1-S2-S6-S7.md](spikes/S1-S2-S6-S7.md) |
| S7 | Does `https://<IP>/` fail fast when the IP is open and slowly when it is dropped? | pending | [spikes/S1-S2-S6-S7.md](spikes/S1-S2-S6-S7.md) |
| S8 | v2fly licence and coverage for games, social networks and Vietnamese domains | pending | [spikes/S8-S9-S11-S12.md](spikes/S8-S9-S11-S12.md) |
| S9 | Exact rule for GitHub disabling scheduled workflows in inactive public repos | pending | [spikes/S8-S9-S11-S12.md](spikes/S8-S9-S11-S12.md) |
| S10 | Are YouTube and Steam discovery endpoints public and readable from the browser? | pending | [spikes/S3-S4-S5-S10-doh.md](spikes/S3-S4-S5-S10-doh.md) |
| S11 | Can Cloudflare Radar country rankings be fetched as data, and on what terms? | pending | [spikes/S8-S9-S11-S12.md](spikes/S8-S9-S11-S12.md) |
| S12 | Share of services with an official icon from their homepage (target 85%) | pending | [spikes/S8-S9-S11-S12.md](spikes/S8-S9-S11-S12.md) |
| S13 | Liquid Glass scroll performance with 18 categories and 181 tiles on mid-range phones | pending | [spikes/S13-S14.md](spikes/S13-S14.md) |
| S14 | Does the Google tag load under the planned CSP, with signals off? | pending | [spikes/S13-S14.md](spikes/S13-S14.md) |
