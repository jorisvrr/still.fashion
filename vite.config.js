import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { wordmarkSvg } from './src/brand/logo.js';

// Four real pages. Each route is its own HTML file (product/index.html, …), so
// opening, refreshing and back/forward work on static hosts that serve a
// folder's index.html for /product (Vercel, Netlify, Cloudflare Pages, nginx).
const pages = {
  home: { file: 'index.html', path: '/' },
  product: { file: 'product/index.html', path: '/product' },
  experience: { file: 'experience/index.html', path: '/experience' },
  brands: { file: 'for-brands/index.html', path: '/for-brands' },
  notFound: { file: '404.html', path: null },
};

const partial = (name) => readFileSync(resolve(import.meta.dirname, 'src/partials', name), 'utf8');

// Favicons and app icons (files built by scripts/build-brand.mjs).
const ICONS = [
  '<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">',
  '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
  '<link rel="manifest" href="/site.webmanifest">',
].join('\n  ');

// Injects the shared header and footer, and marks the current page in the nav
// at build time, so the active state is in the HTML before any script runs.
function sitePartials() {
  return {
    name: 'still-partials',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const page = html.match(/data-page="([a-z-]+)"/)?.[1] ?? '';
        const header = partial('header.html').replace(
          new RegExp(`(<a[^>]*data-nav="${page}")`),
          '$1 aria-current="page"',
        );
        return html
          .replace('<!-- site-header -->', header)
          .replace('<!-- site-footer -->', partial('footer.html'))
          // The logo is inline SVG drawn from src/brand/logo.js: no font, no extra request.
          .replace('<!-- wordmark:nav -->', wordmarkSvg({ title: '', attrs: 'class="wordmark" focusable="false"' }))
          .replace('<!-- wordmark:footer -->', wordmarkSvg({ attrs: 'class="wordmark"' }))
          .replace('<link rel="icon" href="/favicon.svg" type="image/svg+xml">', ICONS)
          .replace(
            '<meta property="og:image" content="https://still.fashion/media/og.png">',
            '<meta property="og:image" content="https://still.fashion/media/og.png">\n  <meta property="og:image:width" content="1200">\n  <meta property="og:image:height" content="630">\n  <meta property="og:image:alt" content="still. — The fitting room. Reimagined.">',
          );
      },
    },
  };
}

// Vite's own dev and preview servers don't map /product to product/index.html,
// and preview has no 404 page. This gives them the same behaviour as the host.
function cleanUrls() {
  const routes = new Set(Object.values(pages).map((p) => p.path).filter((p) => p && p !== '/'));
  const rewrite = (req, _res, next) => {
    const [path, query] = req.url.split('?');
    const clean = path.length > 1 ? path.replace(/\/$/, '') : path;
    if (clean === '/') req.url = `/index.html${query ? `?${query}` : ''}`;
    else if (routes.has(clean)) req.url = `${clean}/index.html${query ? `?${query}` : ''}`;
    next();
  };
  return {
    name: 'still-clean-urls',
    configureServer(server) { server.middlewares.use(rewrite); },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite);
      return () => {
        server.middlewares.use((req, res, next) => {
          if (req.method !== 'GET' || !req.headers.accept?.includes('text/html')) return next();
          res.statusCode = 404;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(readFileSync(resolve(import.meta.dirname, 'dist/404.html')));
        });
      };
    },
  };
}

export default defineConfig({
  appType: 'mpa',
  // React only compiles the Liquid Glass island (src/glass/); the pages stay vanilla JS.
  plugins: [react({ include: /src\/glass\/.*\.[jt]sx?$/ }), sitePartials(), cleanUrls()],
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    // three.js is one lazily loaded chunk (~165 kB gzip); it never blocks first paint.
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      input: Object.fromEntries(Object.entries(pages).map(([k, v]) => [k, resolve(import.meta.dirname, v.file)])),
    },
  },
  server: {
    port: 5180,
    // Vite's file allow-list rejects files inside a project whose path contains
    // ':' (this one lives under "01:: clients"). Only then is the check relaxed;
    // the dev server stays on localhost. Phone testing uses `npm run preview`,
    // which serves the built dist/ folder only.
    fs: { strict: !import.meta.dirname.includes(':') },
  },
  preview: { port: 4180 },
});
