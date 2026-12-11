// Experience viewer (/experience): drag to turn, Front / Side / Back, details, an iOS-style sheet.
// Everything that moves is a spring, so any motion can be grabbed and redirected.

import { Spring, project, rubberband, VelocityTracker } from './spring.js';
import { motionEnabled, onMotionChange } from './motion-pref.js';
import { showLoading, showText } from '../brand/loader.js';
import { glass3DFrame, glass3DSettled, glassPreservesBuffer } from './glass.js';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const $ = (s) => document.querySelector(s);

const viewer = $('#viewer');
const viewport = $('#viewport');
const canvas = $('#viewer-canvas');
const poster = $('#viewer-poster');
// The chip's text lives in a span: the chip itself also holds its glass canvas.
const chip = $('#angle-label');
const resetButton = $('#reset');
const hint = $('#drag-hint');
const status = $('#viewer-status');
const sheet = $('#sheet');
const sheetHead = $('#sheet-head');
const grabber = $('#grabber');
const grabberLabel = $('#grabber-label');
const tabs = [...document.querySelectorAll('[role="tab"]')];
const indicator = $('.tab-indicator');
const viewButtons = [...document.querySelectorAll('[data-view]')];
const detailButtons = [...document.querySelectorAll('[data-detail]')];
const viewTitle = $('#view-title');
const viewText = $('#view-text');
const detailTitle = $('#detail-title');
const detailText = $('#detail-text');

const POSTER = { centerY: 0.5, viewHeight: 1.06, aspect: 1000 / 2040 };
const FULL = { centerX: 0, centerY: 0.505, viewHeight: 1.1, minWidth: 0.42 };

const VIEWS = {
  front: {
    angle: 0, label: 'Front', still: 'poster-front',
    text: 'The neckline, the shoulder line, and where each sleeve comes to an end.',
  },
  side: {
    angle: 90 * DEG, label: 'Side', still: 'poster-side',
    text: 'The volume through the body, and how the leg falls from hip to shoe.',
  },
  back: {
    angle: 180 * DEG, label: 'Back', still: 'poster-back',
    text: 'The room across the shoulders, and where the denim comes to rest at the heel.',
  },
};

const DETAILS = {
  collar: {
    title: 'Collar', still: 'detail-collar',
    angle: 0, frame: { centerX: 0, centerY: 0.835, viewHeight: 0.27 },
    text: 'A ribbed crewneck that sits close around the base of the neck. If a collar stands away from the neck or pulls into it, the size is usually off at the shoulders too.',
  },
  shoulders: {
    title: 'Shoulders', still: 'detail-side',
    angle: 55 * DEG, frame: { centerX: 0, centerY: 0.74, viewHeight: 0.4 },
    text: 'The seam is dropped on purpose, so it sits below the shoulder point. If it slides down past the top of the arm, the jumper is a size too big for the intended look.',
  },
  cuffs: {
    title: 'Cuffs', still: 'detail-cuff',
    angle: 0, frame: { centerX: -0.12, centerY: 0.545, viewHeight: 0.26 },
    text: 'The ribbed cuffs gather at the wrist and stop above the hand. Sleeves that cover the hand are a common sign to size down.',
  },
  waist: {
    title: 'Waist', still: 'detail-waist',
    angle: 0, frame: { centerX: 0, centerY: 0.585, viewHeight: 0.3 },
    text: 'The jumper’s ribbed hem ends at the waistband of the jeans, so the top button and belt loops stay just in view.',
  },
  hem: {
    title: 'Trouser hem', still: 'detail-hem',
    angle: 320 * DEG, frame: { centerX: 0, centerY: 0.11, viewHeight: 0.32 },
    text: 'The loose, full-length leg breaks over the shoe and stacks a little at the front. A shorter inseam would show more of the shoe.',
  },
  shoes: {
    title: 'Shoes', still: 'detail-shoes',
    angle: 30 * DEG, frame: { centerX: 0, centerY: 0.06, viewHeight: 0.22 },
    text: 'Low-top sneakers with gum soles. From the front and side you can see how much of the shoe the trouser hem covers.',
  },
};

// ——— State ———
let reduce = !motionEnabled();
let three = null;
let fallback = false;
let detail = null;
let dragging = false;
let sheetDragging = false;

const angle = new Spring(0, { dampingRatio: 1, response: 0.55 });
const fx = new Spring(FULL.centerX, { dampingRatio: 1, response: 0.5 });
const fy = new Spring(FULL.centerY, { dampingRatio: 1, response: 0.5 });
const fh = new Spring(FULL.viewHeight, { dampingRatio: 1, response: 0.5 });
const sheetVisible = new Spring(0, { dampingRatio: 1, response: 0.35 });
let detents = { low: 240, high: 460 };
let detent = 'low';
let target = FULL;

