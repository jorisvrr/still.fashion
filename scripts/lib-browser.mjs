// Shared helpers for the capture and verification scripts: start Vite, open Chrome.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function startServer(mode = 'dev', port = mode === 'dev' ? 5181 : 4181, env = {}) {
  const args = mode === 'dev'
    ? ['./node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--bypass-lock']
    : ['./node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort'];
  const proc = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const url = `http://localhost:${port}`;
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start')), 30000);
    const onData = (d) => { if (String(d).includes(String(port))) { clearTimeout(t); resolve(); } };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', (d) => process.stderr.write(d));
  });
  return { url, stop: () => proc.kill() };
}

export async function launch(opts = {}) {
  return chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=metal', ...(opts.args || [])],
  });
}
