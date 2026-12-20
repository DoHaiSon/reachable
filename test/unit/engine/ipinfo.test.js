import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IP_SOURCES, fetchIpInfo, parseCloudflareTrace } from "../../../src/engine/ipinfo.js";

/**
 * Fake fetch supporting both JSON and plain-text responses under fake timers.
 *
 * Parameters
 * ----------
 * plan
 *     List of step objects, one per call: {delay, ok, status, body, text}.
 *     ok false rejects with TypeError, delay Infinity hangs until aborted,
 *     body can be an object or raw string (parsed by JSON.parse in .json()).
 *
 * Returns
 * -------
 * Fetch-compatible function with a recorded calls array.
 */
function mockFetch(plan) {
  const calls = [];
  const impl = (url, init = {}) => {
    const index = calls.length;
    const step = typeof plan === "function" ? plan(url, index) : plan[Math.min(index, plan.length - 1)];
    calls.push({ url, init });
    return new Promise((resolve, reject) => {
      let timer = null;
      if (Number.isFinite(step.delay)) {
        timer = setTimeout(() => {
          if (!step.ok) {
            reject(new TypeError("Failed to fetch"));
            return;
          }
          const status = step.status || 200;
          resolve({
            type: "cors",
            ok: status >= 200 && status < 300,
            status,
            json: async () => (typeof step.body === "string" ? JSON.parse(step.body) : step.body),
            text: async () => (step.text !== undefined ? step.text : String(step.body ?? "")),
          });
        }, step.delay);
      }
      if (init.signal) {
        if (init.signal.aborted) {
          clearTimeout(timer);
          reject(new DOMException("aborted", "AbortError"));
          return;
        }
        init.signal.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new DOMException("aborted", "AbortError"));
        }, { once: true });
      }
    });
  };
  impl.calls = calls;
  return impl;
}

const TRACE_BODY = [
  "fl=961f77",
  "h=www.cloudflare.com",
  "ip=198.51.100.42",
  "colo=SIN",
  "loc=SG",
  "tls=TLSv1.3",
  "",
].join("\n");

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("parseCloudflareTrace", () => {
  it("parses key=value lines and handles CRLF, blank lines and equals in values", () => {
    const parsed = parseCloudflareTrace("ip=203.0.113.5\r\n\r\nloc=JP\r\nbadline\r\nkex=a=b\r\n");
    expect(parsed).toEqual({ ip: "203.0.113.5", loc: "JP", kex: "a=b" });
  });

  it("returns an empty object for empty or non-string input", () => {
    expect(parseCloudflareTrace("")).toEqual({});
    expect(parseCloudflareTrace(null)).toEqual({});
    expect(parseCloudflareTrace(undefined)).toEqual({});
  });
});

describe("IP_SOURCES", () => {
  it("lists ipwho, Cloudflare /meta, DB-IP and Cloudflare trace in order", () => {
    expect(IP_SOURCES.map((s) => s.id)).toEqual(["ipwho", "cloudflare", "db-ip", "cloudflare-trace"]);
    expect(IP_SOURCES.map((s) => s.url)).toEqual([
      "https://ipwho.is/",
      "https://speed.cloudflare.com/meta",
      "https://api.db-ip.com/v2/free/self",
      "https://www.cloudflare.com/cdn-cgi/trace",
    ]);
  });

  it("parses ipwho.is responses including fallback type and org from isp", () => {
    const ipwho = IP_SOURCES[0];
    expect(ipwho.parse({ success: false, ip: "203.0.113.1" })).toBeNull();
    expect(ipwho.parse({
      success: true,
      ip: "2001:db8::1",
      country: "Australia",
      country_code: "AU",
      region: "Western Australia",
      city: "Perth",
      connection: { asn: 1221, isp: "Telstra Limited" },
      timezone: { id: "Australia/Perth" },
    })).toEqual({
      ip: "2001:db8::1",
      type: "IPv6",
      country: "AU",
      countryName: "Australia",
      region: "Western Australia",
      city: "Perth",
      asn: "1221",
      org: "Telstra Limited",
      isp: "Telstra Limited",
      timezone: "Australia/Perth",
      colo: null,
      source: "ipwho",
    });
  });

  it("extracts countryName, region and IP type in the db-ip source parser", () => {
    const dbip = IP_SOURCES[2].parse({
      ipAddress: "198.51.100.7",
      countryCode: "DE",
      countryName: "Germany",
      stateProv: "Berlin",
      city: "Berlin",
    });
    expect(dbip).toEqual({
      ip: "198.51.100.7",
      type: "IPv4",
      country: "DE",
      countryName: "Germany",
      region: "Berlin",
      city: "Berlin",
      asn: null,
      org: null,
      isp: null,
      timezone: null,
      colo: null,
      source: "db-ip",
    });
  });
});

