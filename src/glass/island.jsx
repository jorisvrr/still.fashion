// still. × Liquid Glass: the React island. One small root renders the official components
// (./liquid-glass, copied verbatim from liquidglass.onemorethink.dev, MIT) into the site's
// existing elements through portals. The elements, their markup and their vanilla-JS
// behaviour stay as they are; the glass is drawn on a canvas behind each of them.
//
// Markup contract:
//   data-glass="clear" | "tinted"   GlassLayer on this element
//   data-glass="lens"               GlassLens on this tablist / radiogroup (the sliding lens)
//   data-glass-over3d              its backdrop includes the 3D canvas: refresh it with the 3D frames
//   data-glass-still                no swell under the pointer (bars, chips, sheets)
//   data-glass-pull                 hold and drag pulls it like gel (buttons)
//   data-glass-tint, data-glass-blur  clear glass: tint 0–1, frost in px
//
// Performance (see README, "Liquid Glass"):
//   · one engine and one WebGL 2 context for all glass (the library's own shared engine)
//   · hosts mount one per idle moment, the visible ones first; the others when they come near
//   · glass over the 3D model is told to read its backdrop again only when the 3D canvas has
//     drawn a new frame (full tier: every frame, or every other one under strain; lite tier:
//     the frame the model comes to rest on). Nothing is drawn while the model is still.
//   · glass out of view is not drawn (the library's own IntersectionObserver) and not refreshed
//   · a governor watches the frame pacing while the model moves and steps down
//     full → half cadence → lite → off

import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { getGlassEngine } from './liquid-glass/engine';
import { GlassLayer, GlassStyles } from './liquid-glass/glass-layer';
import { GlassLens } from './liquid-glass/glass-lens';

const STRAIN_MS = 21;        // 75th percentile of frame time above this, while the model moves, is "strained" (< ~48 fps)
const STRAIN_WINDOWS = 2;    // consecutive strained windows before a step down
const WINDOW = 90;           // frames per window
const SETTLE_MS = 90;        // after the last 3D frame: one more refresh, for the frame it rests on

const num = (v, d) => (v === undefined || v === '' || Number.isNaN(+v) ? d : +v);
const idle = (timeout = 300) => new Promise((resolve) => {
  if ('requestIdleCallback' in window) requestIdleCallback(() => resolve(), { timeout });
  else setTimeout(resolve, 32);
});
const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

// ——— A tiny store of mounted hosts ———
function createStore() {
  let hosts = [];
  const subs = new Set();
  return {
    add(h) { hosts = [...hosts, h]; subs.forEach((f) => f()); },
    get: () => hosts,
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
  };
}

const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
function useReducedMotion() {
  return useSyncExternalStore(
    (f) => { reducedQuery.addEventListener('change', f); return () => reducedQuery.removeEventListener('change', f); },
    () => reducedQuery.matches,
  );
}

function Layer({ host }) {
  const reduced = useReducedMotion();
  const still = reduced || 'glassStill' in host.dataset;
  return createPortal(
    <GlassLayer
      material={host.dataset.glass === 'tinted' ? 'tinted' : 'clear'}
      tint={num(host.dataset.glassTint, 0.6)}
      blur={num(host.dataset.glassBlur, 0)}
      swell={!still}
      pull={!still && 'glassPull' in host.dataset}
    />,
    host,
  );
}

/** The options of a tablist or radiogroup, and the selected one. */
const optionsOf = (host) => [...host.querySelectorAll('[role="tab"], [role="radio"]')];
const selectedOf = (host) => optionsOf(host).findIndex((o) => o.getAttribute('aria-selected') === 'true' || o.getAttribute('aria-checked') === 'true');

/** GlassLens needs the flat highlight inside the selected option; the site's own JS only sets ARIA. */
function placeHighlight(host) {
  const options = optionsOf(host);
  const i = selectedOf(host);
  let hl = host.querySelector(':scope [data-glass-highlight]');
  if (i < 0) { hl?.remove(); return; }
  if (!hl) {
    hl = document.createElement('span');
    hl.className = 'glass-highlight';
    hl.setAttribute('data-glass-highlight', '');
    hl.setAttribute('aria-hidden', 'true');
  }
  if (hl.parentElement !== options[i]) options[i].prepend(hl);
}

function Lens({ host }) {
  const [value, setValue] = useState(() => selectedOf(host));
  useEffect(() => {
    host.dataset.glassLens = '';
    const sync = () => { placeHighlight(host); setValue(selectedOf(host)); };
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(host, { subtree: true, attributes: true, attributeFilter: ['aria-selected', 'aria-checked'] });
    return () => {
      mo.disconnect();
      delete host.dataset.glassLens;
      host.querySelectorAll('[data-glass-highlight]').forEach((n) => n.remove());
    };
  }, [host]);
  return createPortal(<GlassLens value={value < 0 ? null : value} />, host);
}

