// The home hero as a pure function of normalised scroll progress p ∈ [0, 1].
// Nothing accumulates between frames: any p (fast jumps, scrolling up, resizes,
// returning with the back button) always gives the same view.

export const TAU = Math.PI * 2;
export const clamp01 = (v) => Math.max(0, Math.min(1, v));
export const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (t) => t * t * (3 - 2 * t);

// The turn and the camera's descent share one curve, so they read as one move.
export const MOTION_START = 0.06;
export const MOTION_END = 0.92;

/** Eased motion amount for progress p: 0 until MOTION_START, 1 from MOTION_END. */
export function motion(p) {
  return smoothstep(clamp01((p - MOTION_START) / (MOTION_END - MOTION_START)));
}

/** Exactly one full turn. Returns 0 (not 2π) once complete, so the end frame equals the start frame. */
export function turnAngle(p) {
  const m = motion(p);
  return m >= 1 ? 0 : m * TAU;
}

/** Progress at which the turn reaches a fraction f of 360°. */
export function progressAtTurn(f) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (motion(mid) < f) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Camera framing in model units (model is 1 tall, soles at 0, head top at 1).
 * @param {number} p progress
 * @param {number} w stage width (CSS px)
 * @param {number} h stage height (CSS px)
 * @param {{headTop?: number, topInset?: number}} layout
 *   headTop: where the head top sits at p = 0, as a fraction of h from the top.
 *   topInset: fraction of h at the top kept free for text (phones); the model is
 *   framed in the space below it.
 */
export function heroFrame(p, w, h, { headTop = 0.3, topInset = 0 } = {}) {
  const avail = 1 - topInset;
  // Torso view: about 60% of the model's height fills the free area; on narrow
  // screens widen the view so both sleeves stay in frame.
  const content0 = Math.max(0.6, 0.4 / (w / (h * avail)));
  const hv0 = content0 / avail;
  const hv1 = hv0 * 1.07; // a slight pull-back by the time we reach the shoes
  const solesAt = topInset ? 0.88 : 0.85; // soles, as a fraction of h from the top, at the end
  const y0 = 1 + headTop * hv0 - hv0 / 2;
  const y1 = solesAt * hv1 - hv1 / 2;
  const m = motion(p);
  return {
    angle: turnAngle(p),
    centerX: 0,
    centerY: mix(y0, y1, m),
    viewHeight: mix(hv0, hv1, m),
  };
}

// Copy beats: each fades in and out around fixed scroll points.
// [fadeInStart, fadeInEnd, fadeOutStart, fadeOutEnd]
// Intro, then one beat as the turn begins, one at each quarter turn, and the last
// one held at the end, when the model faces front again.
export function beatWindows() {
  const c1 = progressAtTurn(0.25);
  const c2 = progressAtTurn(0.5);
  const c3 = progressAtTurn(0.75);
  const w = (c) => [c - 0.075, c - 0.035, c + 0.035, c + 0.075];
  return [
    [-1, -1, 0.045, 0.11],
    [0.125, 0.155, 0.205, 0.24],
    w(c1),
    w(c2),
    w(c3),
    [0.85, 0.9, 2, 2],
  ];
}

export function beatAmount(p, [a, b, c, d]) {
  const fadeIn = b <= a ? 1 : smoothstep(clamp01((p - a) / (b - a)));
  const fadeOut = d <= c ? 0 : smoothstep(clamp01((p - c) / (d - c)));
  return fadeIn * (1 - fadeOut);
}
