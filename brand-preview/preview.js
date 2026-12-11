import { VARIANTS, DEFAULT_VARIANT, wordmarkSvg, symbolSvg, wordmarkGeometry } from '/src/brand/logo.js';
import { LOADER_SVG } from '/src/brand/loader.js';
import { concepts, svg } from './concepts.js';

const halves = concepts.find((c) => c.id === 'halves');
document.getElementById('approved').innerHTML = svg(halves.wordmark, 'class="wm-big" aria-hidden="true"');
document.getElementById('refined').innerHTML = wordmarkSvg({ attrs: 'class="wm-big"' });

document.getElementById('variants').innerHTML = Object.entries(VARIANTS).map(([key, v]) => {
  const g = wordmarkGeometry(key);
  const wm = (cls) => wordmarkSvg({ variant: key, title: '', attrs: `class="${cls}"` });
  return `<article class="variant${key === DEFAULT_VARIANT ? ' is-default' : ''}">
    <header><h3>${v.label}${key === DEFAULT_VARIANT ? ' <span class="tag">On the site</span>' : ''}</h3>
      <p>${v.note}</p><p class="spec">Stem ${v.w} · base gap ${v.g} · on a 100-unit body · width ${Math.round(g.width)}</p></header>
    <div class="v-large">${wm('wm-l')}</div>
    <div class="v-row">
      <div class="v-dark">${wm('wm-m')}</div>
      <div class="v-nav"><span class="pill dark">${wm('wm-nav')}</span><span>Product</span><span>Experience</span></div>
      <div class="v-small">${wm('wm-s')}${wm('wm-xs')}</div>
    </div>
  </article>`;
}).join('');

const img = (src, label, cls = '') => `<figure class="asset ${cls}"><div class="frame"><img src="${src}" alt=""></div><figcaption>${label}<code>${src}</code></figcaption></figure>`;
document.getElementById('assets').innerHTML = [
  `<figure class="asset wide"><div class="frame split"><div class="on-white">${wordmarkSvg({ attrs: 'class="wm-asset"' })}</div><div class="on-ink">${wordmarkSvg({ attrs: 'class="wm-asset"' })}</div></div><figcaption>Primary wordmark, black and white<code>/brand/still-wordmark-{black,white}.svg · .png at 600, 1200, 2400</code></figcaption></figure>`,
  `<figure class="asset"><div class="frame split"><div class="on-white">${symbolSvg({ attrs: 'class="sym-asset"' })}</div><div class="on-ink">${symbolSvg({ attrs: 'class="sym-asset"' })}</div></div><figcaption>Standalone s<code>/brand/still-symbol-{black,white}.svg · .png at 256, 512, 1024</code></figcaption></figure>`,
  `<figure class="asset"><div class="frame fav"><img src="/favicon.svg" width="16" height="16" alt=""><img src="/favicon.svg" width="32" height="32" alt=""><img src="/favicon.svg" width="48" height="48" alt=""></div>
     <div class="tabs-mock"><span class="t"><img src="/favicon.ico" width="16" height="16" alt="">still. — The fitting room</span><span class="t dark"><img src="/favicon.ico" width="16" height="16" alt="">still. — The fitting room</span></div>
     <figcaption>Browser favicons at 16, 32, 48 px<code>/favicon.svg · /favicon.ico (16/32/48)</code></figcaption></figure>`,
  img('/apple-touch-icon.png', 'Apple touch icon, 180 px (iOS rounds it)', 'round-ios'),
  img('/brand/app-icon-flat-1024.png', 'App icon, flat', 'round-ios'),
  img('/brand/app-icon-material-1024.png', 'App icon, material', 'round-ios'),
  img('/icon-maskable-512.png', 'Manifest icon, maskable (safe zone)', 'round-full'),
  img('/brand/profile-black-1000.png', 'Social profile, black', 'round-full'),
  img('/brand/profile-white-1000.png', 'Social profile, white', 'round-full'),
  img('/media/og.png', 'Open Graph sharing image, 1200 × 630', 'wide og'),
  `<figure class="asset"><div class="frame nav-demo"><span class="pill">${wordmarkSvg({ title: '', attrs: 'class="wm-nav"' })}</span><span class="pill dark">${wordmarkSvg({ title: '', attrs: 'class="wm-nav"' })}</span></div><figcaption>Website navigation (inline SVG, takes the link colour)<code>src/partials/header.html</code></figcaption></figure>`,
  `<figure class="asset"><div class="frame loader-demo"><span class="status is-loading">${LOADER_SVG}<span>Loading 3D model… 42%</span></span><span class="status is-loading big">${LOADER_SVG}</span></div><figcaption>Loading indicator: a half turn, then a pause. With reduced motion the halves fade in turn.<code>src/brand/loader.js</code></figcaption></figure>`,
].join('');
