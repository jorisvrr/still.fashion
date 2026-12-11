// Browser checks against the production build (Chrome, headless).
//
//   npm run build && npm run verify
//
// Writes verification/report.json and screenshots to verification/.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { startServer, launch, root } from './lib-browser.mjs';
import { progressAtTurn, turnAngle, MOTION_END } from '../src/js/hero-path.js';

const out = path.join(root, 'verification');
fs.mkdirSync(out, { recursive: true });
const results = [];
let failures = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const MOBILE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function scrollHero(page, p) {
  await page.evaluate((p) => {
    const story = document.getElementById('story');
    const range = story.offsetHeight - document.getElementById('stage').offsetHeight;
    window.scrollTo(0, Math.round(story.offsetTop + p * range));
  }, p);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return page.evaluate(() => ({ ...window.__stillHero }));
}
async function waitHeroReady(page) {
  await page.waitForFunction(() => window.__stillHero && window.__stillHero.state !== 'loading', null, { timeout: 60000 });
  return page.evaluate(() => window.__stillHero.state);
}
async function waitViewerSettled(page) {
  await page.waitForFunction(() => {
    const v = window.__stillViewer;
    return v && !v.animating && Math.abs(v.angleDeg - v.targetDeg) < 0.01;
  }, null, { timeout: 10000 });
  await wait(80);
}
const angleMod = (d) => ((d % 360) + 360) % 360;
const nearAngle = (a, b, tol = 0.5) => Math.min(Math.abs(angleMod(a) - angleMod(b)), 360 - Math.abs(angleMod(a) - angleMod(b))) <= tol;

