// Liquid Glass benchmark: the same pages on the CSS tier (?glass=off, the original CSS
// materials), lite and full. Production build, headless Chrome on this machine.
//
//   node ./node_modules/vite/bin/vite.js build && node scripts/bench-glass.mjs
//
// "phone" runs are EMULATED: a 390×844 @3x viewport with touch and 4× CPU throttling in
// desktop Chrome. They are not measurements on a physical phone.
// UNCAPPED=1 runs desktop only, with the 60 Hz frame cap removed (shows real per-frame work).

import fs from 'node:fs';
import path from 'node:path';
import { startServer, launch, root } from './lib-browser.mjs';

const TIERS = ['off', 'lite', 'full'];
const PAGES = [['/', 'home: hero scroll'], ['/experience', 'experience: drag to turn']];
const DEVICES = [
  { name: 'desktop 1440×900 @2x', viewport: { width: 1440, height: 900 }, dpr: 2, cpu: 1 },
  { name: 'phone (emulated) 390×844 @3x, CPU ×4', viewport: { width: 390, height: 844 }, dpr: 3, cpu: 4, mobile: true },
];
const SECONDS = 8;
const ROUNDS = Number(process.env.ROUNDS || 2);
const uncapped = process.env.UNCAPPED === '1';
const pct = (a, p) => (a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : 0);
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

const server = await startServer('preview');
const rows = [];

