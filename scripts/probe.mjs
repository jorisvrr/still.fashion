// Ad-hoc renders: node scripts/probe.mjs out.png '{"w":600,"h":1200,"angleDeg":0,"centerY":0.5,"viewHeight":1.08}' ...
import fs from 'node:fs';
import { startServer, launch } from './lib-browser.mjs';
const [out, ...specs] = process.argv.slice(2);
const server = await startServer('dev');
const browser = await launch();
try {
  const page = await browser.newPage();
  page.on('console', (m) => console.log('[page]', m.text()));
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto(server.url + '/tools/capture.html');
  let i = 0;
  for (const s of specs) {
    const url = await page.evaluate((spec) => window.capture(spec), JSON.parse(s));
    const file = specs.length > 1 ? out.replace(/\.png$/, `-${i++}.png`) : out;
    fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
    console.log('wrote', file);
  }
} finally {
  await browser.close();
  server.stop();
}
