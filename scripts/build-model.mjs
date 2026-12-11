// Builds the web copies of the Wardrobe mannequin from the source GLB.
//
// The geometry is the source mesh, unchanged in topology: positions, normals and
// UVs are only quantised and meshopt-compressed (EXT_meshopt_compression).
// The embedded colour texture and normal map are re-encoded as WebP
// (EXT_texture_webp). Baked ambient occlusion (scripts/texture/ao.mjs) is added as a
// vertex attribute (COLOR_0). The colour texture keeps the existing retouching; on top of
// that, scripts/texture/retouch.mjs repaints a few leftover artifacts (light specks
// and grey mottling where the neck meets the collar, light flecks in the knit, smudges
// on the soles), located in model space; all other texels on the model are untouched.
// Both textures get their padding refilled from the nearest UV island.
//
//   node scripts/build-model.mjs [path/to/source.glb]
//   RETOUCH_DEBUG=1  paints every repainted texel in a flat colour, for checking
//   RETOUCH_DUMP=f   writes the retouched atlas to f (PNG)
//   ONLY=4k          builds only the 4K file (faster while iterating)
//
// Writes public/models/wardrobe.glb (4K textures) and public/models/wardrobe-2k.glb.

import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP } from '@gltf-transform/extensions';
import { reorder, quantize } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import { retouchAtlas } from './texture/retouch.mjs';
import { rasterizeUV, padAtlas } from './texture/uvmap.mjs';
import { bakeAO } from './texture/ao.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.resolve(process.argv[2] || path.join(root, 'source-model/Wardrobe-Meshy-opgeschoond.glb'));
const outDir = path.join(root, 'public/models');

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

// Retouch the full-resolution atlas once; both builds are made from the result.
// The normal map shares the UV layout, so it gets the same island padding.
async function retouchedTextures() {
  const doc = await io.read(source);
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
  const atlas = doc.getRoot().listTextures().find((t) => t.getName() !== 'normal');
  const normal = doc.getRoot().listTextures().find((t) => t.getName() === 'normal');
  const { data, info } = await sharp(Buffer.from(atlas.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const mesh = {
    positions: prim.getAttribute('POSITION').getArray(),
    normals: prim.getAttribute('NORMAL').getArray(),
    uvs: prim.getAttribute('TEXCOORD_0').getArray(),
    indices: prim.getIndices().getArray(),
  };
  console.time('retouch');
  const { map } = retouchAtlas(data, info.width, mesh, { debug: Boolean(process.env.RETOUCH_DEBUG), log: (m) => console.log('  ' + m) });
  console.timeEnd('retouch');
  const raw = (pixels, size) => sharp(pixels, { raw: { width: size, height: size, channels: 3 } }).png({ compressionLevel: 1 }).toBuffer();
  const png = await raw(data, info.width);
  if (process.env.RETOUCH_DUMP) fs.writeFileSync(process.env.RETOUCH_DUMP, png); // for inspection

  const n = await sharp(Buffer.from(normal.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const nmap = n.info.width === info.width ? map : rasterizeUV(mesh, n.info.width);
  console.log(`  normal map: ${padAtlas(n.data, n.info.width, 3, nmap)} padding texels refilled`);
  return { atlasPng: png, normalPng: await raw(n.data, n.info.width) };
}
const { atlasPng, normalPng } = await retouchedTextures();

// Ambient occlusion per vertex, cached by source file: the bake takes a while.
const AO_VERSION = 'ao-v1-192r-0.11';
async function ambientOcclusion() {
  const stat = fs.statSync(source);
  const key = crypto.createHash('sha1').update(`${AO_VERSION}:${stat.size}:${stat.mtimeMs}`).digest('hex').slice(0, 12);
  const cacheDir = path.join(root, 'source-model/.cache');
  const cacheFile = path.join(cacheDir, `ao-${key}.bin`);
  if (fs.existsSync(cacheFile)) {
    console.log('  ao: from cache');
    return new Float32Array(new Uint8Array(fs.readFileSync(cacheFile)).buffer);
  }
  const doc = await io.read(source);
  const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
  const positions = prim.getAttribute('POSITION').getArray();
  let floorY = Infinity;
  for (let i = 1; i < positions.length; i += 3) floorY = Math.min(floorY, positions[i]);
  const ao = await bakeAO({ positions, normals: prim.getAttribute('NORMAL').getArray(), indices: prim.getIndices().getArray() }, {
    floorY, rays: 192, log: (m) => console.log('  ' + m),
  });
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(cacheFile, Buffer.from(ao.buffer));
  return ao;
}
const aoValues = await ambientOcclusion();

async function build(size, file) {
  const doc = await io.read(source);
  const meshes = doc.getRoot().listMeshes();
  if (meshes.length !== 1 || meshes[0].listPrimitives().length !== 1) {
    throw new Error('Expected exactly one mesh with one primitive in the source model.');
  }
  const prim = meshes[0].listPrimitives()[0];
  const before = { vertices: prim.getAttribute('POSITION').getCount(), indices: prim.getIndices().getCount() };

  for (const texture of doc.getRoot().listTextures()) {
    const isNormal = texture.getName() === 'normal';
    let pipeline = sharp(isNormal ? normalPng : atlasPng);
    const meta = await pipeline.metadata();
    if (size < meta.width) pipeline = pipeline.resize(size, size, { kernel: 'lanczos3' });
    const webp = await pipeline
      .webp({ quality: isNormal ? 92 : 90, smartSubsample: !isNormal, effort: 6 })
      .toBuffer();
    texture.setImage(new Uint8Array(webp)).setMimeType('image/webp');
  }
  doc.createExtension(EXTTextureWebP).setRequired(true);

  // Baked occlusion as COLOR_0 (r = g = b = occlusion-free fraction). Topology unchanged.
  const ao = new Uint8Array(aoValues.length * 4);
  for (let v = 0; v < aoValues.length; v++) {
    const a = Math.round(Math.min(1, Math.max(0, aoValues[v])) * 255);
    ao[v * 4] = a; ao[v * 4 + 1] = a; ao[v * 4 + 2] = a; ao[v * 4 + 3] = 255;
  }
  prim.setAttribute('COLOR_0', doc.createAccessor('ao')
    .setType('VEC4').setArray(ao).setNormalized(true)
    .setBuffer(doc.getRoot().listBuffers()[0]));

  // 16-bit positions over a 1-unit-tall model: steps of ~15 µm. 12-bit normals, 14-bit UVs.
  await doc.transform(
    reorder({ encoder: MeshoptEncoder }),
    quantize({ quantizePosition: 16, quantizeNormal: 12, quantizeTexcoord: 14 }),
  );
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: 'filter' });

  const after = doc.getRoot().listMeshes()[0].listPrimitives()[0];
  if (after.getAttribute('POSITION').getCount() !== before.vertices || after.getIndices().getCount() !== before.indices) {
    throw new Error('Vertex or index count changed; the mesh must stay the source mesh.');
  }
  await io.write(path.join(outDir, file), doc);
  const mb = (fs.statSync(path.join(outDir, file)).size / 1e6).toFixed(2);
  console.log(`${file}: ${before.vertices} vertices, ${before.indices / 3} triangles, ${size}px textures, ${mb} MB`);
}

fs.mkdirSync(outDir, { recursive: true });
await build(4096, 'wardrobe.glb');
if (process.env.ONLY !== '4k') await build(2048, 'wardrobe-2k.glb');
