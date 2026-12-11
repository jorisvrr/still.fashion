// still. — identity geometry (direction 04, "Halves"). The single source of truth for
// every logo file, the nav, the footer, favicons, icons and the loading indicator.
//
// The s is two half-discs: the upper one curves out to the left, the lower one to the
// right, and their flat sides share one vertical line. Standalone, it is 1 : 2 (width : height).
//
// The wordmark is drawn on a 100-unit body: every letter shares one baseline (y = 100)
// and one top line (y = 0). It is built from parameters, not scaled:
//   w   stem width          g   the base gap between letters
// Round forms overshoot the lines slightly so they look as tall as the flat stems; the
// t's crossbar is drawn thinner than the stems (horizontals look heavier than verticals);
// the i's dot is a touch wider than a stem (a disc looks smaller than a square of the same
// width); the period stays small, a stem's width. Gaps are set per pair: straight-to-straight gets the most,
// the t's arm to the i the least, so the rhythm reads even.

const H = 100;
const OVERSHOOT = 1.4;   // round forms, top and bottom
const DOT_OVERSHOOT = 0.7;

export const VARIANTS = {
  balanced: { label: 'A · Balanced', w: 19, g: 13.5, note: 'Stems and spacing in equal measure. The default.' },
  open: { label: 'B · Light and open', w: 15.5, g: 17, note: 'Thinner stems, more air: most editorial, quietest at small sizes.' },
  compact: { label: 'C · Heavy and compact', w: 23, g: 11, note: 'Heavier stems, tighter fit: strongest in the nav and on dark.' },
};
export const DEFAULT_VARIANT = 'balanced';

const f = (n) => +n.toFixed(2);

/** Two half-discs of radius R: centre line x = cx, from y = top to top + 4R. */
function halves(cx, top, R) {
  const mid = top + 2 * R;
  const bottom = top + 4 * R;
  return `M${f(cx)} ${f(top)}A${f(R)} ${f(R)} 0 0 0 ${f(cx)} ${f(mid)}Z` +
    `M${f(cx)} ${f(mid)}A${f(R)} ${f(R)} 0 0 1 ${f(cx)} ${f(bottom)}Z`;
}

const rect = (x, y, w, h) => `M${f(x)} ${f(y)}h${f(w)}v${f(h)}h${f(-w)}Z`;
const disc = (cx, cy, r) => `M${f(cx - r)} ${f(cy)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`;

/** The wordmark as one filled path. Returns { d, width, height, viewBox, parts }. */
export function wordmarkGeometry(variant = DEFAULT_VARIANT) {
  const { w, g } = typeof variant === 'string' ? VARIANTS[variant] : variant;
  const parts = {};

  // s — full height, overshooting both lines.
  const R = (H + 2 * OVERSHOOT) / 4;
  const sTop = -OVERSHOOT;
  parts.s = halves(R, sTop, R);
  let x = 2 * R;

  // i's dot and the stems below it set the crossbar height of the t.
  const dot = w * 1.16;
  const dotGap = Math.max(w * 0.5, g * 0.62);
  const stemTop = dot + dotGap - DOT_OVERSHOOT;
  const bar = w * 0.84;

  // t — the left arm reaches back over the s's flat upper side, so the pair kerns tight.
  const xt = x + g * 0.92;
  const armL = Math.min(w * 0.66, xt - R - g * 0.85);
  const armR = w * 0.95;
  parts.t = `M${f(xt)} 0H${f(xt + w)}V${f(stemTop)}H${f(xt + w + armR)}V${f(stemTop + bar)}H${f(xt + w)}V${H}H${f(xt)}V${f(stemTop + bar)}H${f(xt - armL)}V${f(stemTop)}H${f(xt)}Z`;
  x = xt + w + armR;

  // i — dot inside the common top line.
  const xi = x + g * 0.72;
  parts.i = rect(xi, stemTop, w, H - stemTop) + disc(xi + w / 2, dot / 2 - DOT_OVERSHOOT, dot / 2);
  x = xi + w;

  // l l — full height.
  const xl1 = x + g * 1.08;
  const xl2 = xl1 + w + g * 1.08;
  parts.l1 = rect(xl1, 0, w, H);
  parts.l2 = rect(xl2, 0, w, H);
  x = xl2 + w;

  // . — small: a stem's width, sitting on the baseline.
  const stop = w * 1.04;
  const px = x + g * 0.8 + stop / 2;
  parts.period = disc(px, H - stop / 2 + DOT_OVERSHOOT, stop / 2);
  const width = px + stop / 2;

  const pad = 2;
  return {
    d: Object.values(parts).join(''),
    parts,
    width: f(width),
    height: H,
    viewBox: `${-pad} ${f(-OVERSHOOT - pad)} ${f(width + 2 * pad)} ${f(H + 2 * OVERSHOOT + 2 * pad)}`,
  };
}

