# Spikes S3, S4, S5, S10 and DoH

Tested 2026-12-17. Two vantage points:

- **Browser**: headless Chrome 158 (US, Google Cloud IP), page served from `https://raw.githack.com`, `fetch` with `mode: 'cors'`, no credentials. Page: `tools/spikes/browser-check.html`.
- **Server**: `tools/spikes/check_endpoints.py` with `Origin: https://dohaison.github.io`. The sandbox egress only reached Gemini and Anthropic, so most server rows come from the browser.

`readable` means the page can read status and body. `no-cors` means the host answered but the page cannot read it. No key was sent anywhere.

## DoH

| Endpoint | Browser | CORS / body | Run by |
|---|---|---|---|
| `https://cloudflare-dns.com/dns-query?name=…&type=A` + header `accept: application/dns-json` | readable 200 | JSON `Status, Question, Answer` | Cloudflare |
| same with `&ct=application/dns-json` instead of the header | 400, empty | use the header (CORS safelisted, no preflight) | |
| `https://dns.google/resolve?name=…&type=A` | readable 200 | JSON `Status, Question, Answer, Comment`. NXDOMAIN reads as `Status: 3` | Google |
| `https://dns.alidns.com/resolve?name=…&type=1` | readable 200 | same JSON shape, `Question` is an object not a list | Alibaba |
| `https://dns.adguard-dns.com/resolve` | no-cors | | AdGuard |
| `https://dns.nextdns.io/dns-query` | no-cors | | NextDNS |
| `https://dns.quad9.net:5053/dns-query` | refused by test browser, reset from server | inconclusive | Quad9 |

Verdict: Google DoH JSON has CORS. Use Cloudflare + Google. AliDNS works keyless today but its docs now describe only an authenticated API, so keep it as an optional third source behind the contract test. Parse `Question` as list or object.