window.__stillViewer = {
  get angleDeg() { return angle.value / DEG; },
  get targetDeg() { return angle.target / DEG; },
  get detail() { return detail; },
  get detent() { return detent; },
  get state() { return viewer.dataset.state; },
  get frame() { return { x: fx.value, y: fy.value, h: fh.value }; },
  get animating() { return running; },
};

// ——— Geometry ———
function measureDetents() {
  const h = viewer.clientHeight;
  const head = sheetHead.offsetHeight;
  const low = Math.round(Math.min(Math.max(h * 0.31, head + 150), head + 190));
  const high = Math.round(Math.max(low + 120, Math.min(h * 0.64, h - 150)));
  detents = { low, high };
  sheet.style.height = `${high}px`;
  sheet.style.setProperty('--head', `${head}px`);
  if (!sheetDragging) sheetVisible.set(detents[detent]);
}

function cameraFor(content) {
  const w = viewport.clientWidth;
  const h = viewport.clientHeight;
  const covered = Math.min(sheetVisible.value, h - 80);
  const toolbar = 56; // keep the head clear of the top buttons
  const avail = Math.max(120, h - covered - toolbar);
  let vh = content.viewHeight;
  if (content.minWidth) vh = Math.max(vh, content.minWidth / (w / avail));
  const scale = avail / vh;
  return {
    centerX: content.centerX,
    centerY: content.centerY - ((covered - toolbar) / 2) / scale,
    viewHeight: h / scale,
    scale,
  };
}

// ——— Rendering ———
let running = false;
let last = 0;

function kick() {
  if (running) return;
  running = true;
  last = 0;
  requestAnimationFrame(tick);
}

function tick(t) {
  const dt = last ? (t - last) / 1000 : 1 / 60;
  last = t;
  if (!dragging) angle.step(dt);
  fx.step(dt); fy.step(dt); fh.step(dt);
  if (!sheetDragging) sheetVisible.step(dt);
  draw();
  const active = dragging || sheetDragging ||
    !angle.settled || !fx.settled || !fy.settled || !fh.settled || !sheetVisible.settled;
  if (active) requestAnimationFrame(tick);
  else { running = false; settle(); }
}

function draw() {
  sheet.style.transform = `translate3d(0, ${(detents.high - sheetVisible.value).toFixed(2)}px, 0)`;
  const cam = cameraFor({ centerX: fx.value, centerY: fy.value, viewHeight: fh.value, minWidth: target.minWidth });
  if (three) {
    three.resize();
    three.setView({ angle: angle.value, centerX: cam.centerX, centerY: cam.centerY, viewHeight: cam.viewHeight });
    if (three.render()) {
      glass3DFrame();
      if (viewer.dataset.state === 'loading') { viewer.dataset.state = 'ready'; glass3DSettled(); }
    }
  } else if (!fallback) {
    placePoster(cam);
  }
  updateReadouts();
}

function placePoster(cam) {
  const w = viewport.clientWidth;
  const height = POSTER.viewHeight * cam.scale;
  const width = height * POSTER.aspect;
  const top = (cam.centerY + cam.viewHeight / 2 - (POSTER.centerY + POSTER.viewHeight / 2)) * cam.scale;
  const left = w / 2 - width / 2 - cam.centerX * cam.scale;
  poster.style.width = `${width}px`;
  poster.style.height = `${height}px`;
  poster.style.transform = `translate3d(${left}px, ${top}px, 0)`;
}

/** Runs when everything has come to rest: sizes the scrollable panel to what's visible. */
function settle() {
  sheet.style.setProperty('--visible', `${Math.round(sheetVisible.value)}px`);
  viewer.style.setProperty('--sheet-visible', `${Math.round(sheetVisible.value)}px`);
}

// ——— Readouts ———
const wrapDeg = (rad) => ((Math.round(rad / DEG) % 360) + 360) % 360;

function nearestView(rad) {
  const d = wrapDeg(rad);
  for (const [key, v] of Object.entries(VIEWS)) {
    const vd = Math.round(v.angle / DEG);
    const diff = Math.min(Math.abs(d - vd), 360 - Math.abs(d - vd));
    if (diff <= 2) return key;
  }
  return null;
}

