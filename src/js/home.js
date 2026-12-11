// Home hero: a sticky stage whose camera and turn are driven by scroll progress.
// The poster (a render of the same model) shows at once; three.js and the GLB
// load lazily and replace it in the same frame the first 3D image is drawn.

import { heroFrame, beatWindows, beatAmount, clamp01 } from './hero-path.js';
import { motionEnabled, setMotionEnabled, onMotionChange } from './motion-pref.js';
import { showLoading, showText } from '../brand/loader.js';
import { glass3DFrame, glass3DSettled, glassPreservesBuffer } from './glass.js';

const root = document.documentElement;
const story = document.getElementById('story');
const stage = document.getElementById('stage');
const canvas = document.getElementById('hero-canvas');
const poster = document.getElementById('poster');
const status = document.getElementById('hero-status');
const motionSwitch = document.getElementById('motion-switch');
const bar = document.getElementById('progress-bar');
const intro = stage.querySelector('.intro');
const beats = [...stage.querySelectorAll('[data-beat]')];
const windows = beatWindows();

// The poster is rendered with this framing (see scripts/capture-media.mjs).
const POSTER = { centerY: 0.5, viewHeight: 1.06, aspect: 1000 / 2040 };

let three = null;           // MannequinStage once ready
let loadStarted = false;
let queued = false;
let animated = motionEnabled();
const debug = { progress: 0, angleDeg: 0, state: 'loading', frames: 0 };
window.__stillHero = debug;

function setState(state) {
  stage.dataset.state = state;
  debug.state = state;
}

const bandQuery = window.matchMedia('(max-width: 700px), (max-aspect-ratio: 5/4)');
let layoutCache = null;

/** Where the head starts, and (on phones) the text band the model stays below. */
function layout(h) {
  if (layoutCache && layoutCache.h === h) return layoutCache.value;
  const introBottom = intro.offsetTop + intro.offsetHeight;
  let value;
  if (bandQuery.matches) {
    // Phones: every text beat sits in one band at the top. Measure the tallest.
    let band = introBottom;
    for (const el of beats) {
      const last = el.lastElementChild;
      band = Math.max(band, el.offsetTop + last.offsetTop + last.offsetHeight);
    }
    band += 12;
    stage.style.setProperty('--band', `${band}px`);
    value = { topInset: (band + 26) / h, headTop: (band + 14) / h };
  } else {
    stage.style.removeProperty('--band');
    value = { topInset: 0, headTop: Math.min(0.5, Math.max(0.27, (introBottom + 34) / h)) };
  }
  layoutCache = { h, value };
  return value;
}

function progress() {
  const range = story.offsetHeight - stage.offsetHeight;
  if (range <= 0) return 0;
  return clamp01(-story.getBoundingClientRect().top / range);
}

function placePoster(frame, w, h) {
  const scale = h / frame.viewHeight;                 // px per model unit
  const height = POSTER.viewHeight * scale;
  const width = height * POSTER.aspect;
  const topY = frame.centerY + frame.viewHeight / 2;  // model y at the top edge
  const top = (topY - (POSTER.centerY + POSTER.viewHeight / 2)) * scale;
  poster.style.width = `${width}px`;
  poster.style.height = `${height}px`;
  poster.style.transform = `translate3d(${(w - width) / 2}px, ${top}px, 0)`;
}

