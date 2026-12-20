// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountInteractiveBg } from "../../src/bg.js";

/**
 * Build a mocked CanvasRenderingContext2D that records draw calls and gradient
 * color stops for assertions.
 *
 * Returns
 * -------
 * Mock 2D context object plus recorded ``gradients`` and ``strokeColors``.
 */
function createMockCtx() {
  const gradients = [];
  const strokeColors = [];
  const fillColors = [];
  let currentStroke = "";
  let currentFill = "";

  const ctx = {
    gradients,
    strokeColors,
    fillColors,
    lineWidth: 1,
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    stroke: vi.fn(() => {
      if (typeof currentStroke === "string") strokeColors.push(currentStroke);
    }),
    fill: vi.fn(() => {
      if (typeof currentFill === "string") fillColors.push(currentFill);
    }),
    createRadialGradient: vi.fn(() => {
      const stops = [];
      gradients.push(stops);
      return {
        addColorStop: vi.fn((offset, color) => {
          stops.push([offset, color]);
        }),
      };
    }),
    get strokeStyle() {
      return currentStroke;
    },
    set strokeStyle(value) {
      currentStroke = value;
    },
    get fillStyle() {
      return currentFill;
    },
    set fillStyle(value) {
      currentFill = value;
    },
  };
  return ctx;
}

/**
 * Install a controllable ``requestAnimationFrame`` / ``cancelAnimationFrame``
 * stub on ``window``.
 *
 * Returns
 * -------
 * Helpers to inspect queued IDs and step frames manually.
 */
function installRafStub() {
  let nextId = 1;
  const queue = new Map();
  const raf = vi.fn((cb) => {
    const id = nextId++;
    queue.set(id, cb);
    return id;
  });
  const caf = vi.fn((id) => {
    queue.delete(id);
  });
  window.requestAnimationFrame = raf;
  window.cancelAnimationFrame = caf;

  return {
    raf,
    caf,
    pendingCount: () => queue.size,
    step: (time = 16.67) => {
      const entries = [...queue.entries()];
      queue.clear();
      for (const [, cb] of entries) cb(time);
    },
  };
}

/**
 * Mock ``window.matchMedia`` with explicit query responses.
 *
 * Parameters
 * ----------
 * options
 *     Flags for ``reducedMotion``, ``dark``, and ``coarse``.
 */
function mockMatchMedia({ reducedMotion = false, dark = false, coarse = false } = {}) {
  const listeners = new Map();
  window.matchMedia = vi.fn((query) => {
    const matches = query.includes("prefers-reduced-motion")
      ? reducedMotion
      : query.includes("prefers-color-scheme: dark")
        ? dark
        : query.includes("pointer: coarse")
          ? coarse
          : false;
    return {
      matches,
      media: query,
      addEventListener: vi.fn((event, fn) => {
        if (!listeners.has(query)) listeners.set(query, new Set());
        listeners.get(query).add(fn);
      }),
      removeEventListener: vi.fn((event, fn) => {
        listeners.get(query)?.delete(fn);
      }),
    };
  });
  return listeners;
}

