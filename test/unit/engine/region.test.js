import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REGION_PROBES, REGION_TIMEOUT_MS, checkRegionRefusal, isRegionBlocked } from "../../../src/engine/region.js";

/**
 * Fake Response-like object for region probe tests.
 *
 * Parameters
 * ----------
 * status
 *     HTTP status code.
 * body
 *     Response body text.
 *
 * Returns
 * -------
 * Minimal Response stand-in with status, ok and text().
 */
function textResponse(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => body,
  };
}

describe("isRegionBlocked", () => {
  it("matches normalized two-letter ISO codes in service.blocked_regions", () => {
    const service = { id: "openai", blocked_regions: ["CN", "HK", "ru"] };
    expect(isRegionBlocked(service, "CN")).toBe(true);
    expect(isRegionBlocked(service, "hk")).toBe(true);
    expect(isRegionBlocked(service, " RU ")).toBe(true);
    expect(isRegionBlocked(service, "VN")).toBe(false);
  });

  it("returns false for missing policy or invalid country codes", () => {
    expect(isRegionBlocked(null, "CN")).toBe(false);
    expect(isRegionBlocked({ id: "a" }, "CN")).toBe(false);
    expect(isRegionBlocked({ id: "a", blocked_regions: [] }, "CN")).toBe(false);
    expect(isRegionBlocked({ id: "a", blocked_regions: ["CN"] }, null)).toBe(false);
    expect(isRegionBlocked({ id: "a", blocked_regions: ["CN"] }, "")).toBe(false);
    expect(isRegionBlocked({ id: "a", blocked_regions: ["CN"] }, "CHN")).toBe(false);
    expect(isRegionBlocked({ id: "a", blocked_regions: ["CN"] }, 84)).toBe(false);
  });
});

describe("checkRegionRefusal", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("returns rejected false without fetching for unknown services", async () => {
    const fetchImpl = vi.fn();
    await expect(checkRegionRefusal("facebook", { fetchImpl })).resolves.toEqual({ rejected: false, source: null });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("detects OpenAI 403 region refusal and ignores normal 401/403 responses", async () => {
    const refused = vi.fn(async () => textResponse(403, '{"error":{"code":"unsupported_country_region_territory"}}'));
    await expect(checkRegionRefusal("openai", { fetchImpl: refused })).resolves.toEqual({ rejected: true, source: "live_api" });
    expect(refused).toHaveBeenCalledWith(
      REGION_PROBES.openai.url,
      expect.objectContaining({ method: "GET", mode: "cors", credentials: "omit" }),
    );

    const phrase = vi.fn(async () => textResponse(403, "OpenAI's services are not available in your country."));
    await expect(checkRegionRefusal("openai", { fetchImpl: phrase })).resolves.toEqual({ rejected: true, source: "live_api" });

    const auth401 = vi.fn(async () => textResponse(401, '{"error":{"code":"unsupported_country_region_territory"}}'));
    await expect(checkRegionRefusal("openai", { fetchImpl: auth401 })).resolves.toEqual({ rejected: false, source: null });

    const auth403 = vi.fn(async () => textResponse(403, '{"error":{"message":"Forbidden"}}'));
    await expect(checkRegionRefusal("openai", { fetchImpl: auth403 })).resolves.toEqual({ rejected: false, source: null });
  });

  it("detects Gemini 400 and 403 location refusal responses", async () => {
    const badLoc = vi.fn(async () => textResponse(400, '{"error":{"message":"User location is not supported for the API use."}}'));
    await expect(checkRegionRefusal("gemini", { fetchImpl: badLoc })).resolves.toEqual({ rejected: true, source: "live_api" });

    const precond = vi.fn(async () => textResponse(403, '{"error":{"status":"FAILED_PRECONDITION"}}'));
    await expect(checkRegionRefusal("gemini", { fetchImpl: precond })).resolves.toEqual({ rejected: true, source: "live_api" });

    const authErr = vi.fn(async () => textResponse(403, '{"error":{"message":"API key not valid"}}'));
    await expect(checkRegionRefusal("gemini", { fetchImpl: authErr })).resolves.toEqual({ rejected: false, source: null });
  });

  it("detects Claude 403 region refusal and sends the browser access header", async () => {
    const fetchImpl = vi.fn(async () => textResponse(403, '{"error":{"message":"Not allowed in your region"}}'));
    await expect(checkRegionRefusal("claude", { fetchImpl })).resolves.toEqual({ rejected: true, source: "live_api" });
    expect(fetchImpl).toHaveBeenCalledWith(
      REGION_PROBES.claude.url,
      expect.objectContaining({
        method: "GET",
        mode: "cors",
        headers: { "anthropic-dangerous-direct-browser-access": "true" },
      }),
    );

    const country = vi.fn(async () => textResponse(403, '{"error":{"type":"unsupported_country"}}'));
    await expect(checkRegionRefusal("claude", { fetchImpl: country })).resolves.toEqual({ rejected: true, source: "live_api" });

    const notAvail = vi.fn(async () => textResponse(403, '{"error":{"message":"Service not available"}}'));
    await expect(checkRegionRefusal("claude", { fetchImpl: notAvail })).resolves.toEqual({ rejected: true, source: "live_api" });

    const permErr = vi.fn(async () => textResponse(403, '{"error":{"type":"permission_error","message":"Denied"}}'));
    await expect(checkRegionRefusal("claude", { fetchImpl: permErr })).resolves.toEqual({ rejected: false, source: null });
  });

  it("falls back to response.json when response.text is absent", async () => {
    const fetchImpl = vi.fn(async () => ({
      status: 403,
      ok: false,
      json: async () => ({ error: { code: "unsupported_country_region_territory" } }),
    }));
    await expect(checkRegionRefusal("openai", { fetchImpl })).resolves.toEqual({ rejected: true, source: "live_api" });
  });

  it("returns rejected false on network errors and timeouts", async () => {
    const netErr = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    await expect(checkRegionRefusal("openai", { fetchImpl: netErr })).resolves.toEqual({ rejected: false, source: null });

    const hang = vi.fn((_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
    }));
    const pending = checkRegionRefusal("openai", { fetchImpl: hang });
    await vi.advanceTimersByTimeAsync(REGION_TIMEOUT_MS);
    await expect(pending).resolves.toEqual({ rejected: false, source: null });
  });

  it("rejects with AbortError when the run signal fires", async () => {
    const controller = new AbortController();
    const hang = vi.fn((_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
    }));
    const pending = checkRegionRefusal("openai", { fetchImpl: hang, signal: controller.signal });
    const check = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await check;
  });
});