/** The standalone s: two half-discs, 1 : 2. viewBox 0 0 50 100. */
export function symbolGeometry() {
  return { d: halves(25, 0, 25), width: 50, height: 100, viewBox: '0 0 50 100' };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** A complete SVG document or inline element. */
export function wordmarkSvg({ variant = DEFAULT_VARIANT, color = 'currentColor', title = 'still.', attrs = '' } = {}) {
  const g = wordmarkGeometry(variant);
  const label = title ? `role="img" aria-label="${esc(title)}"` : 'aria-hidden="true"';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${g.viewBox}" ${label} ${attrs}>${title ? `<title>${esc(title)}</title>` : ''}<path fill="${color}" d="${g.d}"/></svg>`;
}

export function symbolSvg({ color = 'currentColor', title = 'still.', attrs = '' } = {}) {
  const g = symbolGeometry();
  const label = title ? `role="img" aria-label="${esc(title)}"` : 'aria-hidden="true"';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${g.viewBox}" ${label} ${attrs}>${title ? `<title>${esc(title)}</title>` : ''}<path fill="${color}" d="${g.d}"/></svg>`;
}

/**
 * The s centred on a square tile (favicon, app icon, profile image). `fill` = share of the
 * tile's height the s takes. Small sizes take more of the tile so the two halves stay legible.
 */
export function tileSvg({ size = 512, background = '#111111', color = '#ffffff', fill = 0.56, radius = 0, circle = false, material = false } = {}) {
  const sh = size * fill;
  const sw = sh / 2;
  const x = (size - sw) / 2;
  const y = (size - sh) / 2;
  const R = sw / 2;
  const shape = circle
    ? `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="${material ? 'url(#b)' : background}"/>`
    : `<rect width="${size}" height="${size}" rx="${radius}" fill="${material ? 'url(#b)' : background}"/>`;
  const defs = material ? `<defs>
    <linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c2c2c"/><stop offset="1" stop-color="#0a0a0a"/></linearGradient>
    <linearGradient id="h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".2"/><stop offset=".48" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#dcdcdc"/></linearGradient>
    <filter id="d" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="${size * 0.012}" stdDeviation="${size * 0.014}" flood-color="#000" flood-opacity=".5"/></filter>
  </defs>` : '';
  const shine = material
    ? (circle
      ? `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="url(#h)"/><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2 - size * 0.004}" fill="none" stroke="#fff" stroke-opacity=".16" stroke-width="${size * 0.008}"/>`
      : `<rect width="${size}" height="${size}" rx="${radius}" fill="url(#h)"/><rect x="${size * 0.004}" y="${size * 0.004}" width="${size * 0.992}" height="${size * 0.992}" rx="${radius}" fill="none" stroke="#fff" stroke-opacity=".16" stroke-width="${size * 0.008}"/>`)
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${defs}${shape}${shine}<path fill="${material ? 'url(#s)' : color}"${material ? ' filter="url(#d)"' : ''} d="${halves(x + R, y, R)}"/></svg>`;
}
