// Screenshots for visual review: node scripts/shoot.mjs <outDir> [desktop|mobile] [path ...]
// Hero progress shots: path like "/#p=0.5"
import fs from 'node:fs';
import { startServer, launch } from './lib-browser.mjs';
const [outDir, device = 'desktop', ...paths] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const viewport = { mobile: { width: 390, height: 844 }, tablet: { width: 820, height: 1180 }, small: { width: 1024, height: 768 } }[device] || { width: 1440, height: 900 };
const server = await startServer('preview');
const browser = await launch();
try {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: device === 'mobile' ? 2 : 1, hasTouch: device === 'mobile', isMobile: device === 'mobile' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[console]', m.text()); });
  for (const raw of paths) {
    const [path, frag] = raw.split('#');
    const full = frag?.startsWith('full');
    await page.goto(server.url + path, { waitUntil: 'load' });
    if (path === '/' ) await page.waitForFunction(() => window.__wardrobeHero?.state !== 'loading', null, { timeout: 30000 }).catch(() => {});
    if (path === '/experience') await page.waitForFunction(() => window.__wardrobeViewer?.state !== 'loading', null, { timeout: 30000 }).catch(() => {});
    if (frag?.startsWith('p=')) {
      const p = parseFloat(frag.slice(2));
      await page.evaluate((p) => {
        const story = document.getElementById('story');
        const range = story.offsetHeight - document.getElementById('stage').offsetHeight;
        window.scrollTo(0, story.offsetTop + p * range);
      }, p);
      await page.waitForTimeout(250);
    } else if (frag?.startsWith('y=')) {
      await page.evaluate((y) => window.scrollTo(0, y), parseFloat(frag.slice(2)));
      await page.waitForTimeout(250);
    } else {
      await page.waitForTimeout(400);
    }
    const name = `${device}-${(path.replace(/\//g, '_') || 'home')}${frag ? '-' + frag.replace(/[^a-z0-9.]/gi, '') : ''}.png`;
    await page.screenshot({ path: `${outDir}/${name}`, fullPage: Boolean(full) });
    console.log(name);
  }
} finally {
  await browser.close();
  server.stop();
}