let lastReadout = '';
function updateReadouts() {
  // Labels follow the target, so they settle on what the visitor asked for.
  const deg = wrapDeg(dragging ? angle.value : angle.target);
  const view = detail ? null : nearestView(dragging ? angle.value : angle.target);
  const label = detail ? DETAILS[detail].title : view ? VIEWS[view].label : `${deg}°`;
  const key = `${deg}|${label}|${view}`;
  if (key === lastReadout) return;
  lastReadout = key;
  chip.textContent = label;
  if (!fallback) {
    viewport.setAttribute('aria-valuenow', String(deg));
    viewport.setAttribute('aria-valuetext', view ? `${VIEWS[view].label} view` : `Turned ${deg} degrees`);
  }
  viewButtons.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.view === view)));
  // One tab stop for the radiogroup: the checked option, or the first when none is.
  const focusable = viewButtons.find((b) => b.dataset.view === view) || viewButtons[0];
  viewButtons.forEach((b) => { b.tabIndex = b === focusable ? 0 : -1; });
  if (view) {
    viewTitle.textContent = VIEWS[view].label;
    viewText.textContent = VIEWS[view].text;
  } else if (!detail) {
    viewTitle.textContent = `Turned ${deg}°`;
    viewText.textContent = 'Use Front, Side or Back to line up a view, or Reset to return to the front.';
  }
}

// ——— Actions ———
function shortest(from, to) {
  let d = (to - from) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return from + d;
}

function turnTo(rad, velocity) {
  angle.configure({ dampingRatio: 1, response: 0.55 });
  const goal = shortest(angle.value, rad);
  if (reduce) angle.set(goal); else angle.to(goal, velocity);
  kick();
}

function frameTo(content) {
  target = content;
  for (const [s, v] of [[fx, content.centerX], [fy, content.centerY], [fh, content.viewHeight]]) {
    if (reduce) s.set(v); else s.to(v);
  }
  kick();
}

function showStill(name) {
  if (!fallback) return;
  poster.src = `/media/${name}.webp`;
}

function selectView(key) {
  clearDetail();
  turnTo(VIEWS[key].angle);
  frameTo(FULL);
  showStill(VIEWS[key].still);
  hideHint();
}

function clearDetail() {
  detail = null;
  detailButtons.forEach((b) => b.setAttribute('aria-pressed', 'false'));
  detailTitle.textContent = 'Pick a detail';
  detailText.textContent = 'The camera moves in and turns to the angle where that part of the fit is easiest to judge.';
  viewer.classList.remove('has-detail');
}

function selectDetail(key) {
  if (detail === key) { selectView('front'); return; }
  detail = key;
  const d = DETAILS[key];
  detailButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.detail === key)));
  detailTitle.textContent = d.title;
  detailText.textContent = d.text;
  viewer.classList.add('has-detail');
  turnTo(d.angle);
  frameTo(d.frame);
  showStill(d.still);
  lastReadout = '';
  hideHint();
}

function reset() {
  selectView('front');
}

let hintHidden = false;
function hideHint() {
  if (hintHidden) return;
  hintHidden = true;
  hint.classList.add('is-hidden');
}

viewButtons.forEach((b, i) => {
  b.addEventListener('click', () => selectView(b.dataset.view));
  // Radiogroup keys: arrows move the choice and the focus together.
  b.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = viewButtons[(i + step + viewButtons.length) % viewButtons.length];
    selectView(next.dataset.view);
    next.focus();
  });
});
detailButtons.forEach((b) => b.addEventListener('click', () => selectDetail(b.dataset.detail)));
resetButton.addEventListener('click', reset);

// ——— Turning by drag ———
const tracker = new VelocityTracker();
let pointer = null;

viewport.addEventListener('pointerdown', (e) => {
  if (fallback || (e.pointerType === 'mouse' && e.button !== 0)) return;
  pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, start: angle.value, pending: true };
});

viewport.addEventListener('pointermove', (e) => {
  if (!pointer || e.pointerId !== pointer.id) return;
  const dx = e.clientX - pointer.x;
  const dy = e.clientY - pointer.y;
  if (pointer.pending) {
    // Decide the direction once, after a small threshold. Vertical belongs to the page.
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { pointer = null; return; }
    if (Math.abs(dx) < 7) return;
    pointer.pending = false;
    pointer.x = e.clientX;
    pointer.start = angle.value; // grab the model where it is, mid-motion included
    angle.set(angle.value);
    dragging = true;
    viewport.setPointerCapture(e.pointerId);
    viewer.classList.add('is-dragging');
    if (detail) { /* keep the detail framing while turning around it */ }
    tracker.reset();
    hideHint();
    kick();
  }
  const cam = cameraFor({ centerX: fx.value, centerY: fy.value, viewHeight: fh.value, minWidth: target.minWidth });
  // Roughly 1:1 at the body's surface: half a body width of drag ≈ one radian.
  const perRadian = Math.max(60, 0.17 * cam.scale);
  const value = pointer.start - (e.clientX - pointer.x) / perRadian;
  angle.set(value);
  tracker.add(value, e.timeStamp || performance.now());
});

