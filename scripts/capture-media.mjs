// Renders the still images used by the site from the same GLB and shader as the
// live 3D view: loading posters, no-WebGL fallbacks, product detail images and
// the social preview. Run after `npm run model`.
//
//   node scripts/capture-media.mjs
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { startServer, launch, root } from './lib-browser.mjs';

const out = path.join(root, 'public/media');
fs.mkdirSync(out, { recursive: true });

// Posters share one framing; home.js and viewer.js rely on it (centerY 0.5, viewHeight 1.06).
const poster = { w: 1000, h: 2040, centerY: 0.5, viewHeight: 1.06 };
const shots = [
  { name: 'poster-front', ...poster, angleDeg: 0 },
  { name: 'poster-side', ...poster, angleDeg: 90 },
  { name: 'poster-back', ...poster, angleDeg: 180 },
  { name: 'detail-collar', w: 1100, h: 1100, angleDeg: 0, centerX: 0, centerY: 0.84, viewHeight: 0.19 },
  { name: 'detail-cuff', w: 1100, h: 1100, angleDeg: 0, centerX: -0.125, centerY: 0.55, viewHeight: 0.17 },
  { name: 'detail-waist', w: 1100, h: 1100, angleDeg: 0, centerX: 0, centerY: 0.575, viewHeight: 0.2 },
  { name: 'detail-hem', w: 1100, h: 1100, angleDeg: 320, centerX: 0, centerY: 0.09, viewHeight: 0.2 },
  { name: 'detail-shoes', w: 1100, h: 1100, angleDeg: 30, centerX: -0.015, centerY: 0.06, viewHeight: 0.19 },
  { name: 'detail-side', w: 1100, h: 1100, angleDeg: 90, centerX: 0.0, centerY: 0.7, viewHeight: 0.44 },
  { name: 'og-model', w: 630, h: 630, angleDeg: 20, centerX: 0, centerY: 0.72, viewHeight: 0.6 },
];

const server = await startServer('dev');
const browser = await launch();
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('[pageerror]', e.message));
  await page.goto(server.url + '/tools/capture.html');
  for (const shot of shots) {
    // rendered at 2× and downsized with Lanczos: cleaner edges and knit than 1×
    const url = await page.evaluate((s) => window.capture({ ...s, scale: 2 }), shot);
    const png = await sharp(Buffer.from(url.split(',')[1], 'base64'))
      .resize(shot.w, shot.h, { kernel: 'lanczos3' })
      .png()
      .toBuffer();
    if (shot.name === 'og-model') {
      // 1200×630 social image: model on the right, white ground.
      const model = await sharp(png).toBuffer();
      await sharp({ create: { width: 1200, height: 630, channels: 4, background: '#ffffff' } })
        .composite([{ input: model, left: 540, top: 0 }])
        .png({ compressionLevel: 9 })
        .toFile(path.join(out, 'og.png'));
      console.log('og.png');
      continue;
    }
    await sharp(png).webp({ quality: shot.name.startsWith('poster') ? 86 : 88, alphaQuality: 100, effort: 6 })
      .toFile(path.join(out, `${shot.name}.webp`));
    console.log(`${shot.name}.webp`, (fs.statSync(path.join(out, `${shot.name}.webp`)).size / 1024).toFixed(0), 'KB');
  }
} finally {
  await browser.close();
  server.stop();
}
