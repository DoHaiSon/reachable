/**
 * Interactive 60fps HTML5 canvas ambient background (aurora cursor spotlight,
 * drifting network constellation, and click ripples). Adapts dynamically to
 * light/dark theme, keeps desktop mouse interaction active under
 * ``prefers-reduced-motion: reduce`` with calmer ambient drift, renders a
 * static frame on coarse-pointer/mobile screens, and pauses while
 * ``document.hidden`` is true or any ``<dialog open>`` is shown.
 */
import { isDark } from "./theme.js";

const POINTER_RADIUS = 165;
const LINK_RADIUS = 128;
const LERP_FACTOR = 0.12;
const MAX_DPR = 2;
const MAX_RIPPLES = 8;
const MIN_PARTICLES = 28;
const MAX_PARTICLES = 65;

const PALETTES = {
  light: {
    auroraInner: "rgba(0, 96, 208, 0.21)",
    auroraMid: "rgba(14, 165, 233, 0.12)",
    auroraOuter: "rgba(122, 63, 209, 0.06)",
    auroraEdge: "rgba(0, 96, 208, 0)",
    spotlightInner: "rgba(0, 96, 208, 0.162)",
    spotlightEdge: "rgba(122, 63, 209, 0)",
    nodeA: [0, 96, 208],
    nodeB: [122, 63, 209],
    lineA: [0, 96, 208],
    lineB: [122, 63, 209],
    pointerLine: [0, 96, 208],
    ripple: [0, 96, 208],
  },
  dark: {
    auroraInner: "rgba(77, 163, 255, 0.28)",
    auroraMid: "rgba(79, 208, 138, 0.14)",
    auroraOuter: "rgba(145, 110, 255, 0.09)",
    auroraEdge: "rgba(77, 163, 255, 0)",
    spotlightInner: "rgba(77, 163, 255, 0.216)",
    spotlightEdge: "rgba(79, 208, 138, 0)",
    nodeA: [77, 163, 255],
    nodeB: [79, 208, 138],
    lineA: [77, 163, 255],
    lineB: [79, 208, 138],
    pointerLine: [77, 163, 255],
    ripple: [77, 163, 255],
  },
};

const mountedCanvases = new WeakMap();

/**
 * Format an RGB triplet and alpha into a CSS ``rgba()`` string.
 *
 * Parameters
 * ----------
 * rgb
 *     Three-element array ``[r, g, b]``.
 * alpha
 *     Opacity in ``0..1``.
 *
 * Returns
 * -------
 * CSS color string.
 */