function collectErrors(page, bucket) {
  page.on('pageerror', (e) => bucket.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') bucket.push(`console: ${m.text()}`); });
}

// ——— Main build, preview server ———
const server = await startServer('preview');
const browser = await launch();
const base = server.url;

try {
  // 1. Routes: direct open, refresh, nav, back/forward, active state, console errors
  {
    const ctx = await browser.newContext(DESKTOP);
    const page = await ctx.newPage();
    const errors = [];
    collectErrors(page, errors);
    const routes = [
      ['/', 'home'], ['/product', 'product'], ['/experience', 'experience'], ['/for-brands', 'brands'],
      ['/product/', 'product'], ['/experience?ref=test', 'experience'],
    ];
    for (const [url, nav] of routes) {
      const res = await page.goto(base + url, { waitUntil: 'load' });
      const current = await page.getAttribute('[aria-current="page"]', 'data-nav').catch(() => null);
      check(`route ${url} opens directly`, res.status() === 200 && current === nav, `status ${res.status()}, active nav "${current}"`);
    }
    await page.goto(base + '/experience');
    const reload = await page.reload({ waitUntil: 'load' });
    check('refresh on /experience', reload.status() === 200 && (await page.title()).startsWith('Experience'));

    await page.goto(base + '/');
    await page.click('.site-nav a[data-nav="product"]');
    await page.waitForURL('**/product');
    await page.click('.site-nav a[data-nav="experience"]');
    await page.waitForURL('**/experience');
    await page.click('.site-nav a[data-nav="brands"]');
    await page.waitForURL('**/for-brands');
    await page.goBack(); await page.waitForURL('**/experience');
    const backNav = await page.getAttribute('[aria-current="page"]', 'data-nav');
    await page.goBack(); await page.waitForURL('**/product');
    await page.goForward(); await page.waitForURL('**/experience');
    const fwdNav = await page.getAttribute('[aria-current="page"]', 'data-nav');
    check('navigation, back and forward between pages', backNav === 'experience' && fwdNav === 'experience', `after back: ${backNav}, after forward: ${fwdNav}`);
    check('no console errors while navigating', errors.length === 0, errors.join(' | '));
    // Last, because the browser logs the intended 404 response as a console error.
    const nf = await page.goto(base + '/does-not-exist');
    check('unknown path shows the 404 page', nf.status() === 404 && (await page.textContent('h1')).includes('isn’t here'));
    await ctx.close();
  }

  // 2. Hero turn: exact angles, end state, reverse, jumps, resize, back navigation
  {
    const ctx = await browser.newContext(DESKTOP);
    const page = await ctx.newPage();
    const errors = [];
    collectErrors(page, errors);
    await page.goto(base + '/');
    const state = await waitHeroReady(page);
    check('hero loads the GLB and draws in WebGL', state === 'ready', `state ${state}`);
    const posterHidden = await page.$eval('#poster', (el) => getComputedStyle(el).visibility === 'hidden');
    const canvasVisible = await page.$eval('#hero-canvas', (el) => getComputedStyle(el).visibility === 'visible' && el.width > 100);
    check('one image at a time: poster hidden once the canvas draws', posterHidden && canvasVisible);

    const marks = [[0, 0], [0.25, 90], [0.5, 180], [0.75, 270]];
    for (const [f, deg] of marks) {
      const p = f === 0 ? 0 : progressAtTurn(f);
      const s = await scrollHero(page, p);
      check(`hero at ${deg}°`, nearAngle(s.angleDeg, deg, 1.5), `progress ${s.progress.toFixed(3)}, angle ${s.angleDeg.toFixed(2)}°`);
      await page.screenshot({ path: path.join(out, `hero-${String(deg).padStart(3, '0')}.png`) });
    }
    const end = await scrollHero(page, 1);
    check('hero ends at exactly 0° (front) after one full turn', end.angleDeg === 0 && end.progress === 1, `angle ${end.angleDeg}`);
    await page.screenshot({ path: path.join(out, 'hero-360.png') });
    const endPlateau = await scrollHero(page, (MOTION_END + 1) / 2);
    check('front view holds through the end of the scroll', endPlateau.angleDeg === 0);
    const turnFinished = await scrollHero(page, MOTION_END + 0.002);
    check('turn is complete as soon as the motion range ends', turnFinished.angleDeg === 0, `p ${turnFinished.progress.toFixed(4)} → ${turnFinished.angleDeg}°`);

    // Scrolling up reverses: same progress gives the same angle and framing.
    const a = await scrollHero(page, 0.5);
    await scrollHero(page, 0.9);
    const b = await scrollHero(page, 0.5);
    check('scrolling back up reverses the motion exactly', a.angleDeg === b.angleDeg && a.frame.centerY === b.frame.centerY);

    // Fast jumps: no waiting between jumps; the drawn state must match the final position.
    for (const p of [0.93, 0.07, 0.61, 0.02, 0.88, 0.33]) {
      await page.evaluate((p) => {
        const story = document.getElementById('story');
        window.scrollTo(0, story.offsetTop + p * (story.offsetHeight - innerHeight));
      }, p);
    }
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const jump = await page.evaluate(() => ({ ...window.__stillHero }));
    const expected = (turnAngle(jump.progress) * 180) / Math.PI;
    check('fast scroll jumps land on the right frame', Math.abs(jump.angleDeg - expected) < 1e-6, `p ${jump.progress.toFixed(3)} → ${jump.angleDeg.toFixed(2)}° (expected ${expected.toFixed(2)}°)`);

    // Resize mid-scroll.
    await scrollHero(page, 0.45);
    await page.setViewportSize({ width: 820, height: 1180 });
    await wait(150);
    const r1 = await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r({ ...window.__stillHero })))));
    const exp1 = (turnAngle(r1.progress) * 180) / Math.PI;
    const canvasSize = await page.$eval('#hero-canvas', (c) => [c.clientWidth, c.clientHeight]);
    check('resize keeps the frame consistent with scroll progress', Math.abs(r1.angleDeg - exp1) < 1e-6 && canvasSize[0] === 820, `p ${r1.progress.toFixed(3)}, canvas ${canvasSize.join('×')}`);
    await page.setViewportSize(DESKTOP.viewport);
    await wait(150);

    // Back navigation returns to the same place in the turn.
    const before = await scrollHero(page, 0.55);
    await page.click('.site-nav a[data-nav="product"]');
    await page.waitForURL('**/product');
    await page.goBack();
    await page.waitForURL(base + '/');
    await waitHeroReady(page);
    await page.waitForFunction(() => window.__stillHero.progress > 0.1, null, { timeout: 5000 }).catch(() => {});
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const after = await page.evaluate(() => ({ ...window.__stillHero }));
    const expAfter = (turnAngle(after.progress) * 180) / Math.PI;
    check('back button restores the hero at the same point', Math.abs(after.progress - before.progress) < 0.01 && Math.abs(after.angleDeg - expAfter) < 1e-6,
      `before p ${before.progress.toFixed(3)}, after p ${after.progress.toFixed(3)}, angle ${after.angleDeg.toFixed(2)}°`);

    // Close-ups from the live canvas: face and collar at the start, shoes at the end.
    await scrollHero(page, 0);
    await page.screenshot({ path: path.join(out, 'inspect-face-collar.png'), clip: { x: 520, y: 220, width: 400, height: 360 } });
    await scrollHero(page, 1);
    await page.screenshot({ path: path.join(out, 'inspect-shoes.png'), clip: { x: 470, y: 620, width: 500, height: 170 } });
    check('no console errors in the hero', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // 3. Hero on a phone
  {
    const ctx = await browser.newContext(MOBILE);
    const page = await ctx.newPage();
    await page.goto(base + '/');
    await waitHeroReady(page);
    for (const [f, deg] of [[0, 0], [0.5, 180], [1, 360]]) {
      const p = f === 1 ? 1 : f === 0 ? 0 : progressAtTurn(f);
      await scrollHero(page, p);
      await page.screenshot({ path: path.join(out, `mobile-hero-${String(deg).padStart(3, '0')}.png`) });
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - 390);
    check('phone: no horizontal overflow on home', overflow <= 0, `${overflow}px`);
    await ctx.close();
  }

  // 4. Experience viewer: mouse, keyboard, views, details, sheet, sizes
  {
    const ctx = await browser.newContext(DESKTOP);
    const page = await ctx.newPage();
    const errors = [];
    collectErrors(page, errors);
    await page.goto(base + '/experience');
    await page.waitForFunction(() => window.__stillViewer?.state === 'ready', null, { timeout: 60000 });
    check('experience viewer draws the 3D model', true);
    const vp = await page.$eval('#viewport', (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    const cx = vp.x + vp.w / 2, cy = vp.y + vp.h * 0.35;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) await page.mouse.move(cx - i * 10, cy, { steps: 1 });
    const during = await page.evaluate(() => window.__stillViewer.angleDeg);
    await page.mouse.up();
    check('mouse drag turns the model', during > 20, `${during.toFixed(1)}° after a 120 px drag`);
    await waitViewerSettled(page);

    await page.click('[data-view="side"]');
    await waitViewerSettled(page);
    const side = await page.evaluate(() => window.__stillViewer.angleDeg);
    await page.screenshot({ path: path.join(out, 'experience-side.png') });
    await page.click('[data-view="back"]');
    await waitViewerSettled(page);
    const back = await page.evaluate(() => window.__stillViewer.angleDeg);
    await page.screenshot({ path: path.join(out, 'experience-back.png') });
    check('Side and Back line up the model', nearAngle(side, 90, 0.1) && nearAngle(back, 180, 0.1), `side ${angleMod(side).toFixed(1)}°, back ${angleMod(back).toFixed(1)}°`);
    const pressed = await page.$$eval('[data-view][aria-checked="true"]', (b) => b.map((x) => x.dataset.view));
    check('view buttons show which view is active', pressed.length === 1 && pressed[0] === 'back', pressed.join(','));

    await page.click('#reset');
    await waitViewerSettled(page);
    const reset = await page.evaluate(() => window.__stillViewer.angleDeg);
    check('Reset returns to the front', nearAngle(reset, 0, 0.1), `${angleMod(reset).toFixed(2)}°`);

    await page.focus('#viewport');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await waitViewerSettled(page);
    const keyAngle = await page.evaluate(() => window.__stillViewer.angleDeg);
    const valuenow = await page.getAttribute('#viewport', 'aria-valuenow');
    check('arrow keys turn the model (slider semantics)', nearAngle(keyAngle, 30, 0.1) && valuenow === '30', `${angleMod(keyAngle).toFixed(1)}°, aria-valuenow ${valuenow}`);
    await page.keyboard.press('Home');
    await waitViewerSettled(page);
    check('Home key returns to the front', nearAngle(await page.evaluate(() => window.__stillViewer.angleDeg), 0, 0.1));
    const focusRing = await page.$eval('#viewport', (el) => getComputedStyle(el).boxShadow !== 'none');
    check('viewer shows a visible focus ring', focusRing);

    await page.focus('#tab-view');
    await page.keyboard.press('ArrowRight');
    const tabSel = await page.getAttribute('#tab-details', 'aria-selected');
    const detailsVisible = await page.isVisible('#panel-details');
    check('tabs move with arrow keys', tabSel === 'true' && detailsVisible);
    await page.waitForTimeout(450);
    await page.click('[data-detail="collar"]');
    await waitViewerSettled(page);
    const det = await page.evaluate(() => ({ d: window.__stillViewer.detail, f: window.__stillViewer.frame }));
    await page.screenshot({ path: path.join(out, 'experience-detail-collar.png') });
    check('Details: collar moves the camera in', det.d === 'collar' && det.f.h < 0.4, `view height ${det.f.h.toFixed(2)}`);
    await page.click('[data-detail="shoes"]');
    await waitViewerSettled(page);
    await page.screenshot({ path: path.join(out, 'experience-detail-shoes.png') });
    check('sheet expands for Details', (await page.getAttribute('#grabber', 'aria-expanded')) === 'true');
    await page.click('#grabber');
    await page.waitForTimeout(700);
    check('grabber collapses the sheet', (await page.getAttribute('#grabber', 'aria-expanded')) === 'false');

    await page.click('#tab-size');
    await page.waitForTimeout(500);
    const sizes = await page.$$eval('.sizes button', (bs) => bs.map((b) => `${b.textContent}:${b.disabled ? 'off' : 'on'}`));
    check('only the modelled sample size is selectable', sizes.join(' ') === 'Sample:on S:off M:off L:off XL:off', sizes.join(' '));
    const label = await page.textContent('.example figcaption');
    check('illustrative example is labelled', /Illustrative example/.test(label));
    await page.screenshot({ path: path.join(out, 'experience-size-panel.png') });
    check('no console errors in the viewer', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // 5. Sizing on a phone: horizontal touch drag turns, vertical swipe scrolls the page
  {
    const ctx = await browser.newContext(MOBILE);
    const page = await ctx.newPage();
    await page.goto(base + '/experience');
    await page.waitForFunction(() => window.__stillViewer?.state === 'ready', null, { timeout: 60000 });
    await page.evaluate(() => document.getElementById('viewer').scrollIntoView({ block: 'start' }));
    await page.evaluate(() => window.scrollBy(0, -80));
    await wait(200);
    const cdp = await ctx.newCDPSession(page);
    const vp = await page.$eval('#viewport', (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    const touch = async (from, to, steps = 12) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }] });
        await wait(16);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const start = { x: vp.x + vp.w / 2, y: vp.y + vp.h * 0.35 };
    const scroll0 = await page.evaluate(() => scrollY);
    const angle0 = await page.evaluate(() => window.__stillViewer.angleDeg);
    await touch(start, { x: start.x - 140, y: start.y });
    await wait(900);
    const angle1 = await page.evaluate(() => window.__stillViewer.angleDeg);
    const scroll1 = await page.evaluate(() => scrollY);
    check('phone: horizontal drag turns the model, page stays put', Math.abs(angle1 - angle0) > 20 && Math.abs(scroll1 - scroll0) < 2,
      `turned ${(angle1 - angle0).toFixed(1)}°, page moved ${scroll1 - scroll0}px`);
    await touch(start, { x: start.x, y: start.y - 220 }, 10);
    await wait(900);
    const scroll2 = await page.evaluate(() => scrollY);
    const angle2 = await page.evaluate(() => window.__stillViewer.angleDeg);
    check('phone: vertical swipe on the model scrolls the page', scroll2 - scroll1 > 40 && Math.abs(angle2 - angle1) < 1,
      `page moved ${scroll2 - scroll1}px, angle changed ${(angle2 - angle1).toFixed(2)}°`);
    await page.evaluate(() => document.getElementById('viewer').scrollIntoView({ block: 'end' }));
    await wait(300);
    await page.screenshot({ path: path.join(out, 'mobile-experience.png') });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - 390);
    check('phone: no horizontal overflow on experience', overflow <= 0, `${overflow}px`);
    await ctx.close();
  }

  // 6. Product page: all detail images load
  {
    const ctx = await browser.newContext(MOBILE);
    const page = await ctx.newPage();
    await page.goto(base + '/product');
    for (let y = 0; y < 9000; y += 600) { await page.evaluate((y) => scrollTo(0, y), y); await wait(60); }
    await wait(600);
    const imgs = await page.$$eval('main img', (is) => is.map((i) => ({ src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0 })));
    const broken = imgs.filter((i) => !i.ok);
    check('product: every image loads', broken.length === 0, `${imgs.length} images${broken.length ? `, broken: ${broken.map((b) => b.src).join(', ')}` : ''}`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - 390);
    check('phone: no horizontal overflow on product', overflow <= 0, `${overflow}px`);
    await ctx.close();
  }

  // 7. Reduced motion: static hero, still image, switch to turn animation on
  {
    const ctx = await browser.newContext({ ...DESKTOP, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto(base + '/');
    await wait(500);
    const s = await page.evaluate(() => ({
      cls: document.documentElement.className,
      storyH: document.getElementById('story').offsetHeight,
      canvas: getComputedStyle(document.getElementById('hero-canvas')).display,
      poster: document.getElementById('poster').complete && document.getElementById('poster').naturalWidth > 0,
      checked: document.getElementById('motion-switch').getAttribute('aria-checked'),
      requestedGlb: performance.getEntriesByType('resource').some((r) => r.name.includes('.glb')),
    }));
    check('reduced motion: static hero with a still image', s.cls.includes('motion-off') && s.canvas === 'none' && s.poster && s.storyH < 2 * 900,
      `story ${s.storyH}px, canvas ${s.canvas}`);
    check('reduced motion: 3D model is not downloaded', !s.requestedGlb);
    await page.screenshot({ path: path.join(out, 'reduced-motion-home.png'), fullPage: true });
    check('reduced motion: switch reports animation off', s.checked === 'false');
    await page.focus('#motion-switch');
    await page.keyboard.press('Space');
    await waitHeroReady(page);
    const on = await page.evaluate(() => ({ cls: document.documentElement.className, checked: document.getElementById('motion-switch').getAttribute('aria-checked'), state: window.__stillHero.state }));
    check('switch turns the scroll animation on with the keyboard', on.cls.includes('motion-on') && on.checked === 'true' && on.state === 'ready');
    await page.reload();
    await wait(300);
    const persisted = await page.evaluate(() => document.documentElement.className);
    check('motion choice is remembered on reload', persisted.includes('motion-on'), persisted);
    await page.click('#motion-switch');
    await wait(200);
    check('switch turns it off again', (await page.evaluate(() => document.documentElement.className)).includes('motion-off'));
    await ctx.close();
  }

  // 8. Loader on a slow connection
  {
    const ctx = await browser.newContext(DESKTOP);
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (3 * 1024 * 1024) / 8, uploadThroughput: 750 * 1024 / 8 });
    const t0 = Date.now();
    await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => /Loading 3D model… \d+%/.test(document.getElementById('hero-status').textContent), null, { timeout: 20000 });
    const mid = await page.evaluate(() => ({
      text: document.getElementById('hero-status').textContent,
      poster: document.getElementById('poster').complete && getComputedStyle(document.getElementById('poster')).visibility === 'visible',
      state: window.__stillHero.state,
    }));
    await page.screenshot({ path: path.join(out, 'loader-slow-network.png') });
    check('loader: poster and progress show while the model loads', mid.poster && mid.state === 'loading', `"${mid.text}"`);
    await page.waitForFunction(() => window.__stillHero.state === 'ready', null, { timeout: 120000 });
    check('loader: hands over to 3D when loaded', true, `${((Date.now() - t0) / 1000).toFixed(1)} s at 3 Mbit/s`);
    const statusAfter = await page.textContent('#hero-status');
    check('loader: status clears after loading', statusAfter.trim() === '');
    await ctx.close();
  }

  // 9. Keyboard basics: skip link, focusable nav
  {
    const ctx = await browser.newContext(DESKTOP);
    const page = await ctx.newPage();
    await page.goto(base + '/for-brands');
    await page.keyboard.press('Tab');
    const first = await page.evaluate(() => document.activeElement.className);
    await page.keyboard.press('Enter');
    const afterSkip = await page.evaluate(() => location.hash);
    await page.keyboard.press('Tab');
    const next = await page.evaluate(() => document.activeElement.id);
    check('keyboard: skip link first, jumps to main content', first.includes('skip-link') && afterSkip === '#main' && next === 'name', `first "${first}", then #${next}`);
    await ctx.close();
  }

  // 9b. Identity and Liquid Glass
  {
    const ctx = await browser.newContext(DESKTOP);
    const page = await ctx.newPage();
    const errors = [];
    collectErrors(page, errors);
    await page.goto(base + '/product');
    const brand = await page.evaluate(() => ({
      nav: !!document.querySelector('.nav-brand svg.wordmark path'),
      footer: !!document.querySelector('.footer-brand svg.wordmark[aria-label="still."]'),
      icons: ['link[rel="icon"][href="/favicon.ico"]', 'link[rel="icon"][href="/favicon.svg"]', 'link[rel="apple-touch-icon"]', 'link[rel="manifest"]'].every((q) => document.querySelector(q)),
      og: document.querySelector('meta[property="og:image:width"]')?.content === '1200',
    }));
    const files = await Promise.all(['/favicon.ico', '/apple-touch-icon.png', '/site.webmanifest', '/brand/still-wordmark-black.svg', '/media/og.png'].map((f) => page.request.get(base + f).then((r) => r.status())));
    check('brand: SVG wordmark in nav and footer, icons and sharing image linked and served', brand.nav && brand.footer && brand.icons && brand.og && files.every((s) => s === 200), JSON.stringify({ ...brand, files }));

    // Full tier: official glass mounts on the viewer and refracts the 3D frames.
    await page.goto(base + '/experience?glass=full');
    await page.waitForFunction(() => window.__stillGlass?.mounted && document.querySelector('#sheet[data-glass-ready]') && document.querySelector('.segmented[data-glass-lens]'), null, { timeout: 30000 });
    const mounted = await page.evaluate(() => ({
      tier: window.__stillGlass.tier,
      ready: ['.site-nav nav', '#angle-chip', '#reset', '#sheet'].every((q) => document.querySelector(q)?.hasAttribute('data-glass-ready')),
      preserve: document.getElementById('viewer-canvas').getContext('webgl2')?.getContextAttributes().preserveDrawingBuffer,
    }));
    check('glass: full tier mounts the official glass on the nav and the viewer controls', mounted.tier === 'full' && mounted.ready && mounted.preserve === true, JSON.stringify(mounted));
    const before = await page.evaluate(() => ({ r: window.__stillGlass.refreshes, f: window.__stillGlass.frames3D }));
    const vp = await page.locator('#viewport').boundingBox();
    await page.mouse.move(vp.x + vp.width / 2, vp.y + vp.height * 0.35);
    await page.mouse.down();
    for (let i = 0; i < 20; i++) { await page.mouse.move(vp.x + vp.width / 2 + i * 8, vp.y + vp.height * 0.35); await wait(16); }
    await page.mouse.up();
    await waitViewerSettled(page);
    await wait(300);
    const during = await page.evaluate(() => ({ r: window.__stillGlass.refreshes, f: window.__stillGlass.frames3D }));
    await wait(1000);
    const idle = await page.evaluate(() => window.__stillGlass.refreshes);
    check('glass: refraction follows the 3D frames, and stops when the model is still',
      during.f - before.f > 10 && during.r - before.r >= (during.f - before.f) * 0.8 && idle === during.r,
      `${during.f - before.f} 3D frames, ${during.r - before.r} refreshes, ${idle - during.r} while still`);
    await page.click('[data-view="side"]');
    await wait(900);
    const lens = await page.evaluate(() => ({
      checked: document.querySelector('[data-view="side"]').getAttribute('aria-checked'),
      highlight: !!document.querySelector('[data-view="side"] [data-glass-highlight]'),
    }));
    check('glass: the segmented control is a radiogroup with the official lens', lens.checked === 'true' && lens.highlight, JSON.stringify(lens));
    await page.screenshot({ path: path.join(out, 'glass-experience-full.png') });

    // Step down to the CSS materials at runtime (what the governor does on a slow device).
    await page.evaluate(() => window.__stillGlass.stepDown('off'));
    await wait(200);
    const off = await page.evaluate(() => ({
      island: !!document.getElementById('glass-island'),
      ready: document.querySelectorAll('[data-glass-ready]').length,
      highlights: document.querySelectorAll('[data-glass-highlight]').length,
      sheetBg: getComputedStyle(document.getElementById('sheet')).backgroundColor,
    }));
    check('glass: stepping down to off restores the CSS look', !off.island && off.ready === 0 && off.highlights === 0 && off.sheetBg !== 'rgba(0, 0, 0, 0)', JSON.stringify(off));
    check('glass: no console errors with glass on', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  {
    // CSS tier: React and the glass engine are never downloaded.
    const ctx = await browser.newContext(MOBILE);
    const page = await ctx.newPage();
    const requests = [];
    page.on('request', (r) => requests.push(r.url()));
    await page.goto(base + '/experience?glass=off');
    await page.waitForFunction(() => window.__stillViewer?.state === 'ready', null, { timeout: 60000 });
    await wait(2500);
    const res = await page.evaluate(() => ({
      tier: document.documentElement.dataset.glassTier,
      preserve: document.getElementById('viewer-canvas').getContext('webgl2')?.getContextAttributes().preserveDrawingBuffer,
      ready: document.querySelectorAll('[data-glass-ready]').length,
    }));
    const island = requests.some((u) => /island/.test(u));
    await page.screenshot({ path: path.join(out, 'glass-experience-css-mobile.png') });
    check('glass: the CSS tier loads no glass code and keeps a plain 3D canvas', res.tier === 'off' && res.preserve === false && res.ready === 0 && !island, JSON.stringify({ ...res, island }));
    await ctx.close();
  }
  {
    // Reduced transparency: CSS materials, decided before anything loads.
    const ctx = await browser.newContext(DESKTOP);
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
    await page.goto(base + '/');
    const tier = await page.evaluate(() => [document.documentElement.dataset.glassTier, window.__stillGlass.reason]);
    check('glass: reduced transparency gets the CSS tier', tier[0] === 'off', tier.join(' — '));
    await ctx.close();
  }
} finally {
  await browser.close();
  server.stop();
}

// 10. No WebGL
{
  const server2 = await startServer('preview', 4182);
  const noGL = await launch({ args: ['--disable-webgl', '--disable-webgl2', '--disable-3d-apis'] });
  try {
    const ctx = await noGL.newContext(DESKTOP);
    const page = await ctx.newPage();
    await page.goto(server2.url + '/');
    await page.waitForFunction(() => window.__stillHero?.state === 'fallback', null, { timeout: 30000 });
    const h = await page.evaluate(() => ({ text: document.getElementById('hero-status').textContent, cls: document.documentElement.className, poster: document.getElementById('poster').naturalWidth > 0 }));
    check('no WebGL: home falls back to a still image with a note', h.cls.includes('hero-static') && h.poster && /isn’t available/.test(h.text), h.text);
    await page.screenshot({ path: path.join(out, 'no-webgl-home.png') });
    await page.goto(server2.url + '/experience');
    await page.waitForFunction(() => window.__stillViewer?.state === 'fallback', null, { timeout: 30000 });
    await page.click('[data-view="side"]');
    await wait(200);
    const src = await page.getAttribute('#viewer-poster', 'src');
    const role = await page.getAttribute('#viewport', 'role');
    await page.screenshot({ path: path.join(out, 'no-webgl-experience-side.png') });
    check('no WebGL: viewer switches between still images', src.includes('poster-side') && role === 'img', `src ${src}, role ${role}`);
  } finally {
    await noGL.close();
    server2.stop();
  }
}

// 11. Contact form: not configured, configured + success, configured + failure
{
  const ctxOpts = DESKTOP;
  const fill = async (page) => {
    await page.fill('#name', 'Sam Jansen');
    await page.fill('#email', 'sam@brand.example');
    await page.fill('#company', 'Brand');
    await page.fill('#website', 'brand.example');
    await page.fill('#message', 'We sell loose denim and knitwear and want to show fit.');
    await page.check('#consent');
  };

  // a) Not configured (the main build)
  const server3 = await startServer('preview', 4184);
  const b3 = await launch();
  try {
    const page = await (await b3.newContext(ctxOpts)).newPage();
    await page.goto(server3.url + '/for-brands');
    check('contact: notice that the form is not connected', await page.isVisible('#config-notice'));
    await page.click('#submit');
    const invalid = await page.$$eval('[aria-invalid="true"]', (els) => els.map((e) => e.id));
    const focused = await page.evaluate(() => document.activeElement.id);
    await page.screenshot({ path: path.join(out, 'contact-errors.png'), fullPage: true });
    check('contact: empty submit flags required fields and focuses the first', invalid.join(',') === 'name,email,company,message,consent' && focused === 'name', `invalid ${invalid.join(',')}, focus ${focused}`);
    await page.fill('#email', 'not-an-email');
    await page.dispatchEvent('#email', 'blur');
    const emailErr = await page.textContent('#email-error');
    check('contact: inline email validation', /email address like/.test(emailErr), emailErr);
    await fill(page);
    await page.click('#submit');
    await wait(200);
    const st = await page.evaluate(() => ({ status: document.getElementById('form-status').textContent, sent: !document.getElementById('sent').hidden, formShown: !document.getElementById('contact-form').hidden }));
    await page.screenshot({ path: path.join(out, 'contact-not-connected.png'), fullPage: true });
    check('contact: without a destination it never claims the message was sent', /Not sent/.test(st.status) && !st.sent && st.formShown, st.status);
  } finally { await b3.close(); server3.stop(); }

  // b/c) Configured, against a local test endpoint
  let mode = 'ok';
  const received = [];
  const mock = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      received.push(body);
      if (mode === 'ok') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}'); }
      else { res.writeHead(500); res.end('error'); }
    });
  });
  await new Promise((r) => mock.listen(4199, r));
  const outDir = 'dist-verify-contact';
  const build = spawnSync(process.execPath, ['./node_modules/vite/bin/vite.js', 'build', '--outDir', outDir, '--emptyOutDir'], {
    cwd: root, env: { ...process.env, VITE_CONTACT_ENDPOINT: 'http://localhost:4199/contact' }, encoding: 'utf8',
  });
  check('contact: build with a configured endpoint', build.status === 0, build.status ? build.stderr.slice(-300) : '');
  const { spawn } = await import('node:child_process');
  const prev = spawn(process.execPath, ['./node_modules/vite/bin/vite.js', 'preview', '--outDir', outDir, '--port', '4185', '--strictPort'], { cwd: root, stdio: 'ignore' });
  await wait(1500);
  const b4 = await launch();
  try {
    const page = await (await b4.newContext(ctxOpts)).newPage();
    await page.goto('http://localhost:4185/for-brands');
    check('contact: no "not connected" notice when configured', !(await page.isVisible('#config-notice')));
    mode = 'fail';
    await fill(page);
    await page.click('#submit');
    await page.waitForFunction(() => !document.getElementById('form-status').hidden, null, { timeout: 10000 });
    const err = await page.textContent('#form-status');
    await page.screenshot({ path: path.join(out, 'contact-send-failed.png'), fullPage: true });
    check('contact: server error shows a clear failure and keeps the text', /wasn’t sent/.test(err) && (await page.inputValue('#message')).length > 20, err);
    mode = 'ok';
    await page.click('#submit');
    await page.waitForSelector('#sent:not([hidden])', { timeout: 10000 });
    const sentText = await page.textContent('#sent');
    await page.screenshot({ path: path.join(out, 'contact-sent.png'), fullPage: true });
    const payload = JSON.parse(received.at(-1));
    check('contact: success only after the endpoint accepts it', /Request sent/.test(sentText) && payload.email === 'sam@brand.example', sentText.trim().replace(/\s+/g, ' '));
  } finally {
    await b4.close();
    prev.kill();
    mock.close();
    fs.rmSync(path.join(root, outDir), { recursive: true, force: true });
  }
}

fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ date: new Date().toISOString(), browser: 'Google Chrome (headless, Playwright)', failures, results }, null, 2));
console.log(`\n${results.length - failures}/${results.length} checks passed`);
process.exit(failures ? 1 : 0);