function endDrag(e, cancelled) {
  if (!pointer || (e && e.pointerId !== pointer.id)) return;
  const wasDragging = dragging;
  pointer = null;
  dragging = false;
  viewer.classList.remove('is-dragging');
  if (!wasDragging) return;
  const v = cancelled || reduce ? 0 : tracker.velocity();
  if (v) {
    // Coast to where the flick is heading, handing over the release velocity.
    angle.configure({ dampingRatio: 1, response: 0.7 }).to(angle.value + project(v, 0.995) * 0.5, v);
  }
  lastReadout = '';
  kick();
}
viewport.addEventListener('pointerup', (e) => endDrag(e, false));
viewport.addEventListener('pointercancel', (e) => endDrag(e, true));
// Only the viewport's own capture ends a drag. On touch the browser first gives
// implicit capture to the element under the finger (the canvas); taking it over
// fires a bubbling lostpointercapture from that child, which must be ignored.
viewport.addEventListener('lostpointercapture', (e) => { if (e.target === viewport) endDrag(e, false); });

// ——— Turning by keyboard ———
viewport.addEventListener('keydown', (e) => {
  if (fallback) {
    const order = ['front', 'side', 'back'];
    const current = order.indexOf(nearestView(angle.target) || 'front');
    const move = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (move) { e.preventDefault(); selectView(order[(current + move + 3) % 3]); }
    else if (e.key === 'Home') { e.preventDefault(); reset(); }
    return;
  }
  const step = { ArrowLeft: -15, ArrowDown: -15, ArrowRight: 15, ArrowUp: 15, PageDown: -90, PageUp: 90 }[e.key];
  if (step !== undefined) {
    e.preventDefault();
    angle.configure({ dampingRatio: 1, response: 0.45 });
    const goal = angle.target + step * DEG;
    if (reduce) angle.set(goal); else angle.to(goal);
    lastReadout = '';
    hideHint();
    kick();
  } else if (e.key === 'Home') {
    e.preventDefault();
    reset();
  } else if (e.key === 'Escape' && detail) {
    e.preventDefault();
    selectView('front');
  }
});

// ——— Sheet ———
function setDetent(name, velocity) {
  detent = name;
  const expanded = name === 'high';
  grabber.setAttribute('aria-expanded', String(expanded));
  grabberLabel.textContent = expanded ? 'Collapse panel' : 'Expand panel';
  sheet.dataset.detent = name;
  const strong = Math.abs(velocity || 0) > 400;
  sheetVisible.configure({ dampingRatio: strong ? 0.86 : 1, response: 0.34 });
  if (reduce) sheetVisible.set(detents[name]); else sheetVisible.to(detents[name], velocity);
  // Grow the scroll area up front when opening, so content is ready when it arrives.
  if (expanded) sheet.style.setProperty('--visible', `${detents.high}px`);
  kick();
}

grabber.addEventListener('click', () => {
  if (suppressClick) return;
  setDetent(detent === 'high' ? 'low' : 'high');
});

const sheetTracker = new VelocityTracker();
let sheetPointer = null;
let suppressClick = false;