describe("interactive canvas background", () => {
  let originalGetContext;
  let originalMatchMedia;
  let originalRaf;
  let originalCaf;
  let handles;

  beforeEach(() => {
    handles = [];
    document.body.innerHTML = "<main>content</main>";
    delete document.documentElement.dataset.theme;
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1280 });
    Object.defineProperty(window, "innerHeight", { configurable: true, writable: true, value: 800 });
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, writable: true, value: 1 });

    originalGetContext = HTMLCanvasElement.prototype.getContext;
    originalMatchMedia = window.matchMedia;
    originalRaf = window.requestAnimationFrame;
    originalCaf = window.cancelAnimationFrame;
  });

  afterEach(() => {
    for (const h of handles) h.destroy();
    HTMLCanvasElement.prototype.getContext = originalGetContext;
    window.matchMedia = originalMatchMedia;
    window.requestAnimationFrame = originalRaf;
    window.cancelAnimationFrame = originalCaf;
    vi.restoreAllMocks();
  });

  it("safely no-ops when 2D canvas context is unavailable", () => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null);
    const rafStub = installRafStub();
    mockMatchMedia();

    const handle = mountInteractiveBg(document);
    handles.push(handle);

    const canvas = document.querySelector("canvas.bg-canvas");
    expect(canvas).not.toBeNull();
    expect(canvas.getAttribute("aria-hidden")).toBe("true");
    expect(document.body.firstElementChild).toBe(canvas);
    expect(rafStub.raf).not.toHaveBeenCalled();

    expect(() => handle.destroy()).not.toThrow();
    expect(document.querySelector("canvas.bg-canvas")).toBeNull();
  });

  it("mounts idempotently and reuses an existing .bg-canvas element", () => {
    const ctx = createMockCtx();
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx);
    const rafStub = installRafStub();
    mockMatchMedia();

    const existing = document.createElement("canvas");
    existing.className = "bg-canvas";
    document.body.prepend(existing);

    const h1 = mountInteractiveBg(document);
    const h2 = mountInteractiveBg(document);
    handles.push(h1, h2);

    expect(document.querySelectorAll("canvas.bg-canvas")).toHaveLength(1);
    expect(document.querySelector("canvas.bg-canvas")).toBe(existing);
    expect(existing.getAttribute("aria-hidden")).toBe("true");
    expect(h2).toBe(h1);
    expect(rafStub.raf).toHaveBeenCalledTimes(1);
  });

  it("handles pointermove and pointerdown with spotlight halo and expanding click ripple", () => {
    const ctx = createMockCtx();
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx);
    const rafStub = installRafStub();
    mockMatchMedia();

    const handle = mountInteractiveBg(document);
    handles.push(handle);

    rafStub.step(16);
    const initialGradients = ctx.gradients.length;
    expect(initialGradients).toBeGreaterThanOrEqual(1);

    const moveEvent = new Event("pointermove");
    moveEvent.clientX = 320;
    moveEvent.clientY = 240;
    window.dispatchEvent(moveEvent);

    rafStub.step(33);
    // Once pointer has moved, drawAurora renders both outer aurora and inner spotlight halo.
    expect(ctx.gradients.length - initialGradients).toBe(2);

    const strokesBeforeClick = ctx.stroke.mock.calls.length;
    const downEvent = new Event("pointerdown");
    downEvent.clientX = 400;
    downEvent.clientY = 300;
    window.dispatchEvent(downEvent);

    rafStub.step(50);
    // Ripple arc at (400, 300) should have been drawn.
    const rippleArc = ctx.arc.mock.calls.find(([x, y, r]) => x === 400 && y === 300 && r > 6);
    expect(rippleArc).toBeDefined();
    expect(ctx.stroke.mock.calls.length).toBeGreaterThan(strokesBeforeClick);

    // Advance enough frames for the ripple to expand past maxRadius and fade out.
    for (let t = 67; t <= 1500; t += 16.67) {
      rafStub.step(t);
    }
    const lastArcs = ctx.arc.mock.calls.slice(-10);
    expect(lastArcs.some(([x, y]) => x === 400 && y === 300)).toBe(false);
  });

  it("handles window resize and caps devicePixelRatio at 2", () => {
    const ctx = createMockCtx();
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx);
    installRafStub();
    mockMatchMedia();

    window.devicePixelRatio = 3;
    const handle = mountInteractiveBg(document);
    handles.push(handle);

    const canvas = document.querySelector("canvas.bg-canvas");
    expect(canvas.width).toBe(1280 * 2);
    expect(canvas.height).toBe(800 * 2);
    expect(ctx.setTransform).toHaveBeenLastCalledWith(2, 0, 0, 2, 0, 0);

    window.innerWidth = 640;
    window.innerHeight = 480;
    window.devicePixelRatio = 1.5;
    window.dispatchEvent(new Event("resize"));

    expect(canvas.width).toBe(640 * 1.5);
    expect(canvas.height).toBe(480 * 1.5);
    expect(ctx.setTransform).toHaveBeenLastCalledWith(1.5, 0, 0, 1.5, 0, 0);
  });

  it("adapts colors dynamically between light and dark themes", () => {
    const ctx = createMockCtx();
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx);
    const rafStub = installRafStub();
    mockMatchMedia({ dark: false });

    const handle = mountInteractiveBg(document);
    handles.push(handle);

    rafStub.step(16);
    expect(ctx.fillColors.some((c) => c.startsWith("rgba(0, 96, 208,") || c.startsWith("rgba(122, 63, 209,"))).toBe(true);

    ctx.fillColors.length = 0;
    document.documentElement.dataset.theme = "dark";
    rafStub.step(33);
    expect(ctx.fillColors.some((c) => c.startsWith("rgba(77, 163, 255,") || c.startsWith("rgba(79, 208, 138,"))).toBe(true);
  });

  it("keeps desktop mouse interaction active under prefers-reduced-motion with calmer 0.25x drift", () => {
    const randomValues = () => {
      let s = 12345;
      return () => {
        s = (s * 16807) % 2147483647;
        return (s - 1) / 2147483646;
      };
    };

    const runDrift = (reducedMotion) => {
      vi.spyOn(Math, "random").mockImplementation(randomValues());
      const ctx = createMockCtx();
      HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx);
      const rafStub = installRafStub();
      mockMatchMedia({ reducedMotion });

      const handle = mountInteractiveBg(document);
      rafStub.step(0);
      const firstArcs = ctx.arc.mock.calls.slice(0, 5).map(([x, y]) => [x, y]);
      ctx.arc.mockClear();
      rafStub.step(50);
      const nextArcs = ctx.arc.mock.calls.slice(0, 5).map(([x, y]) => [x, y]);

      // Pointer spotlight & click ripple remain active even when reducedMotion is true.
      const moveEvent = new Event("pointermove");
      moveEvent.clientX = 240;
      moveEvent.clientY = 180;
      window.dispatchEvent(moveEvent);
      ctx.gradients.length = 0;
      rafStub.step(66);
      const gradientCount = ctx.gradients.length;

      handle.destroy();
      vi.restoreAllMocks();
      const totalDelta = firstArcs.reduce((sum, [x, y], i) => sum + Math.hypot(nextArcs[i][0] - x, nextArcs[i][1] - y), 0);
      return { totalDelta, gradientCount, rafCalls: rafStub.raf.mock.calls.length };
    };

    const normal = runDrift(false);
    const reduced = runDrift(true);

    expect(reduced.rafCalls).toBeGreaterThan(0);
    expect(reduced.gradientCount).toBe(2);
    expect(reduced.totalDelta).toBeGreaterThan(0);
    expect(reduced.totalDelta / normal.totalDelta).toBeCloseTo(0.25, 1);
  });

  it("draws a single static frame without an animation loop on coarse-pointer or small mobile screens", () => {
    const checkMobile = (setup) => {
      const ctx = createMockCtx();
      HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx);
      const rafStub = installRafStub();
      setup();

      const handle = mountInteractiveBg(document);
      handles.push(handle);

      expect(rafStub.raf).not.toHaveBeenCalled();
      expect(ctx.clearRect).toHaveBeenCalledTimes(1);
      expect(ctx.fillRect).toHaveBeenCalledTimes(1);
      expect(ctx.arc).toHaveBeenCalled();

      const moveEvent = new Event("pointermove");
      moveEvent.clientX = 100;
      moveEvent.clientY = 100;
      window.dispatchEvent(moveEvent);
      expect(rafStub.raf).not.toHaveBeenCalled();

      window.innerWidth = 500;
      window.dispatchEvent(new Event("resize"));
      expect(ctx.clearRect).toHaveBeenCalledTimes(2);
      expect(rafStub.raf).not.toHaveBeenCalled();
      handle.destroy();
    };

    checkMobile(() => mockMatchMedia({ coarse: true }));
    window.innerWidth = 480;
    checkMobile(() => mockMatchMedia({ coarse: false }));
  });

  it("pauses animation when a <dialog open> is shown and supports manual pause/resume", async () => {
    const ctx = createMockCtx();
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx);
    const rafStub = installRafStub();
    mockMatchMedia();

    const handle = mountInteractiveBg(document);
    handles.push(handle);
    expect(rafStub.pendingCount()).toBe(1);

    const dialog = document.createElement("dialog");
    document.body.append(dialog);
    await Promise.resolve();
    expect(rafStub.pendingCount()).toBe(1);

    dialog.setAttribute("open", "");
    await Promise.resolve();
    expect(rafStub.pendingCount()).toBe(0);

    dialog.removeAttribute("open");
    await Promise.resolve();
    expect(rafStub.pendingCount()).toBe(1);

    handle.pause();
    expect(rafStub.pendingCount()).toBe(0);
    handle.resume();
    expect(rafStub.pendingCount()).toBe(1);
  });

  it("pauses requestAnimationFrame when doc.hidden becomes true and resumes when visible", () => {
    const ctx = createMockCtx();
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx);
    const rafStub = installRafStub();
    mockMatchMedia();

    const handle = mountInteractiveBg(document);
    handles.push(handle);

    expect(rafStub.pendingCount()).toBe(1);

    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(rafStub.caf).toHaveBeenCalledTimes(1);
    expect(rafStub.pendingCount()).toBe(0);

    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(rafStub.pendingCount()).toBe(1);
  });

  it("cleans up animation frames, listeners, and created canvas on destroy()", () => {
    const ctx = createMockCtx();
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ctx);
    const rafStub = installRafStub();
    mockMatchMedia();

    const winRemoveSpy = vi.spyOn(window, "removeEventListener");
    const docRemoveSpy = vi.spyOn(document, "removeEventListener");

    const handle = mountInteractiveBg(document);
    expect(rafStub.pendingCount()).toBe(1);

    handle.destroy();

    expect(rafStub.caf).toHaveBeenCalledTimes(1);
    expect(rafStub.pendingCount()).toBe(0);
    expect(document.querySelector("canvas.bg-canvas")).toBeNull();
    expect(winRemoveSpy.mock.calls.map(([evt]) => evt)).toEqual(
      expect.arrayContaining(["resize", "pointermove", "pointerdown"]),
    );
    expect(docRemoveSpy.mock.calls.map(([evt]) => evt)).toEqual(
      expect.arrayContaining(["visibilitychange"]),
    );

    // Calling destroy() a second time is safe and idempotent.
    expect(() => handle.destroy()).not.toThrow();
  });
});