async function run(browser, device, url, tier) {
  const ctx = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: device.dpr, hasTouch: !!device.mobile, isMobile: !!device.mobile });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  if (device.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: device.cpu });
  await page.addInitScript(() => {
    const b = (window.__bench = { frames: [], recording: false, long: [] });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) b.long.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true });
    let last = 0;
    const loop = (t) => { if (b.recording && last) b.frames.push(t - last); last = t; requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${server.url}${url}?glass=${tier}`, { waitUntil: 'load' });
  // Load phase: until the 3D is on screen and the glass (if any) has mounted, then 2 s more.
  await page.waitForFunction(() => document.querySelector('[data-state="ready"], [data-state="fallback"]'), null, { timeout: 60000 });
  if (tier !== 'off') await page.waitForFunction(() => window.__stillGlass?.mounted, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2000);
  const load = await page.evaluate(() => ({
    long: window.__bench.long.slice(),
    mountedAt: window.__stillGlass?.mountedAt ?? null,
    ready: document.querySelectorAll('[data-glass-ready]').length,
    js: performance.getEntriesByType('resource').filter((r) => r.name.endsWith('.js')).reduce((s, r) => s + (r.encodedBodySize || 0), 0),
  }));
  await page.evaluate(() => { window.__bench.long.length = 0; window.__bench.frames.length = 0; window.__bench.recording = true; });

  const t0 = Date.now();
  if (url === '/experience') {
    const vp = await page.locator('#viewport').boundingBox();
    const y = vp.y + vp.height * 0.35;
    await page.mouse.move(vp.x + vp.width / 2, y);
    await page.mouse.down();
    let i = 0;
    while (Date.now() - t0 < SECONDS * 1000) {
      await page.mouse.move(vp.x + vp.width / 2 + Math.sin(i++ / 12) * vp.width * 0.3, y);
      await page.waitForTimeout(16);
    }
    await page.mouse.up();
  } else {
    let dir = 1;
    while (Date.now() - t0 < SECONDS * 1000) {
      await page.mouse.wheel(0, 70 * dir);
      await page.waitForTimeout(24);
      const p = await page.evaluate(() => window.__stillHero?.progress ?? 0);
      if (p > 0.9) dir = -1; else if (p < 0.02) dir = 1;
    }
  }
  const res = await page.evaluate(() => {
    window.__bench.recording = false;
    const g = window.__stillGlass;
    return { frames: window.__bench.frames.slice(), long: window.__bench.long.slice(), tierAfter: g?.tier, steps: g?.steps ?? [], refreshes: g?.refreshes ?? 0, frames3D: g?.frames3D ?? 0 };
  });
  await ctx.close();
  return { load, res, errors };
}

const configs = [];
if (!uncapped) for (const d of DEVICES) for (const [url, label] of PAGES) configs.push({ device: d, url, label, uncapped: false });
else for (const [url, label] of PAGES.filter(([u]) => u === '/experience')) configs.push({ device: { ...DEVICES[0], name: `${DEVICES[0].name}, uncapped` }, url, label, uncapped: true });

try {
  for (const c of configs) {
    const browser = await launch(c.uncapped ? { args: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] } : {});
    try {
      const acc = Object.fromEntries(TIERS.map((t) => [t, { frames: [], loadLong: [], long: [], mounted: [], ready: 0, js: 0, tiers: new Set(), steps: [], refreshes: 0, frames3D: 0, errors: [] }]));
      for (let r = 0; r < ROUNDS; r++) {
        for (const tier of r % 2 ? [...TIERS].reverse() : TIERS) {
          const { load, res, errors } = await run(browser, c.device, c.url, tier);
          const a = acc[tier];
          for (const x of res.frames) a.frames.push(x);
          for (const x of load.long) a.loadLong.push(x);
          for (const x of res.long) a.long.push(x);
          if (load.mountedAt) a.mounted.push(load.mountedAt);
          a.ready = load.ready; a.js = load.js;
          a.tiers.add(res.tierAfter ?? tier);
          a.steps.push(...res.steps.map((s) => `${s.to} (${s.why})`));
          a.refreshes += res.refreshes; a.frames3D += res.frames3D;
          a.errors.push(...errors);
        }
      }
      for (const tier of TIERS) {
        const a = acc[tier];
        const f = [...a.frames].sort((x, y) => x - y);
        const m = mean(f);
        const loadMs = a.loadLong.map((x) => x[1]);
        rows.push({
          device: c.device.name, page: c.label, tier: tier === 'off' ? 'off (CSS)' : tier,
          fps: +(1000 / m).toFixed(1), meanMs: +m.toFixed(2), p50: +pct(f, 0.5).toFixed(2), p95: +pct(f, 0.95).toFixed(2), p99: +pct(f, 0.99).toFixed(2),
          over20: +((f.filter((x) => x > 20).length / Math.max(1, f.length)) * 100).toFixed(1),
          loadLongTasks: +(a.loadLong.length / ROUNDS).toFixed(1), loadLongMax: Math.round(loadMs.reduce((m, x) => Math.max(m, x), 0)), loadLongTotal: Math.round(loadMs.reduce((s, x) => s + x, 0) / ROUNDS),
          interactLongTasks: +(a.long.length / ROUNDS).toFixed(1), interactLongTotal: Math.round(a.long.reduce((s, x) => s + x[1], 0) / ROUNDS),
          glassMountedMs: a.mounted.length ? Math.round(mean(a.mounted)) : null, glassReady: a.ready,
          jsKB: Math.round(a.js / 1024), refreshesPer3DFrame: a.frames3D ? +(a.refreshes / a.frames3D).toFixed(2) : null,
          endedOn: [...a.tiers].join('/'), governor: [...new Set(a.steps)].join('; ') || '—', errors: a.errors.length,
        });
      }
      console.log('done:', c.device.name, c.label);
    } finally { await browser.close(); }
  }
} finally { server.stop(); }

const cols = ['device', 'page', 'tier', 'fps', 'meanMs', 'p95', 'p99', 'over20', 'loadLongTasks', 'loadLongMax', 'interactLongTotal', 'glassMountedMs', 'jsKB', 'endedOn', 'governor'];
console.table(rows.map((r) => Object.fromEntries(cols.map((k) => [k, r[k]]))));
const out = path.join(root, 'verification', uncapped ? 'glass-benchmark-uncapped.json' : 'glass-benchmark.json');
fs.writeFileSync(out, JSON.stringify({ date: new Date().toISOString(), seconds: SECONDS, rounds: ROUNDS, note: 'Headless Chrome on the development Mac. "phone (emulated)" = viewport + touch + 4× CPU throttling; not a physical device.', rows }, null, 2));
console.log('wrote', path.relative(root, out));
