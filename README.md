# Wardrobe — website

A four-page site for Wardrobe, an interactive 3D fitting experience for fashion brands: `/` (3D scroll hero), `/product`, `/experience` (iOS-style 3D viewer) and `/for-brands` (demo request form).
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
npm run model      # source-model/*.glb → public/models/wardrobe.glb (4K) + wardrobe-2k.glb
npm run media      # renders posters and detail stills in public/media/ from the model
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
| `VITE_CONTACT_EMAIL` | Optional address shown as an alternative while no endpoint is set. |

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
scripts/            model pipeline, media capture, verification
verification/       screenshots and report.json from the last `npm run verify`
```

## Browser checks

`npm run build && npm run verify` serves `dist/` and runs 65 checks in headless Google Chrome via Playwright. The last run passed all 65; see `verification/report.json`.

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

Screenshots were also reviewed at 1440×900, 1024×768, 820×1180 and 390×844.

These have not been checked:

- Safari and Firefox
- real iOS and Android devices (touch was simulated in Chrome)
- a real contact endpoint

## Notes

- Copy only claims what the demo does: turning through 360°, front/side/back views and detail close-ups. Visual size comparison and body personalisation are presented on `/product` as "Not in the demo yet". There are no platform integrations, size recommendations or statistics on the site.
- Size buttons other than "Sample" are disabled because only one variant is modelled. The size example on `/experience` is labelled as illustrative.
- The product page mock on the home page is an illustration; its store name, product name and price are placeholders, and it says so.
# still.fashion