function draw() {
  queued = false;
  if (!animated) return;
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  const p = progress();
  const frame = heroFrame(p, w, h, layout(h));

  let drawn = false;
  if (three) {
    three.resize();
    three.setView(frame);
    drawn = three.render();
  }
  if (drawn) {
    glass3DFrame();
    if (stage.dataset.state !== 'ready') { setState('ready'); glass3DSettled(); }
  } else {
    placePoster(frame, w, h);
  }

  beats.forEach((el, i) => {
    const a = beatAmount(p, windows[i]);
    el.style.opacity = a.toFixed(3);
    el.style.transform = `translate3d(0, ${((1 - a) * 14).toFixed(2)}px, 0)`;
    el.style.visibility = a < 0.01 ? 'hidden' : 'visible';
  });
  bar.style.transform = `scaleX(${p.toFixed(4)})`;
  stage.style.setProperty('--hint', String(1 - clamp01(p / 0.04)));

  debug.progress = p;
  debug.angleDeg = (frame.angle * 180) / Math.PI;
  debug.frame = frame;
  debug.frames++;
  stage.dataset.angle = debug.angleDeg.toFixed(3);
}

function requestDraw() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(draw);
}

function showStatus(text, loading = false) {
  if (loading) showLoading(status, text);
  else showText(status, text);
  status.hidden = !text;
}

async function loadThree() {
  if (loadStarted) return;
  loadStarted = true;
  // Show the loading label only if loading takes a moment, then with progress.
  let labelShown = false;
  let percent = 0;
  const label = () => showStatus(`Loading 3D model… ${percent}%`, true);
  const timer = setTimeout(() => { labelShown = true; label(); }, 450);
  try {
    const mod = await import('./mannequin.js');
    if (!mod.hasWebGL2()) throw Object.assign(new Error('WebGL 2 unavailable'), { code: 'nowebgl' });
    const asset = await mod.loadMannequin((f) => {
      percent = Math.round(f * 100);
      if (labelShown) label();
    });
    const s = new mod.MannequinStage(canvas, {
      // Liquid Glass reads this canvas to refract the model; it must keep its picture.
      preserveDrawingBuffer: glassPreservesBuffer(),
      onContextLost: () => { three = null; setState('loading'); requestDraw(); },
      onContextRestored: () => { three = s; requestDraw(); },
    });
    s.setAsset(asset);
    three = s;
    clearTimeout(timer);
    showStatus('');
    requestDraw();
  } catch (err) {
    clearTimeout(timer);
    console.warn('[still] 3D unavailable:', err);
    useFallback(err.code === 'nowebgl'
      ? '3D isn’t available in this browser, so you’re seeing a still image.'
      : 'The 3D model couldn’t load, so you’re seeing a still image.');
  }
}

function useFallback(message) {
  setState('fallback');
  glass3DSettled();
  animated = false;
  root.classList.add('hero-static');
  root.classList.remove('motion-on');
  motionSwitch.hidden = true;
  showStatus(message);
  resetBeats();
}

function resetBeats() {
  beats.forEach((el) => {
    el.style.removeProperty('opacity');
    el.style.removeProperty('transform');
    el.style.removeProperty('visibility');
  });
  poster.style.removeProperty('width');
  poster.style.removeProperty('height');
  poster.style.removeProperty('transform');
}

function applyMotion(on) {
  animated = on && stage.dataset.state !== 'fallback';
  motionSwitch.setAttribute('aria-checked', String(on));
  if (!animated) {
    resetBeats();
    glass3DSettled();
    return;
  }
  loadThree();
  requestDraw();
}

motionSwitch.addEventListener('click', () => {
  const on = motionSwitch.getAttribute('aria-checked') !== 'true';
  setMotionEnabled(on);
  // The page changes height between layouts; keep the switch where the visitor is.
  window.scrollTo({ top: story.offsetTop, behavior: 'instant' });
  motionSwitch.focus({ preventScroll: true });
});
onMotionChange(applyMotion);

addEventListener('scroll', requestDraw, { passive: true });
addEventListener('resize', () => { layoutCache = null; requestDraw(); });
new ResizeObserver(() => { layoutCache = null; requestDraw(); }).observe(stage);
bandQuery.addEventListener?.('change', () => { layoutCache = null; requestDraw(); });
// Returning via back/forward (bfcache) restores scroll; redraw for it.
addEventListener('pageshow', requestDraw);
poster.addEventListener('load', requestDraw);

applyMotion(animated);