describe("fetchIpInfo", () => {
  it("returns normalized rich metadata from primary source (ipwho.is)", async () => {
    const fetchImpl = mockFetch([
      {
        delay: 20,
        ok: true,
        body: {
          ip: "203.0.113.10",
          success: true,
          type: "IPv4",
          country: "Australia",
          country_code: "AU",
          region: "Western Australia",
          city: "Perth",
          connection: {
            asn: 1221,
            org: "Telstra Corporation",
            isp: "Telstra Internet",
          },
          timezone: { id: "Australia/Perth" },
        },
      },
    ]);

    const run = fetchIpInfo({ fetchImpl });
    await vi.advanceTimersByTimeAsync(30);
    const result = await run;

    expect(result).toEqual({
      ok: true,
      ip: "203.0.113.10",
      type: "IPv4",
      country: "AU",
      countryName: "Australia",
      region: "Western Australia",
      city: "Perth",
      asn: "1221",
      org: "Telstra Corporation",
      isp: "Telstra Internet",
      timezone: "Australia/Perth",
      colo: null,
      source: "ipwho",
    });
    expect(fetchImpl.calls).toHaveLength(1);
    expect(fetchImpl.calls[0].url).toBe("https://ipwho.is/");
    expect(fetchImpl.calls[0].init).toMatchObject({
      mode: "cors",
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
    expect(fetchImpl.calls[0].init.signal).toBeInstanceOf(AbortSignal);
  });

  it("normalizes missing optional fields on primary source to null", async () => {
    const fetchImpl = mockFetch([
      { delay: 10, ok: true, body: { ip: "203.0.113.11", country_code: "SG" } },
    ]);

    const run = fetchIpInfo({ fetchImpl });
    await vi.advanceTimersByTimeAsync(20);

    expect(await run).toEqual({
      ok: true,
      ip: "203.0.113.11",
      type: "IPv4",
      country: "SG",
      countryName: null,
      region: null,
      city: null,
      asn: null,
      org: null,
      isp: null,
      timezone: null,
      colo: null,
      source: "ipwho",
    });
  });

  it("falls back to Cloudflare /meta when ipwho.is fails or returns success: false", async () => {
    const fetchImpl = mockFetch([
      { delay: 10, ok: true, body: { success: false, message: "rate limited" } },
      {
        delay: 10,
        ok: true,
        body: {
          clientIp: "203.0.113.15",
          country: "US",
          region: "California",
          city: "San Jose",
          asn: 13335,
          asOrganization: "Cloudflare, Inc.",
          colo: "SJC",
        },
      },
    ]);

    const run = fetchIpInfo({ fetchImpl });
    await vi.advanceTimersByTimeAsync(30);
    const result = await run;

    expect(fetchImpl.calls.map((c) => c.url)).toEqual([
      "https://ipwho.is/",
      "https://speed.cloudflare.com/meta",
    ]);
    expect(result).toEqual({
      ok: true,
      ip: "203.0.113.15",
      type: "IPv4",
      country: "US",
      countryName: null,
      region: "California",
      city: "San Jose",
      asn: "13335",
      org: "Cloudflare, Inc.",
      isp: "Cloudflare, Inc.",
      timezone: null,
      colo: "SJC",
      source: "cloudflare",
    });
  });

  it("falls back to db-ip when ipwho.is and Cloudflare /meta fail", async () => {
    const fetchImpl = mockFetch([
      { delay: 10, ok: false },
      { delay: 10, ok: true, status: 403, body: {} },
      {
        delay: 10,
        ok: true,
        body: {
          ipAddress: "198.51.100.20",
          countryCode: "JP",
          countryName: "Japan",
          stateProv: "Tokyo",
          city: "Tokyo",
        },
      },
    ]);

    const run = fetchIpInfo({ fetchImpl });
    await vi.advanceTimersByTimeAsync(40);
    const result = await run;

    expect(fetchImpl.calls.map((c) => c.url)).toEqual([
      "https://ipwho.is/",
      "https://speed.cloudflare.com/meta",
      "https://api.db-ip.com/v2/free/self",
    ]);
    expect(result).toEqual({
      ok: true,
      ip: "198.51.100.20",
      type: "IPv4",
      country: "JP",
      countryName: "Japan",
      region: "Tokyo",
      city: "Tokyo",
      asn: null,
      org: null,
      isp: null,
      timezone: null,
      colo: null,
      source: "db-ip",
    });
  });

  it("falls back to cloudflare trace when earlier sources fail or lack an IP", async () => {
    const fetchImpl = mockFetch([
      { delay: 5, ok: false },
      { delay: 5, ok: false },
      { delay: 5, ok: true, body: { errorCode: "OVER_QUERY_LIMIT", error: "limit exceeded" } },
      { delay: 5, ok: true, text: TRACE_BODY },
    ]);

    const run = fetchIpInfo({ fetchImpl });
    await vi.advanceTimersByTimeAsync(30);
    const result = await run;

    expect(fetchImpl.calls.map((c) => c.url)).toEqual([
      "https://ipwho.is/",
      "https://speed.cloudflare.com/meta",
      "https://api.db-ip.com/v2/free/self",
      "https://www.cloudflare.com/cdn-cgi/trace",
    ]);
    expect(result).toEqual({
      ok: true,
      ip: "198.51.100.42",
      type: "IPv4",
      country: "SG",
      countryName: null,
      region: null,
      city: null,
      asn: null,
      org: null,
      isp: null,
      timezone: null,
      colo: "SIN",
      source: "cloudflare-trace",
    });
  });

  it("skips malformed JSON and empty IP fields and detects IPv6", async () => {
    const fetchImpl = mockFetch([
      { delay: 5, ok: true, body: "{not valid json" },
      { delay: 5, ok: true, body: { clientIp: "" } },
      { delay: 5, ok: true, body: { ipAddress: "   ", countryCode: "US" } },
      { delay: 5, ok: true, text: "ip=2001:db8::42\n" },
    ]);

    const run = fetchIpInfo({ fetchImpl });
    await vi.advanceTimersByTimeAsync(30);

    expect(await run).toEqual({
      ok: true,
      ip: "2001:db8::42",
      type: "IPv6",
      country: null,
      countryName: null,
      region: null,
      city: null,
      asn: null,
      org: null,
      isp: null,
      timezone: null,
      colo: null,
      source: "cloudflare-trace",
    });
  });

  it("returns ok: false with null fields when all sources fail", async () => {
    const fetchImpl = mockFetch([
      { delay: 5, ok: true, status: 500, body: {} },
      { delay: 5, ok: false },
      { delay: 5, ok: true, status: 429, body: {} },
      { delay: 5, ok: true, text: "fl=123\nloc=US\n" },
    ]);

    const run = fetchIpInfo({ fetchImpl });
    await vi.advanceTimersByTimeAsync(30);

    expect(await run).toEqual({
      ok: false,
      ip: null,
      type: null,
      country: null,
      countryName: null,
      region: null,
      city: null,
      asn: null,
      org: null,
      isp: null,
      timezone: null,
      colo: null,
      source: null,
    });
    expect(fetchImpl.calls).toHaveLength(4);
  });

  it("times out slow sources individually and falls back to the next", async () => {
    const fetchImpl = mockFetch([
      { delay: Infinity },
      { delay: 10, ok: true, body: { clientIp: "192.0.2.88", country: "FR", city: "Paris", colo: "CDG" } },
    ]);

    const run = fetchIpInfo({ fetchImpl, timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(1050);

    expect(await run).toEqual({
      ok: true,
      ip: "192.0.2.88",
      type: "IPv4",
      country: "FR",
      countryName: null,
      region: null,
      city: "Paris",
      asn: null,
      org: null,
      isp: null,
      timezone: null,
      colo: "CDG",
      source: "cloudflare",
    });
    expect(fetchImpl.calls).toHaveLength(2);
  });

  it("returns ok: false when every source times out", async () => {
    const fetchImpl = mockFetch([{ delay: Infinity }]);

    const run = fetchIpInfo({ fetchImpl, timeoutMs: 500 });
    await vi.advanceTimersByTimeAsync(2100);

    expect(await run).toEqual({
      ok: false,
      ip: null,
      type: null,
      country: null,
      countryName: null,
      region: null,
      city: null,
      asn: null,
      org: null,
      isp: null,
      timezone: null,
      colo: null,
      source: null,
    });
    expect(fetchImpl.calls).toHaveLength(4);
  });

  it("rejects with AbortError when ctx.signal aborts mid-flight", async () => {
    const controller = new AbortController();
    const fetchImpl = mockFetch([{ delay: Infinity }]);

    const run = fetchIpInfo({ fetchImpl, signal: controller.signal });
    const check = expect(run).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(10);
    controller.abort();
    await check;
  });

  it("rejects immediately with AbortError if ctx.signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchImpl = mockFetch([{ delay: 5, ok: true, body: { ip: "192.0.2.1" } }]);

    await expect(fetchIpInfo({ fetchImpl, signal: controller.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(fetchImpl.calls).toHaveLength(0);
  });
});
