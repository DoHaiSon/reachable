import { describe, expect, it } from "vitest";
import { REASONS } from "../../../src/engine/verdict.js";
import { CAPABILITY_REASONS } from "../../../src/engine/capability.js";
import en from "../../../src/i18n/en.js";
import vi from "../../../src/i18n/vi.js";

describe("verdict reasons", () => {
  it("have text in English and Vietnamese for every engine reason", () => {
    for (const id of new Set([...REASONS, ...CAPABILITY_REASONS])) {
      expect(en["reason." + id], id).toBeTruthy();
      expect(vi["reason." + id], id).toBeTruthy();
    }
  });
});