Terms: Google Public DNS terms bind use to the Google APIs Terms of Service ([terms](https://developers.google.com/speed/public-dns/terms)). Cloudflare 1.1.1.1 is free and public. AliDNS: [DoH JSON API](https://www.alibabacloud.com/help/en/dns/httpdns-doh-json-api) lists `uid`, `key`, `ts` as required.

## S3: AI APIs, CORS on error responses

| Request | Result | CORS seen | Body |
|---|---|---|---|
| `GET https://api.openai.com/v1/models` | browser readable 401 | yes (body readable, `x-request-id` and `cf-ray` exposed) | `{"error":{"message":"Missing bearer authentication in header","type":"invalid_request_error"}}` |
| `GET https://generativelanguage.googleapis.com/v1beta/models` | browser readable 403, server same | `access-control-allow-origin: <origin>` echoed | `PERMISSION_DENIED`, reason `ACCESS_DENIED` |
| same with `?key=invalid` | readable 400 | echoed origin | `INVALID_ARGUMENT`, reason `API_KEY_INVALID` |
| `GET https://api.anthropic.com/v1/models` | server 401 | no `allow-origin`, only `allow-credentials` | `authentication_error` |
| same + header `anthropic-dangerous-direct-browser-access: true` | server 401, preflight 200 | `allow-origin: *`, `expose-headers: *` | `authentication_error` |
| fast.com (see S10) | no-cors | | |

Verdict: OpenAI and Gemini error bodies are readable from a page. Anthropic is readable only with its direct-browser header, which costs one preflight. The test browser blocks `api.anthropic.com`, so the Anthropic rows are server only and need one real-browser confirmation.

## S4: region error before auth error

Not testable here: both vantage points are in the US. What we know:

- From the US, keyless OpenAI gives 401 auth, keyless Gemini gives 403 `ACCESS_DENIED`. Neither shows a region code.
- Public reports of Gemini `400 FAILED_PRECONDITION "User location is not supported for the API use"` on `GET /v1beta/models` were made **with** a key ([example](https://discuss.ai.google.dev/t/gemini-v1beta-models-returns-http-400-from-azure-vm-in-supported-region/186260)). Same for OpenAI `unsupported_country_region_territory` reports. None show the keyless order.

Status: **needs user test**. On a VPN exit in a country that OpenAI and Gemini do not support, open any https page, then paste in the browser console (no key involved):

```js
for (const u of [
  'https://api.openai.com/v1/models',
  'https://generativelanguage.googleapis.com/v1beta/models',
  'https://generativelanguage.googleapis.com/v1beta/models?key=not-a-key'
]) fetch(u).then(r => r.text().then(t => console.log(r.status, u, t.slice(0, 200))), e => console.log('fail', u, e))
```

Read it as: OpenAI `403` with `unsupported_country_region_territory`, or Gemini `400` with `User location is not supported`, means the region check runs first and the dynamic check in plan 9.3 works. A plain `401`, `403 ACCESS_DENIED` or `API_KEY_INVALID` means auth runs first, so fall back to the static policy list and the optional user key.

## S5: IP to country

| Endpoint | Browser | Body | Run by |
|---|---|---|---|
| `https://www.cloudflare.com/cdn-cgi/trace` | readable 200 | text lines, `loc=US`, `colo=ORD`, `ip=…` | Cloudflare |
| `https://one.one.one.one/cdn-cgi/trace` | readable 200 | same | Cloudflare |
| `https://speed.cloudflare.com/meta` | readable 200 | JSON `country, city, asn, asOrganization, colo, clientIp` | Cloudflare |
| `https://api.db-ip.com/v2/free/self` | readable 200 | JSON `countryCode, countryName, city, ipAddress` | DB-IP |
| `https://api.fast.com/netflix/speedtest/v2` | no-cors | has `client.location.country` but unreadable | Netflix |
| `https://ipinfo.io/json` | no-cors | | IPinfo |
| `https://am.i.mullvad.net/json` | no-cors | | Mullvad |
| `https://gspe1-ssl.ls.apple.com/pep/gcc` | no-cors | | Apple |

Verdict: two independent geo databases pass, Cloudflare (two trace hosts plus `/meta`) and DB-IP, plus the manual field. `/meta` also gives ASN and network name, useful for the report.

Terms: Cloudflare documents `/cdn-cgi/trace` only as a troubleshooting endpoint ([cdn-cgi docs](https://developers.cloudflare.com/fundamentals/reference/cdn-cgi-endpoint/)): "managed and served by Cloudflare". `/meta` is undocumented. DB-IP free API: "limited to 500 daily requests", meant for "a prototype or small website" ([free API](https://db-ip.com/api/free)); the limit is per caller IP, so per user here. Both need the daily contract test.

## S10: dynamic discovery

| Endpoint | Browser | Body | Notes |
|---|---|---|---|
| `https://redirector.googlevideo.com/report_mapping?di=no` | no-cors | text `<ip> => lax02s29 (::/0) [D]` | Google, undocumented |
| `https://api.steampowered.com/IContentServerDirectoryService/GetServersForSteamPipe/v1/?cell_id=0` | no-cors | JSON `response.servers[].host`, such as `cache5-ord1.steamcontent.com` | keyless, Valve |
| `https://api.steampowered.com/ISteamDirectory/GetCMListForConnect/v1/?cellid=0` | no-cors | | keyless, Valve |
| `https://fast.com/` | no-cors | | Netflix |
| `https://api.fast.com/netflix/speedtest/v2?https=true&token=…&urlCount=1` | no-cors, valid and invalid token alike | JSON `client{ip,asn,location}`, `targets[]{url,location}` on `*.oca.nflxvideo.net` | Netflix |

fast.com token: the page loads `app-<hash>.js`, the token is the quoted value after `token:` in that file. The long-standing public value still works. Target URLs are signed and expire one hour after issue (`e=` parameter).

Verdict: none of the three can be read at runtime. Plan 9.1 and 9.2 need these changes:

- **Steam**: discover `*.steamcontent.com` hosts at build time, ship a few in the snapshot, probe them `no-cors` at runtime. Steam Web API terms cap use at 100,000 calls a day ([terms](https://steamcommunity.com/dev/apiterms)).
- **YouTube**: use `redirector.googlevideo.com` as the sample host under `googlevideo.com` (plan 9.2 pattern), probed `no-cors`.
- **Netflix**: the `fastcom` adapter cannot run in the page. Use OCA host names found at build time as samples under `nflxvideo.net`. Signed URLs expire in an hour, so probe the host root only. Throughput from fast.com is not possible; leave the speed step to S6.

## Checker

- `tools/spikes/endpoints.json`: one list for both checkers. `browser: false` keeps a probe server only.
- `python3 -I tools/spikes/check_endpoints.py [--only id …]`: prints CORS headers, status and body shape. Grow it into the daily contract test.
- `tools/spikes/browser-check.html?only=id`: same list from a real browser.
- `node --test tools/spikes/probe.test.js`: unit tests for the browser logic.