function rgba(rgb, alpha) {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.toFixed(3)})`;
}

/**
 * Target particle count scaled by viewport area and capped for 60fps.
 *
 * Parameters
 * ----------
 * width
 *     Viewport width in CSS pixels.
 * height
 *     Viewport height in CSS pixels.
 *
 * Returns
 * -------
 * Particle count between ``MIN_PARTICLES`` and ``MAX_PARTICLES``.
 */
function targetCount(width, height) {
  const scaled = Math.round((width * height) / 22000);
  return Math.max(MIN_PARTICLES, Math.min(MAX_PARTICLES, scaled));
}

/**
 * Create a particle positioned within the viewport.
 *
 * Parameters
 * ----------
 * width
 *     Viewport width in CSS pixels.
 * height
 *     Viewport height in CSS pixels.
 * index
 *     Particle index used to stratify starting positions.
 * total
 *     Total particle count.
 *
 * Returns
 * -------
 * Particle state object.
 */
function createParticle(width, height, index, total) {
  const cols = Math.max(1, Math.ceil(Math.sqrt((total * width) / Math.max(1, height))));
  const rows = Math.max(1, Math.ceil(total / cols));
  const col = index % cols;
  const row = Math.floor(index / cols) % rows;
  const cellW = width / cols;
  const cellH = height / rows;
  const angle = Math.random() * Math.PI * 2;
  const speed = 0.18 + Math.random() * 0.28;
  return {
    x: (col + 0.15 + Math.random() * 0.7) * cellW,
    y: (row + 0.15 + Math.random() * 0.7) * cellH,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    radius: 1.5 + Math.random() * 1.6,
    tone: index % 2,
    alpha: 0.42 + Math.random() * 0.36,
    phase: Math.random() * Math.PI * 2,
  };
}

/**
 * Determine the active color palette from ``<html data-theme>`` and
 * ``prefers-color-scheme: dark``.
 *
 * Parameters
 * ----------
 * doc
 *     The document.
 * darkMql
 *     MediaQueryList for ``(prefers-color-scheme: dark)``, or nullish.
 *
 * Returns
 * -------
 * Palette object for light or dark mode.
 */
function activePalette(doc, darkMql) {
  const attr = doc.documentElement?.dataset?.theme;
  const theme = attr === "light" || attr === "dark" ? attr : "system";
  return isDark(theme, Boolean(darkMql?.matches)) ? PALETTES.dark : PALETTES.light;
}

/**
 * Mount the interactive ambient ``<canvas class="bg-canvas">`` onto
 * ``doc.body``. Reuses an existing canvas if present, safely no-ops when 2D
 * context is unavailable, keeps desktop mouse interaction active even under
 * ``prefers-reduced-motion: reduce`` (with calmer ambient drift), draws a
 * single static frame on coarse-pointer/mobile screens, and pauses animation
 * while ``doc.hidden`` is true or any ``<dialog open>`` is present.
 *
 * Parameters
 * ----------
 * doc
 *     The document to mount onto.
 *
 * Returns
 * -------
 * Handle object ``{ destroy, pause, resume }``.
 */
export function mountInteractiveBg(doc) {
  if (!doc || !doc.body) return { destroy() {}, pause() {}, resume() {} };

  let canvas = doc.querySelector("canvas.bg-canvas");
  const created = !canvas;
  if (!canvas) {
    canvas = doc.createElement("canvas");
    canvas.className = "bg-canvas";
    canvas.setAttribute("aria-hidden", "true");
    doc.body.prepend(canvas);
  } else {
    canvas.setAttribute("aria-hidden", "true");
  }

  const existing = mountedCanvases.get(canvas);
  if (existing) return existing;

  canvas.style.position = "fixed";
  canvas.style.inset = "0";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.pointerEvents = "none";
  canvas.style.zIndex = "-1";

  let ctx = null;
  try {
    ctx = canvas.getContext?.("2d") || null;
  } catch {
    ctx = null;
  }
  if (!ctx) {
    return {
      pause() {},
      resume() {},
      destroy() {
        if (created) canvas.remove();
      },
    };
  }

  const win = doc.defaultView || globalThis;
  const darkMql = win.matchMedia?.("(prefers-color-scheme: dark)") || null;
  const motionMql = win.matchMedia?.("(prefers-reduced-motion: reduce)") || null;
  const reducedMotion = Boolean(motionMql?.matches);
  const isMobile = Boolean(win.matchMedia?.("(pointer: coarse)").matches || (win.innerWidth || 1024) <= 640);
  const driftScale = reducedMotion ? 0.25 : 1;

  let width = 1024;
  let height = 768;
  let dpr = 1;
  let particles = [];
  const ripples = [];

  let targetX = 0;
  let targetY = 0;
  let cursorX = 0;
  let cursorY = 0;
  let pointerMoved = false;
  let rafId = null;
  let lastTime = 0;
  let paused = false;
  let destroyed = false;

  const hasOpenDialog = () => Boolean(doc.querySelector?.("dialog[open]"));
  const shouldPause = () => destroyed || isMobile || doc.hidden || paused || hasOpenDialog();

  const syncSize = () => {
    const prevW = width;
    const prevH = height;
    width = Math.max(1, win.innerWidth || doc.documentElement?.clientWidth || 1024);
    height = Math.max(1, win.innerHeight || doc.documentElement?.clientHeight || 768);
    dpr = Math.min(MAX_DPR, Math.max(1, Number(win.devicePixelRatio) || 1));

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform?.(dpr, 0, 0, dpr, 0, 0);

    if (!pointerMoved) {
      targetX = width * 0.5;
      targetY = height * 0.35;
      cursorX = targetX;
      cursorY = targetY;
    } else if (prevW > 0 && prevH > 0) {
      targetX = Math.min(width, Math.max(0, targetX));
      targetY = Math.min(height, Math.max(0, targetY));
      cursorX = Math.min(width, Math.max(0, cursorX));
      cursorY = Math.min(height, Math.max(0, cursorY));
    }

    const desired = targetCount(width, height);
    if (particles.length === 0) {
      particles = Array.from({ length: desired }, (_, i) => createParticle(width, height, i, desired));
    } else {
      for (const p of particles) {
        p.x = Math.min(width, Math.max(0, (p.x / Math.max(1, prevW)) * width));
        p.y = Math.min(height, Math.max(0, (p.y / Math.max(1, prevH)) * height));
      }
      while (particles.length < desired) {
        particles.push(createParticle(width, height, particles.length, desired));
      }
      if (particles.length > desired) {
        particles.length = desired;
      }
    }
  };

  const drawAurora = (palette) => {
    const outerRadius = Math.max(260, Math.min(460, Math.min(width, height) * 0.58));
    const grad = ctx.createRadialGradient(cursorX, cursorY, 0, cursorX, cursorY, outerRadius);
    if (grad) {
      grad.addColorStop(0, palette.auroraInner);
      grad.addColorStop(0.42, palette.auroraMid);
      grad.addColorStop(0.76, palette.auroraOuter);
      grad.addColorStop(1, palette.auroraEdge);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
    }

    if (pointerMoved) {
      const innerRadius = 135;
      const halo = ctx.createRadialGradient(cursorX, cursorY, 0, cursorX, cursorY, innerRadius);
      if (halo) {
        halo.addColorStop(0, palette.spotlightInner);
        halo.addColorStop(1, palette.spotlightEdge);
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(cursorX, cursorY, innerRadius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  const drawFrame = (now = 0, dt = 1) => {
    const palette = activePalette(doc, darkMql);
    ctx.clearRect(0, 0, width, height);

    drawAurora(palette);

    const linkDistSq = LINK_RADIUS * LINK_RADIUS;
    const pointerDistSq = POINTER_RADIUS * POINTER_RADIUS;

    // Update particles when animating.
    if (dt > 0) {
      cursorX += (targetX - cursorX) * Math.min(1, LERP_FACTOR * dt);
      cursorY += (targetY - cursorY) * Math.min(1, LERP_FACTOR * dt);

      for (const p of particles) {
        p.x += p.vx * dt * driftScale;
        p.y += p.vy * dt * driftScale;
        p.phase += 0.025 * dt * driftScale;

        if (pointerMoved) {
          const dx = cursorX - p.x;
          const dy = cursorY - p.y;
          const dSq = dx * dx + dy * dy;
          if (dSq > 1024 && dSq < pointerDistSq) {
            const dist = Math.sqrt(dSq);
            const pull = (1 - dist / POINTER_RADIUS) * 0.028 * dt;
            p.x += (dx / dist) * pull * 16;
            p.y += (dy / dist) * pull * 16;
          }
        }

        if (p.x < 0) {
          p.x = 0;
          p.vx = Math.abs(p.vx);
        } else if (p.x > width) {
          p.x = width;
          p.vx = -Math.abs(p.vx);
        }
        if (p.y < 0) {
          p.y = 0;
          p.vy = Math.abs(p.vy);
        } else if (p.y > height) {
          p.y = height;
          p.vy = -Math.abs(p.vy);
        }
      }
    }

    // Draw particle-to-particle links.
    ctx.lineWidth = 1;
    for (let i = 0; i < particles.length; i += 1) {
      const a = particles[i];
      for (let j = i + 1; j < particles.length; j += 1) {
        const b = particles[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dSq = dx * dx + dy * dy;
        if (dSq < linkDistSq) {
          const strength = 1 - Math.sqrt(dSq) / LINK_RADIUS;
          const rgb = a.tone === 0 ? palette.lineA : palette.lineB;
          ctx.strokeStyle = rgba(rgb, strength * 0.24);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }

    // Draw cursor-to-particle links and nodes.
    for (const p of particles) {
      let proximity = 0;
      if (pointerMoved) {
        const dx = cursorX - p.x;
        const dy = cursorY - p.y;
        const dSq = dx * dx + dy * dy;
        if (dSq < pointerDistSq) {
          proximity = 1 - Math.sqrt(dSq) / POINTER_RADIUS;
          ctx.lineWidth = 0.8 + proximity * 0.7;
          ctx.strokeStyle = rgba(palette.pointerLine, Math.min(0.85, proximity * 0.65));
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(cursorX, cursorY);
          ctx.stroke();
        }
      }

      const pulse = dt > 0 ? Math.sin(p.phase + now * 0.0005) * 0.12 : 0;
      const nodeRgb = p.tone === 0 ? palette.nodeA : palette.nodeB;
      const nodeAlpha = Math.min(0.95, Math.max(0.25, p.alpha + pulse + proximity * 0.38));
      const nodeRadius = p.radius + proximity * 0.9;
      ctx.fillStyle = rgba(nodeRgb, nodeAlpha);
      ctx.beginPath();
      ctx.arc(p.x, p.y, nodeRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Update and draw click ripples.
    for (let i = ripples.length - 1; i >= 0; i -= 1) {
      const r = ripples[i];
      if (dt > 0) {
        r.radius += (2.4 + (1 - r.radius / r.maxRadius) * 2.6) * dt;
        r.alpha = r.startAlpha * (1 - r.radius / r.maxRadius);
      }
      if (r.radius >= r.maxRadius || r.alpha <= 0.01) {
        ripples.splice(i, 1);
        continue;
      }
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = rgba(palette.ripple, r.alpha);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();
    }
  };

  const stopLoop = () => {
    if (rafId !== null) {
      win.cancelAnimationFrame?.(rafId);
      rafId = null;
    }
  };

  const tick = (now = 0) => {
    if (shouldPause()) {
      rafId = null;
      return;
    }
    const dt = lastTime ? Math.min(50, Math.max(0, now - lastTime)) / 16.6667 : 1;
    lastTime = now;
    drawFrame(now, dt);
    if (!shouldPause() && typeof win.requestAnimationFrame === "function") {
      rafId = win.requestAnimationFrame(tick);
    } else {
      rafId = null;
    }
  };

  const startLoop = () => {
    if (shouldPause() || rafId !== null) return;
    if (typeof win.requestAnimationFrame !== "function") {
      drawFrame(0, 0);
      return;
    }
    lastTime = 0;
    rafId = win.requestAnimationFrame(tick);
  };

  const syncPause = () => {
    if (shouldPause()) stopLoop();
    else startLoop();
  };

  const onPointerMove = (event) => {
    if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
    targetX = Math.min(width, Math.max(0, event.clientX));
    targetY = Math.min(height, Math.max(0, event.clientY));
    if (!pointerMoved) {
      pointerMoved = true;
    }
  };

  const onPointerDown = (event) => {
    const rx = Number.isFinite(event.clientX) ? Math.min(width, Math.max(0, event.clientX)) : cursorX;
    const ry = Number.isFinite(event.clientY) ? Math.min(height, Math.max(0, event.clientY)) : cursorY;
    targetX = rx;
    targetY = ry;
    pointerMoved = true;
    if (ripples.length >= MAX_RIPPLES) ripples.shift();
    ripples.push({ x: rx, y: ry, radius: 6, maxRadius: 150, startAlpha: 0.55, alpha: 0.55 });
  };

  const onResize = () => {
    syncSize();
    if (isMobile || paused || hasOpenDialog() || typeof win.requestAnimationFrame !== "function") {
      drawFrame(0, 0);
    }
  };

  const onVisibilityChange = () => {
    syncPause();
  };

  const onThemeChange = () => {
    if (isMobile || paused || hasOpenDialog() || typeof win.requestAnimationFrame !== "function") {
      drawFrame(0, 0);
    }
  };

  const nodeHasDialog = (node) => Boolean(
    node && node.nodeType === 1 && (node.tagName === "DIALOG" || node.querySelector?.("dialog")),
  );

  syncSize();
  win.addEventListener("resize", onResize, { passive: true });
  doc.addEventListener("visibilitychange", onVisibilityChange);
  darkMql?.addEventListener?.("change", onThemeChange);

  let themeObserver = null;
  let dialogObserver = null;
  if (typeof win.MutationObserver === "function") {
    if (doc.documentElement) {
      themeObserver = new win.MutationObserver(onThemeChange);
      themeObserver.observe(doc.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    }
    if (!isMobile) {
      dialogObserver = new win.MutationObserver((mutations) => {
        for (const m of mutations) {
          if (m.type === "attributes" && m.target?.tagName === "DIALOG") {
            syncPause();
            return;
          }
          if (m.type === "childList") {
            const touched = [...(m.addedNodes || []), ...(m.removedNodes || [])].some(nodeHasDialog);
            if (touched) {
              syncPause();
              return;
            }
          }
        }
      });
      dialogObserver.observe(doc.body, { attributes: true, attributeFilter: ["open"], childList: true, subtree: true });
    }
  }

  if (isMobile || typeof win.requestAnimationFrame !== "function") {
    drawFrame(0, 0);
  } else {
    win.addEventListener("pointermove", onPointerMove, { passive: true });
    win.addEventListener("pointerdown", onPointerDown, { passive: true });
    if (shouldPause()) {
      drawFrame(0, 0);
    } else {
      startLoop();
    }
  }

  const handle = {
    pause() {
      paused = true;
      stopLoop();
    },
    resume() {
      paused = false;
      syncPause();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopLoop();
      win.removeEventListener("resize", onResize);
      win.removeEventListener("pointermove", onPointerMove);
      win.removeEventListener("pointerdown", onPointerDown);
      doc.removeEventListener("visibilitychange", onVisibilityChange);
      darkMql?.removeEventListener?.("change", onThemeChange);
      themeObserver?.disconnect();
      dialogObserver?.disconnect();
      mountedCanvases.delete(canvas);
      if (created) {
        canvas.remove();
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    },
  };

  mountedCanvases.set(canvas, handle);
  return handle;
}