sheetHead.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  sheetPointer = { id: e.pointerId, y: e.clientY, start: sheetVisible.value, pending: true };
  suppressClick = false;
});
sheetHead.addEventListener('pointermove', (e) => {
  if (!sheetPointer || e.pointerId !== sheetPointer.id) return;
  const dy = e.clientY - sheetPointer.y;
  if (sheetPointer.pending) {
    if (Math.abs(dy) < 6) return;
    sheetPointer.pending = false;
    sheetPointer.y = e.clientY;
    sheetPointer.start = sheetVisible.value; // grab it mid-flight
    sheetDragging = true;
    suppressClick = true;
    sheetHead.setPointerCapture(e.pointerId);
    sheetTracker.reset();
    sheet.style.setProperty('--visible', `${detents.high}px`);
    kick();
  }
  let v = sheetPointer.start - (e.clientY - sheetPointer.y);
  const { low, high } = detents;
  if (v > high) v = high + rubberband(v - high, viewer.clientHeight);
  if (v < low) v = low - rubberband(low - v, viewer.clientHeight);
  sheetVisible.set(v);
  sheetTracker.add(v, e.timeStamp || performance.now());
});
function endSheetDrag(e) {
  if (!sheetPointer || (e && e.pointerId !== sheetPointer.id)) return;
  const was = sheetDragging;
  sheetPointer = null;
  sheetDragging = false;
  if (!was) return;
  const v = reduce ? 0 : sheetTracker.velocity();
  const projected = sheetVisible.value + project(v, 0.99);
  const name = Math.abs(projected - detents.high) < Math.abs(projected - detents.low) ? 'high' : 'low';
  setDetent(name, v);
  // A drag ends with pointerup and then a click on the element underneath; swallow it.
  setTimeout(() => { suppressClick = false; }, 0);
}
sheetHead.addEventListener('pointerup', endSheetDrag);
sheetHead.addEventListener('pointercancel', endSheetDrag);
sheetHead.addEventListener('click', (e) => {
  if (suppressClick) { e.stopPropagation(); e.preventDefault(); }
}, true);

// ——— Tabs ———
function selectTab(tab, focus) {
  const from = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
  const to = tabs.indexOf(tab);
  if (from === to) return;
  tabs.forEach((t, i) => {
    const on = i === to;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
  });
  indicator.style.transform = `translateX(${to * 100}%)`;
  const panel = document.getElementById(tab.getAttribute('aria-controls'));
  panel.scrollTop = 0;
  // The new panel arrives from the side of the tab that was chosen.
  const dir = to > from ? 1 : -1;
  panel.getAnimations?.().forEach((a) => a.cancel());
  panel.animate?.(
    reduce
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ opacity: 0, transform: `translate3d(${dir * 28}px,0,0)` }, { opacity: 1, transform: 'none' }],
    { duration: reduce ? 140 : 340, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
  );
  if (to > 0 && detent === 'low') setDetent('high');
  if (focus) tab.focus();
}
tabs.forEach((tab) => {
  tab.addEventListener('click', () => { if (!suppressClick) selectTab(tab); });
  tab.addEventListener('keydown', (e) => {
    const i = tabs.indexOf(tab);
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    selectTab(tabs[(next + tabs.length) % tabs.length], true);
  });
});

// ——— Loading ———
function showStatus(text, loading = false) {
  if (loading) showLoading(status, text);
  else showText(status, text);
}

async function load() {
  let labelShown = false;
  let percent = 0;
  const timer = setTimeout(() => { labelShown = true; showStatus(`Loading 3D model… ${percent}%`, true); }, 450);
  try {
    const mod = await import('./mannequin.js');
    if (!mod.hasWebGL2()) throw Object.assign(new Error('WebGL 2 unavailable'), { code: 'nowebgl' });
    const asset = await mod.loadMannequin((f) => {
      percent = Math.round(f * 100);
      if (labelShown) showStatus(`Loading 3D model… ${percent}%`, true);
    });
    const s = new mod.MannequinStage(canvas, {
      // Liquid Glass reads this canvas to refract the model; it must keep its picture.
      preserveDrawingBuffer: glassPreservesBuffer(),
      onContextLost: () => { three = null; viewer.dataset.state = 'loading'; kick(); },
      onContextRestored: () => { three = s; kick(); },
    });
    s.setAsset(asset);
    three = s;
    clearTimeout(timer);
    showStatus('');
    kick();
  } catch (err) {
    clearTimeout(timer);
    console.warn('[still] 3D unavailable:', err);
    useStills(err.code === 'nowebgl'
      ? 'Still images: 3D isn’t available in this browser.'
      : 'Still images: the 3D model couldn’t load.');
  }
}

function useStills(message) {
  glass3DSettled();
  fallback = true;
  viewer.dataset.state = 'fallback';
  viewport.setAttribute('role', 'img');
  for (const a of ['aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext']) viewport.removeAttribute(a);
  viewport.setAttribute('aria-label', 'Still image of the model. Use Front, Side and Back, or the arrow keys, to change the view.');
  poster.style.removeProperty('width');
  poster.style.removeProperty('height');
  poster.style.removeProperty('transform');
  showStatus(message);
  hideHint();
  angle.set(shortest(0, angle.target));
  kick();
}

// ——— Setup ———
onMotionChange((on) => { reduce = !on; });
new ResizeObserver(() => { measureDetents(); kick(); }).observe(viewer);
measureDetents();
settle();
draw();
load();
