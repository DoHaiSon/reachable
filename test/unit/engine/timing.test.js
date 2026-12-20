import { describe, expect, it } from "vitest";
import { DNS_SILENT_MS, MAX_TIMEOUT_MS, MIN_TIMEOUT_MS, RETRY_DELAY_MS, hintFor, timeoutFor } from "../../../src/engine/timing.js";

describe("timing defaults", () => {
  it("uses a 120 ms retry delay", () => {
    expect(RETRY_DELAY_MS).toBe(120);
  });
});

describe("timeoutFor", () => {
  it("is 5 s on a fast network", () => {
    expect(timeoutFor(40)).toBe(MIN_TIMEOUT_MS);
    expect(timeoutFor(500)).toBe(5000);
    expect(timeoutFor(833)).toBe(5000);
  });

  it("is six times R0 in the middle", () => {
    expect(timeoutFor(900)).toBe(5400);
    expect(timeoutFor(1500)).toBe(9000);
  });

  it("is capped at 12 s", () => {
    expect(timeoutFor(2000)).toBe(MAX_TIMEOUT_MS);
    expect(timeoutFor(60000)).toBe(12000);
  });

  it("uses the cap when R0 is not known", () => {
    expect(timeoutFor(null)).toBe(12000);
    expect(timeoutFor(undefined)).toBe(12000);
    expect(timeoutFor(NaN)).toBe(12000);
    expect(timeoutFor(-1)).toBe(12000);
  });
});

describe("hintFor", () => {
  it("gives no hint for a pass", () => {
    expect(hintFor({ outcome: "ok", t_ms: 9000 }, 12000)).toBeNull();
    expect(hintFor(null, 12000)).toBeNull();
  });

  it("reads a timeout as a silent drop", () => {
    expect(hintFor({ outcome: "timeout", t_ms: 3000 }, 3000)).toBe("silent_drop");
  });

  it("reads an early failure as fast_fail", () => {
    expect(hintFor({ outcome: "fail", t_ms: 1 }, 12000)).toBe("fast_fail");
    expect(hintFor({ outcome: "fail", t_ms: DNS_SILENT_MS - 1 }, 12000)).toBe("fast_fail");
  });

  it("reads a client-blocked early failure as client_blocked", () => {
    expect(hintFor({ outcome: "fail", t_ms: 2, client_blocked: true }, 12000)).toBe("client_blocked");
    expect(hintFor({ outcome: "fail", t_ms: DNS_SILENT_MS, client_blocked: true }, 12000)).toBe("dns_silent");
    expect(hintFor({ outcome: "timeout", t_ms: 3000, client_blocked: true }, 3000)).toBe("silent_drop");
  });

  it("reads a failure from 8 s as a silent DNS resolver", () => {
    expect(hintFor({ outcome: "fail", t_ms: DNS_SILENT_MS }, 12000)).toBe("dns_silent");
    expect(hintFor({ outcome: "fail", t_ms: 10012 }, 12000)).toBe("dns_silent");
  });

  it("reads a failure at the timeout as a silent drop", () => {
    expect(hintFor({ outcome: "fail", t_ms: 3000 }, 3000)).toBe("silent_drop");
  });
});
