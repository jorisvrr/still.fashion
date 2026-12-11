// still. × Liquid Glass: which glass this device gets, and the signal that keeps the glass
// in step with the 3D model. Small and dependency-free; loaded on every page from the
// header partial. React and the official Liquid Glass components (src/glass/) load later,
// on idle, and only when this decides the device should get glass.
//
// Tiers (html[data-glass-tier]):
//   full  official glass; over the 3D model it refracts every new 3D frame
//   lite  official glass; over the 3D model it refracts the frame the model comes to rest on
//   off   the CSS materials (translucent fills + backdrop-filter): no React, no glass engine
//
// Force one with ?glass=full|lite|off (kept for this tab). The runtime governor in
// src/glass/island.jsx steps down (full → full at half cadence → lite → off) if frames
// run long, and remembers that for the rest of the session.

const KEY = 'still-glass';
const TIERS = ['full', 'lite', 'off'];
const root = document.documentElement;

function read(key) { try { return sessionStorage.getItem(key); } catch { return null; } }
function write(key, value) { try { sessionStorage.setItem(key, value); } catch { /* private mode */ } }

function decide() {
  const forced = new URLSearchParams(location.search).get('glass');
  if (TIERS.includes(forced)) { write(KEY, forced); write(`${KEY}-forced`, '1'); return { tier: forced, reason: 'forced by ?glass' }; }
  const saved = read(KEY);
  if (read(`${KEY}-forced`) && TIERS.includes(saved)) return { tier: saved, reason: 'forced earlier in this tab' };

  const mq = (q) => window.matchMedia(q).matches;
  if (typeof WebGL2RenderingContext === 'undefined') return { tier: 'off', reason: 'no WebGL 2' };
  if (mq('(prefers-reduced-transparency: reduce)')) return { tier: 'off', reason: 'reduced transparency' };
  if (mq('(prefers-contrast: more)')) return { tier: 'off', reason: 'more contrast' };
  if (navigator.connection?.saveData) return { tier: 'off', reason: 'data saver' };
  const memory = navigator.deviceMemory;
  const cores = navigator.hardwareConcurrency;
  let tier = 'full';
  let reason = 'capable device';
  if ((memory && memory <= 2) || (cores && cores <= 2)) { tier = 'off'; reason = 'low-end device'; }
  else if ((memory && memory <= 4) || (cores && cores <= 4)) { tier = 'lite'; reason = 'mid-range device'; }
  // A step down the governor took earlier in this session sticks.
  if (saved === 'off' || (saved === 'lite' && tier === 'full')) { tier = saved; reason = 'stepped down earlier this session'; }
  return { tier, reason };
}

const decision = decide();
let tier = decision.tier;
root.dataset.glassTier = tier;

const listeners = new Set();
const frameListeners = new Set();
const state = {
  get tier() { return tier; },
  reason: decision.reason,
  // The 3D canvas must keep its picture between frames for glass to read it.
  preserveBuffer: tier === 'full' || tier === 'lite',
  mounted: false,
  frames3D: 0,
  refreshes: 0,
  cadence: 1,
  steps: [],
  /** For diagnostics and the verify script: step down by hand. */
  stepDown: (to) => setGlassTier(to, 'by hand'),
};
window.__stillGlass = state;

export const glassTier = () => tier;
/** For MannequinStage({ preserveDrawingBuffer }): decided once, before the stage exists. */
export const glassPreservesBuffer = () => state.preserveBuffer;

/** Steps down (never up) and tells the island. */
export function setGlassTier(next, why) {
  if (TIERS.indexOf(next) <= TIERS.indexOf(tier)) return;
  tier = next;
  root.dataset.glassTier = tier;
  state.steps.push({ to: next, why, at: Math.round(performance.now()) });
  write(KEY, next);
  listeners.forEach((fn) => fn(tier));
}
export function onGlassTier(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** Call right after the 3D canvas has drawn a new frame. */
export function glass3DFrame() {
  state.frames3D++;
  const now = performance.now();
  frameListeners.forEach((fn) => fn(now));
}
export function onGlass3DFrame(fn) { frameListeners.add(fn); return () => frameListeners.delete(fn); }

// ——— Boot ———
// Glass waits until the page has loaded and the 3D model is on screen (or has failed, or is
// switched off), then for an idle moment: its engine compiles shaders and takes a picture of
// the page, and none of that may land on the first scroll or the model's first frame.
let markReady;
const ready = new Promise((resolve) => { markReady = resolve; });
/** The 3D model is showing, or will not be (fallback, motion off). Starts the glass. */
export function glass3DSettled() { markReady(); }

const has3D = () => !!document.querySelector('#hero-canvas, #viewer-canvas');
const loaded = new Promise((resolve) => {
  if (document.readyState === 'complete') resolve();
  else addEventListener('load', resolve, { once: true });
});
const idle = () => new Promise((resolve) => {
  if ('requestIdleCallback' in window) requestIdleCallback(() => resolve(), { timeout: 2000 });
  else setTimeout(resolve, 200);
});

async function boot() {
  if (tier === 'off') return;
  await loaded;
  if (has3D()) await Promise.race([ready, new Promise((r) => setTimeout(r, 8000))]);
  await idle();
  if (tier === 'off') return;
  try {
    const island = await import('../glass/island.jsx');
    if (tier === 'off') return;
    island.start({ state, glassTier, setGlassTier, onGlassTier, onGlass3DFrame });
  } catch (err) {
    console.warn('[still] glass unavailable:', err);
    setGlassTier('off', 'failed to load');
  }
}
boot();
