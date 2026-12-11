// Rasterises a mesh into its own UV space: for every texel, which triangle covers
// it and where on that triangle (barycentrics). From that, each texel's 3D
// position and normal can be looked up, so texture edits can be described in
// model space ("the inside of the collar") instead of in the patchwork atlas.

export function rasterizeUV({ positions, normals, uvs, indices }, size) {
  const tri = new Int32Array(size * size).fill(-1);
  const bary = new Float32Array(size * size * 2);
  const triCount = indices.length / 3;
  for (let t = 0; t < triCount; t++) {
    const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2];
    const ax = uvs[a * 2] * size, ay = uvs[a * 2 + 1] * size;
    const bx = uvs[b * 2] * size, by = uvs[b * 2 + 1] * size;
    const cx = uvs[c * 2] * size, cy = uvs[c * 2 + 1] * size;
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-12) continue;
    const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx))), maxX = Math.min(size - 1, Math.ceil(Math.max(ax, bx, cx)));
    const minY = Math.max(0, Math.floor(Math.min(ay, by, cy))), maxY = Math.min(size - 1, Math.ceil(Math.max(ay, by, cy)));
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5;
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5;
        const w0 = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / area;
        const w1 = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
        const i = y * size + x;
        tri[i] = t;
        bary[i * 2] = w0;
        bary[i * 2 + 1] = w1;
      }
    }
  }
  return { size, tri, bary };
}

/** Writes the model-space position (and optionally normal) of texel i into out. Returns false if uncovered. */
export function texelPoint(map, mesh, i, out, outNormal) {
  const t = map.tri[i];
  if (t < 0) return false;
  const { positions, normals, indices } = mesh;
  const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2];
  const w0 = map.bary[i * 2], w1 = map.bary[i * 2 + 1], w2 = 1 - w0 - w1;
  for (let k = 0; k < 3; k++) out[k] = positions[a * 3 + k] * w0 + positions[b * 3 + k] * w1 + positions[c * 3 + k] * w2;
  if (outNormal) {
    for (let k = 0; k < 3; k++) outNormal[k] = normals[a * 3 + k] * w0 + normals[b * 3 + k] * w1 + normals[c * 3 + k] * w2;
    const l = Math.hypot(outNormal[0], outNormal[1], outNormal[2]) || 1;
    outNormal[0] /= l; outNormal[1] /= l; outNormal[2] /= l;
  }
  return true;
}

/**
 * Fills every texel that no triangle covers with the colour of the nearest island,
 * ring by ring outwards (each new texel averages its already-filled neighbours).
 * Texture filtering and mipmaps read past island edges; the source padding gets
 * lighter a few texels out, which showed as light hairlines along seams on the
 * black knit at lower mip levels. Covered texels are not changed.
 * @returns number of texels filled
 */
export function padAtlas(pixels, size, channels, map) {
  const N = size * size;
  const ring = new Int32Array(N).fill(-1);
  let frontier = [];
  for (let i = 0; i < N; i++) if (map.tri[i] >= 0) { ring[i] = 0; frontier.push(i); }
  const acc = new Float64Array(channels);
  let filled = 0;
  for (let r = 1; frontier.length; r++) {
    const next = [];
    for (const i of frontier) {
      const x = i % size, y = (i - x) / size;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const j = ny * size + nx;
        if (ring[j] !== -1) continue;
        ring[j] = r;
        next.push(j);
      }
    }
    for (const i of next) {
      const x = i % size, y = (i - x) / size;
      acc.fill(0);
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        const j = ny * size + nx;
        if (ring[j] < 0 || ring[j] >= r) continue;
        for (let c = 0; c < channels; c++) acc[c] += pixels[j * channels + c];
        n++;
      }
      for (let c = 0; c < channels; c++) pixels[i * channels + c] = Math.round(acc[c] / n);
    }
    filled += next.length;
    frontier = next;
  }
  return filled;
}