function Glass({ store }) {
  const hosts = useSyncExternalStore(store.subscribe, store.get);
  return (
    <>
      <GlassStyles />
      {hosts.map((h, i) => (h.dataset.glass === 'lens' ? <Lens key={i} host={h} /> : <Layer key={i} host={h} />))}
    </>
  );
}

export function start(api) {
  const { state } = api;
  const all = [...document.querySelectorAll('body [data-glass]')];
  if (!all.length) return;

  // The engine compiles its shaders here, on its own idle moment, before any glass mounts.
  if (!getGlassEngine()) { api.setGlassTier('off', 'glass engine unavailable'); return; }

  const container = document.createElement('div');
  container.id = 'glass-island';
  container.style.display = 'contents';
  document.body.append(container);
  const store = createStore();
  const root = createRoot(container);
  root.render(<Glass store={store} />);
  state.mounted = true;
  state.mountedAt = Math.round(performance.now());
  document.documentElement.classList.add('glass-on');

  // ——— Mount near the viewport, one host per idle moment ———
  const near = new Map();
  const mounted = new Set();
  const queue = [];
  let pumping = false;
  const pump = async () => {
    if (pumping) return;
    pumping = true;
    while (queue.length && api.glassTier() !== 'off') {
      const h = queue.shift();
      if (mounted.has(h)) continue;
      await idle();
      h.setAttribute('data-glass-host', '');
      mounted.add(h);
      store.add(h);
      await frame();
    }
    pumping = false;
  };
  const io = new IntersectionObserver((entries) => {
    // Nearest first: what is on screen now mounts before what is coming.
    entries.sort((a, b) => Math.abs(a.boundingClientRect.top) - Math.abs(b.boundingClientRect.top));
    for (const e of entries) {
      near.set(e.target, e.isIntersecting);
      if (e.isIntersecting && !mounted.has(e.target) && !queue.includes(e.target)) queue.push(e.target);
    }
    pump();
  }, { rootMargin: '300px 0px' });
  all.forEach((h) => io.observe(h));

  // ——— Refraction of the 3D model, in step with its frames ———
  const over3D = all.filter((h) => 'glassOver3d' in h.dataset);
  const refresh = () => {
    let n = 0;
    for (const h of over3D) {
      if (!mounted.has(h) || !near.get(h)) continue;
      // The library's own signal: a scroll of a box that holds the glass makes it read the
      // page behind it again on its next frame. Nothing else listens: it does not bubble.
      h.dispatchEvent(new Event('scroll'));
      n++;
    }
    if (n) state.refreshes++;
  };
  let tick = 0;
  let settleTimer = 0;
  let last3D = -1e9;
  const stopFrames = api.onGlass3DFrame((now) => {
    if (api.glassTier() === 'full' && ++tick % state.cadence === 0) refresh();
    clearTimeout(settleTimer);
    settleTimer = setTimeout(refresh, SETTLE_MS);
    last3D = now;
    sample();
  });

  // ——— Governor ———
  // Measures the browser's real frame pacing (requestAnimationFrame), but only while the 3D
  // model is moving: that is when glass and 3D share the frame. (The time between 3D frames
  // alone says nothing: on the home page the model only draws when a scroll event arrives.)
  let sampling = false;
  let lastFrame = 0;
  let strained = 0;
  const samples = [];
  function sample() {
    if (sampling) return;
    sampling = true;
    lastFrame = 0;
    requestAnimationFrame(function loop(now) {
      if (now - last3D > 150 || document.hidden) { sampling = false; return; }
      if (lastFrame) govern(now - lastFrame, now);
      lastFrame = now;
      requestAnimationFrame(loop);
    });
  }
  function govern(dt, now) {
    if (dt <= 0 || dt > 250) return;
    samples.push(dt);
    if (samples.length < WINDOW) return;
    const sorted = samples.splice(0).sort((a, b) => a - b);
    const p75 = sorted[Math.floor(sorted.length * 0.75)];
    state.lastP75 = +p75.toFixed(2);
    strained = p75 > STRAIN_MS ? strained + 1 : 0;
    if (strained < STRAIN_WINDOWS) return;
    strained = 0;
    const why = `frames p75 ${p75.toFixed(1)} ms while the model moved`;
    if (api.glassTier() === 'full' && state.cadence === 1) {
      state.cadence = 2;
      state.steps.push({ to: 'full, half cadence', why, at: Math.round(now) });
    } else if (api.glassTier() === 'full') api.setGlassTier('lite', why);
    else api.setGlassTier('off', why);
  }

  // ——— Off: back to the CSS materials ———
  api.onGlassTier((t) => {
    if (t !== 'off') return;
    stopFrames();
    clearTimeout(settleTimer);
    io.disconnect();
    queue.length = 0;
    root.unmount();
    container.remove();
    all.forEach((h) => h.removeAttribute('data-glass-host'));
    document.documentElement.classList.remove('glass-on');
    state.mounted = false;
  });
}
