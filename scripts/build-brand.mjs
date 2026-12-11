// Builds every still. identity file from the geometry in src/brand/logo.js.
//
//   node scripts/build-brand.mjs
//
// public/brand/      wordmark + symbol, black and white, SVG and transparent PNG
//                    app icons (flat, material), social profile images
// public/            favicon.svg, favicon.ico (16/32/48), apple-touch-icon.png,
//                    icon-192.png, icon-512.png, icon-maskable-512.png, site.webmanifest
// public/media/og.png  1200×630 sharing image (rendered in Chrome, for the tagline's type)

import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { launch, root } from './lib-browser.mjs';
import { DEFAULT_VARIANT, symbolSvg, tileSvg, wordmarkGeometry, wordmarkSvg } from '../src/brand/logo.js';

const INK = '#111111';
const WHITE = '#ffffff';
const PAPER = '#F7F7F5';
const pub = path.join(root, 'public');
const brand = path.join(pub, 'brand');
fs.mkdirSync(brand, { recursive: true });

const written = [];
const write = (file, data) => { fs.writeFileSync(file, data); written.push(path.relative(root, file)); };
const png = (svg, width, height) => sharp(Buffer.from(svg), { density: 300 }).resize(width, height, { fit: 'fill' }).png({ compressionLevel: 9 }).toBuffer();

// ── Wordmark and symbol: SVG + transparent PNG, black and white ──────────────
const wm = wordmarkGeometry(DEFAULT_VARIANT);
const [, , vbW, vbH] = wm.viewBox.split(' ').map(Number);
for (const [name, color] of [['black', INK], ['white', WHITE]]) {
  const wsvg = wordmarkSvg({ color });
  write(path.join(brand, `still-wordmark-${name}.svg`), wsvg);
  for (const width of [600, 1200, 2400]) {
    write(path.join(brand, `still-wordmark-${name}-${width}.png`), await png(wsvg, width, Math.round((width * vbH) / vbW)));
  }
  const ssvg = symbolSvg({ color });
  write(path.join(brand, `still-symbol-${name}.svg`), ssvg);
  for (const height of [256, 512, 1024]) {
    write(path.join(brand, `still-symbol-${name}-${height}.png`), await png(ssvg, height / 2, height));
  }
}

// ── Favicons ──────────────────────────────────────────────────────────────────
// A white s on an ink tile reads on light and dark tab strips alike. At 16 px the
// s takes more of the tile so both halves stay distinct.
const favSvg = (size) => tileSvg({ size, radius: size * 0.22, fill: size <= 16 ? 0.78 : size <= 32 ? 0.72 : 0.66 });
write(path.join(pub, 'favicon.svg'), tileSvg({ size: 64, radius: 14, fill: 0.7 }));
const icoImages = [];
for (const size of [16, 32, 48]) icoImages.push({ size, data: await png(favSvg(size), size, size) });
write(path.join(pub, 'favicon.ico'), ico(icoImages));

// Apple touch icon: full bleed (iOS rounds the corners itself), no transparency.
write(path.join(pub, 'apple-touch-icon.png'), await png(tileSvg({ size: 180, fill: 0.56 }), 180, 180));
// Web app manifest icons; the maskable one keeps the s inside the 80 % safe zone.
write(path.join(pub, 'icon-192.png'), await png(tileSvg({ size: 192, fill: 0.56 }), 192, 192));
write(path.join(pub, 'icon-512.png'), await png(tileSvg({ size: 512, fill: 0.56 }), 512, 512));
write(path.join(pub, 'icon-maskable-512.png'), await png(tileSvg({ size: 512, fill: 0.46 }), 512, 512));
write(path.join(pub, 'site.webmanifest'), JSON.stringify({
  name: 'still.',
  short_name: 'still.',
  description: 'An interactive 3D fitting experience for fashion brands.',
  start_url: '/',
  display: 'browser',
  background_color: PAPER,
  theme_color: WHITE,
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}, null, 2) + '\n');

// ── App icons: flat and material, full bleed 1024 (stores apply their own mask) ─
const flat = tileSvg({ size: 1024, fill: 0.56 });
const material = tileSvg({ size: 1024, fill: 0.56, material: true });
write(path.join(brand, 'app-icon-flat.svg'), flat);
write(path.join(brand, 'app-icon-material.svg'), material);
write(path.join(brand, 'app-icon-flat-1024.png'), await png(flat, 1024, 1024));
write(path.join(brand, 'app-icon-material-1024.png'), await png(material, 1024, 1024));

// ── Social profile images: square; the platforms crop them to a circle ──────
// The s sits inside the circle's safe area (fill 0.5 of the height).
write(path.join(brand, 'profile-black-1000.png'), await png(tileSvg({ size: 1000, fill: 0.5 }), 1000, 1000));
write(path.join(brand, 'profile-white-1000.png'), await png(tileSvg({ size: 1000, fill: 0.5, background: WHITE, color: INK }), 1000, 1000));
write(path.join(brand, 'profile-black-400.png'), await png(tileSvg({ size: 400, fill: 0.5 }), 400, 400));

// ── Open Graph image ─────────────────────────────────────────────────────────
// Rendered in Chrome so the tagline is set in the same system grotesk as the site.
const model = fs.readFileSync(path.join(root, 'src/brand/og-model.png')).toString('base64');
const browser = await launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><html><head><style>
    html,body{margin:0;width:1200px;height:630px;background:#fff;overflow:hidden}
    body{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Helvetica Neue",Arial,sans-serif;color:${INK};-webkit-font-smoothing:antialiased}
    .model{position:absolute;right:30px;top:0;width:630px;height:630px}
    .copy{position:absolute;left:88px;top:50%;transform:translateY(-50%)}
    .copy svg{display:block;height:112px;width:auto}
    .copy p{margin:40px 0 0;font-size:44px;font-weight:600;letter-spacing:-0.03em;line-height:1.08}
    .copy p span{display:block;color:#737373}
    .url{position:absolute;left:88px;bottom:52px;font-size:20px;font-weight:560;color:#737373;letter-spacing:-0.005em}
  </style></head><body>
    <img class="model" src="data:image/png;base64,${model}" alt="">
    <div class="copy">${wordmarkSvg({ color: INK })}<p>The fitting room.<span>Reimagined.</span></p></div>
    <div class="url">still.fashion</div>
  </body></html>`);
  await page.waitForTimeout(200);
  const shot = await page.screenshot({ type: 'png' });
  write(path.join(pub, 'media/og.png'), await sharp(shot).png({ compressionLevel: 9, palette: false }).toBuffer());
} finally {
  await browser.close();
}

console.log(written.join('\n'));
console.log(`\n${written.length} files`);

/** An .ico holding PNG images (supported by every current browser). */
function ico(images) {
  const head = Buffer.alloc(6 + images.length * 16);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const e = 6 + i * 16;
    head.writeUInt8(size >= 256 ? 0 : size, e);
    head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt8(0, e + 2);
    head.writeUInt8(0, e + 3);
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((x) => x.data)]);
}
