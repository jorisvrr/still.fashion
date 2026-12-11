# still. — website

The website of still. (https://still.fashion), presenting its interactive 3D fitting experience for fashion brands. Four pages: `/` (3D scroll hero), `/product`, `/experience` (iOS-style 3D viewer) and `/for-brands` (demo request form).
It is built as a Vite multi-page app with vanilla JS and three.js. Every route is a real HTML file, so direct links, refresh, and back/forward all work without a client-side router.

## Commands

Requires Node 20+ (tested on Node 24).

```sh
npm install        # install dependencies
npm run dev        # dev server       → http://localhost:5180
npm run build      # static build     → dist/
npm run preview    # serve the build  → http://localhost:4180
npm run verify     # browser checks against dist/ (run build first; uses the installed Google Chrome)
```

The static entry is `dist/index.html`, with `dist/product/index.html`, `dist/experience/index.html`, `dist/for-brands/index.html` and `dist/404.html` alongside it.

Serve `dist/` from a web server. Opening it via `file://` will not load the 3D model.

The host must map `/product` to `product/index.html`. This is the default on Vercel, Netlify, Cloudflare Pages and most static hosts. It should also serve `404.html` for unknown paths.

Optional asset scripts:

```sh
npm run model      # source-model/*.glb → public/models/mannequin.glb (4K) + mannequin-2k.glb
npm run media      # renders posters and detail stills in public/media/ from the model
npm run brand      # writes the logo files, icons, manifest and og.png (see Identity)
npm run bench      # Liquid Glass vs CSS benchmark against a fresh build (see Liquid Glass)
```

`npm run model` keeps the mesh unchanged: 220,678 vertices and 404,237 triangles. It quantises the geometry, adds meshopt compression and converts the textures to WebP, taking the file from 49 MB to 7.5 MB (3.6 MB for the 2K version). Phones with Save-Data, a 2G connection or less than 4 GB of memory get the 2K file.

On the way it also:

- **retouches the colour texture** in model space (`scripts/texture/retouch.mjs`): light specks and grey mottling where the neck meets the collar, light flecks in the black knit (back hem, between arm and torso), and smears and a black stripe on the gum soles. Every other texel on the model is left as it was.
- **pads both textures**: texels outside the UV islands take the colour of the nearest island, so filtering doesn't pull other colours into seams.
- **bakes ambient occlusion** per vertex with ray casting (`scripts/texture/ao.mjs`, three-mesh-bvh, worker threads) and stores it as `COLOR_0`. The bake takes a few minutes and is cached in `source-model/.cache/` (git-ignored).

Options: `ONLY=4k` builds only the 4K file; `RETOUCH_DEBUG=1` paints every retouched texel in a flat colour; `RETOUCH_DUMP=out.png` writes the retouched atlas.

The renderer (`src/js/mannequin.js`) is a custom studio shader: linear-light texture decoding, sky/ground, key and fill light with soft wrap, satin specular on the mannequin, a faint sheen on fabric, the baked occlusion, and a tone curve that only rolls off highlights. The canvas renders at least 2× (capped at 4.2 megapixels) and the soft floor shadow follows the feet as the model turns. Texture sampling is capped at mip level 1: the atlas packs black knit next to light mannequin islands, and coarser mips showed them as light hairlines along seams.

> The project folder sits under `01:: clients`. The colons break `npx` and `.bin` lookups, so the npm scripts call `node ./node_modules/vite/bin/vite.js` directly.
> `vite.config.js` relaxes `server.fs.strict` only when the path contains `:`.

## Configuration

Copy `.env.example` to `.env` and rebuild.

| Variable | Purpose |
| --- | --- |
| `VITE_CONTACT_ENDPOINT` | URL the demo request form on `/for-brands` POSTs JSON to: `{ name, email, company, website, collection, message, page }`. Any 2xx response shows "Request sent". |
| `VITE_CONTACT_EMAIL` | Optional address shown as an alternative while no endpoint is set. The intended address is `hello@still.fashion`; set it only once that mailbox receives mail. |

If no endpoint is set, the form still validates. It shows a "not connected yet" notice and never says a message was sent.

## Structure

```
index.html, product/, experience/, for-brands/, 404.html   pages
src/partials/       shared header and footer (injected at build, active nav state per page)
src/styles/         base tokens and components + one file per page
src/js/hero-path.js scroll progress → camera and angle (pure functions, exactly 360°, ends at front)
src/js/home.js      sticky scroll hero, lazy GLB load, poster/loader, motion switch, fallback
src/js/viewer.js    /experience viewer: drag with momentum, views, details, sheet, keyboard
src/js/mannequin.js GLB loading and the WebGL stage (one mesh, fixed textures)
src/js/spring.js    springs, momentum projection, rubber-band
src/js/contact.js   /for-brands form: validation and sending
src/js/glass.js     Liquid Glass tier, 3D frame signal, lazy island boot
src/glass/          React island for the glass (island.jsx) + the official library, vendored
src/brand/          logo geometry (logo.js), loading indicator (loader.js)
brand-preview/      logo variants and asset overview; dev server only, not built
scripts/            model pipeline, media capture, verification
verification/       screenshots and report.json from the last `npm run verify`
```

## Browser checks

`npm run build && npm run verify` serves `dist/` and runs 73 checks in headless Google Chrome via Playwright. The last run passed all 73; see `verification/report.json`.

- **Routes:** direct load, refresh, trailing slash, query string, 404, nav, back/forward, and no console errors.
- **Hero:**
  - 0°, 90°, 180°, 270° and an exact 0° at the shoes
  - the hold at the end, reverse scroll and fast jumps
  - resize, and the back button restoring position
  - the poster/canvas handover
- **Viewer:**
  - mouse drag; Front, Side, Back and Reset
  - arrow, Home and Escape keys; focus ring; tabs
  - details zoom, the sheet, and the size buttons (only the sample is active)
  - phone touch: a horizontal drag turns the model, a vertical swipe scrolls the page
- **Reduced motion:** a still image, no model download, and a switch that persists.
- **Loader:** a throttled 3 Mbit/s network shows progress, then hands over to 3D.
- **Without WebGL:** stills with a note on home; the viewer switches stills.
- **For brands form:**
  - not configured, validation and inline errors
  - with a mock endpoint: server error and success
- **Identity:** SVG wordmark in nav and footer; favicon, apple-touch-icon, manifest and OG image linked and served.
- **Liquid Glass:**
  - the full tier mounts on the nav and the viewer controls
  - refraction refreshes follow the 3D frames and stop when the model is still
  - the radiogroup lens
  - stepping down at runtime restores the CSS look
  - `?glass=off` downloads no glass code
  - reduced transparency gets the CSS tier

Screenshots were also reviewed at 1440×900, 1024×768, 820×1180 and 390×844.

These have not been checked:

- Safari and Firefox
- real iOS and Android devices (touch was simulated in Chrome); this includes Liquid Glass performance on mobile GPUs
- a real contact endpoint

## Identity

The logo is Halves: the s is two opposing half-discs, and the symbol on its own is the favicon and app icon. Every shape is built from geometry in `src/brand/logo.js`; there is no font in the logo.

- All five letters share one baseline and one cap line. The s is full height, the dot of the i sits inside the cap line, and the period sits small on the baseline.
- Round forms overshoot by 1.4% and the dot and period by 0.7%. The crossbar of the t is 0.84 of the stem, the dot of the i 1.16 and the period 1.04. Spacing is set per letter pair.
- `VARIANTS` holds three settings: `balanced` (used on the site), `open` and `compact`. `/brand-preview/` on the dev server compares them and shows every asset. That page is not part of the build.

`npm run brand` writes:

| File | What it is |
| --- | --- |
| `public/brand/still-wordmark-{black,white}.svg` / `.png` (600, 1200, 2400 wide) | wordmark |
| `public/brand/still-symbol-{black,white}.svg` / `.png` (256, 512, 1024 high) | symbol |
| `public/favicon.svg`, `favicon.ico` (16/32/48), `apple-touch-icon.png` (180) | browser icons |
| `public/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `site.webmanifest` | install icons |
| `public/brand/app-icon-{flat,material}.svg` / `-1024.png` | app icons |
| `public/brand/profile-{black,white}-1000.png`, `profile-black-400.png` | social profile images |
| `public/media/og.png` (1200×630) | sharing image, rendered in Chrome from `src/brand/og-model.png` |

The nav and footer wordmarks are inlined as SVG at build time (`<!-- wordmark:nav -->` in the partials). The loading indicator (`src/brand/loader.js`) turns the two halves of the symbol; with reduced motion they breathe instead.

## Liquid Glass

The nav, the home CTA and motion switch, the viewer controls (angle chip, reset, drag hint, sheet, tabs, view switch) and the primary buttons use the official Liquid Glass library (https://liquidglass.onemorethink.dev, MIT, v3.4 beta). It is vendored in `src/glass/liquid-glass/` and mounted as a React island. The rest of the site stays vanilla JS, and there is no framework migration.

- **Markup.** An element opts in with `data-glass="clear|tinted|lens"`. Optional attributes:
  - `data-glass-tint` and `data-glass-blur`
  - `data-glass-still`: no swell on press
  - `data-glass-pull`: follows the pointer
  - `data-glass-over3d`: refracts the WebGL canvas
- **Tiers** (`src/js/glass.js`):
  - `full` refracts the live 3D every frame.
  - `lite` refracts the page and refreshes once the 3D settles.
  - `off` is the original CSS materials.

  The tier is chosen before anything loads. `off` is used:

  - without WebGL2
  - with reduced transparency or more contrast
  - with Save-Data
  - on devices with 2 GB of memory or less, or 2 cores or fewer

  `lite` is used up to 4 GB of memory or 4 cores. If the library fails to load, the tier falls back to `off`. `?glass=full|lite|off` overrides the choice for the tab.
- **Loading.**
  - The island (React and the library, 114 kB gzip) is imported only after the page and the 3D are ready (or after 8 s), at idle time.
  - Hosts mount one per idle moment, visible ones first.
  - On `off` the code is never downloaded.
- **Cadence.** The 3D renderer signals each drawn frame. In `full`, glass that sits over the canvas is told to repaint on that frame. Both tiers repaint once 90 ms after the model stops. With nothing moving, no glass repaints.
- **Shared resources.** One WebGL2 context for all glass (the library's engine). The library's own viewport check suspends glass outside the viewport.
- **Governor.** While the 3D is moving, it samples frame pacing over windows of 90 frames. If the p75 is above 21 ms in two windows in a row, it steps down: full → half cadence → lite → off. A step-down holds for the rest of the session.
- **Reduced motion.** Press swell and pointer pull are off, and the library's motion follows the setting.
- **Diagnostics.** `window.__stillGlass` shows the tier, the reason for it, mount time, 3D frames, refreshes and governor steps.

### Benchmark (`npm run bench`)

Production build, headless Chrome on the development Mac (Apple silicon), 2 rounds of 8 s per row, 11 December 2026. Home scrolls the hero; `/experience` drags the model. Load long tasks are tasks over 50 ms in the first seconds of load. Raw data: `verification/glass-benchmark.json`.

| Device | Page | Tier | fps | p99 frame | Load long tasks (max) | Glass ready | JS |
| --- | --- | --- | --- | --- | --- | --- | --- |
| desktop 1440×900 | home | CSS | 59.9 | 16.8 ms | 1 (127 ms) | — | 165 KB |
| desktop 1440×900 | home | full | 59.9 | 16.8 ms | 1 (122 ms) | 444 ms | 275 KB |
| desktop 1440×900 | experience | CSS | 59.8 | 16.8 ms | 1 (121 ms) | — | 168 KB |
| desktop 1440×900 | experience | lite | 59.8 | 16.8 ms | 1 (124 ms) | 435 ms | 278 KB |
| desktop 1440×900 | experience | full | 59.8 | 16.8 ms | 1 (123 ms) | 433 ms | 278 KB |
| phone, **emulated** | home | CSS | 60 | 16.8 ms | 2 (221 ms) | — | 165 KB |
| phone, **emulated** | home | full | 59.9 | 16.8 ms | 3 (224 ms) | 750 ms | 275 KB |
| phone, **emulated** | experience | CSS | 59.9 | 16.8 ms | 2 (226 ms) | — | 168 KB |
| phone, **emulated** | experience | lite | 59.8 | 16.8 ms | 2.5 (220 ms) | 721 ms | 278 KB |
| phone, **emulated** | experience | full | 59.8 | 16.8 ms | 2 (222 ms) | 706 ms | 278 KB |

JS is the encoded transfer size. At the 60 Hz cap every tier holds frame rate, so the uncapped run (vsync off, desktop, `/experience` drag; `UNCAPPED=1 npm run bench`) shows the actual frame cost:

| Tier | mean | p95 | p99 |
| --- | --- | --- | --- |
| CSS | 1.24 ms | 2.7 ms | 3.3 ms |
| lite | 1.53 ms | 0.2 ms | 14.3 ms |
| full | 5.79 ms | 5.5 ms | 17.5 ms |

Full refraction costs about 4.5 ms per frame on this machine. That is well inside a 16.7 ms frame here, but it is the reason for the governor and for `lite` on weaker devices. The lite p99 comes from its single settle repaint.

**"Phone, emulated" is not a phone.** It is a 390×844 @3x viewport with touch on the same Mac, plus 4× CPU throttling through DevTools. The GPU is not throttled, so these rows say nothing about mobile GPU cost. No physical device has been measured yet. Still to test: an iPhone in Safari (WebGL2 and the glass on iOS), a mid-range Android in Chrome, and desktop Safari and Firefox. The governor and the `?glass=` override are there so a slow device falls back without a code change.

## Notes

- Copy only claims what the demo does: turning through 360°, front/side/back views and detail close-ups. Visual size comparison and body personalisation are presented on `/product` as "Not in the demo yet". There are no platform integrations, size recommendations or statistics on the site.
- Size buttons other than "Sample" are disabled because only one variant is modelled. The size example on `/experience` is labelled as illustrative.
- The product page mock on the home page is an illustration; its store name, product name and price are placeholders, and it says so.
