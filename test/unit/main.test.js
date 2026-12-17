// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { afterFirstPaint, fillPage, fillSection } from "../../src/main.js";

/**
 * A section in loading state, as the static shell draws it.
 *
 * Parameters
 * ----------
 * name
 *     The ``data-section`` name.
 *
 * Returns
 * -------
 * The section element, attached to the document.
 */
function section(name) {
  const el = document.createElement("section");
  el.dataset.section = name;
  el.setAttribute("aria-busy", "true");
  el.innerHTML = '<p class="loading">Loading…</p>';
  document.body.append(el);
  return el;
}

describe("progressive loading", () => {
  it("waits for a paint, or a timer where frames are missing", async () => {
    let frames = 0;
    const win = { requestAnimationFrame: (fn) => { frames += 1; fn(); } };
    await afterFirstPaint(win);
    expect(frames).toBe(2);
    await afterFirstPaint({ setTimeout: (fn) => fn() });
  });

  it("marks a section ready once its loader draws", async () => {
    const el = section("a");
    const state = await fillSection(el, async (target) => { target.textContent = "done"; });
    expect(state).toBe("ready");
    expect(el.dataset.state).toBe("ready");
    expect(el.getAttribute("aria-busy")).toBe("false");
    expect(el.textContent).toBe("done");
  });

  it("shows an error line when a loader fails", async () => {
    const el = section("b");
    const state = await fillSection(el, async () => { throw new Error("offline"); });
    expect(state).toBe("error");
    expect(el.querySelector(".load-error").textContent).toContain("Reload");
    expect(el.getAttribute("aria-busy")).toBe("false");
  });

  it("fills only the sections that have a loader, after the paint", async () => {
    document.body.replaceChildren();
    section("one");
    section("two");
    section("none");
    const order = [];
    const win = { requestAnimationFrame: (fn) => { order.push("frame"); fn(); } };
    const states = await fillPage(win, document, {
      one: async () => { order.push("one"); },
      two: async () => { throw new Error("x"); },
    });
    expect(states).toEqual(["ready", "error"]);
    expect(order.slice(0, 2)).toEqual(["frame", "frame"]);
    expect(document.querySelector('[data-section="none"]').getAttribute("aria-busy")).toBe("true");
  });
});
