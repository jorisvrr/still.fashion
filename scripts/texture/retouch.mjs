// Texture retouching in model space.
//
// The Meshy atlas is a patchwork, so fixes are described by where a texel sits
// on the model (via rasterizeUV), not by where it sits in the image.
//
//  - Collar: every vertex around the neckline is labelled skin or knit by its own
//    colour. Islands that don't connect to the neck (light specks on the ribbing) or
//    to the jumper (dark fuzz on the neck) are flipped, and the edge is smoothed.
//    Texels are then classified by the interpolated label, so the line between neck
//    and collar is crisp and follows the mesh. Texels on the wrong side are refilled
//    from their own material: the local tone from nearby texels on the model (in 3D),
//    plus grain sampled from the real knit so the ribbing keeps its texture.
//  - Jumper body: isolated light flecks in the black knit; see retouchKnitSpecks.
//  - Soles: dark smears and a black stripe on the inner sides; see retouchSoles.
//  - Padding: every texel outside the UV islands takes the colour of the nearest
//    island (padAtlas), so filtering and mipmaps don't pull other colours into seams.
//
// Edits are limited to these zones; every other texel on the model is left exactly as it was.

import { rasterizeUV, texelPoint, padAtlas } from './uvmap.mjs';

const lumAt = (d, o) => (d[o] * 0.2126 + d[o + 1] * 0.7152 + d[o + 2] * 0.0722) / 255;

function rng(seed = 1) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function adjacency(indices, vertexCount) {
  const deg = new Uint32Array(vertexCount + 1);
  for (let i = 0; i < indices.length; i += 3) {
    deg[indices[i]] += 2; deg[indices[i + 1]] += 2; deg[indices[i + 2]] += 2;
  }
  const start = new Uint32Array(vertexCount + 1);
  for (let v = 0; v < vertexCount; v++) start[v + 1] = start[v] + deg[v];
  const fill = start.slice(0, vertexCount);
  const list = new Uint32Array(start[vertexCount]);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    list[fill[a]++] = b; list[fill[a]++] = c;
    list[fill[b]++] = a; list[fill[b]++] = c;
    list[fill[c]++] = a; list[fill[c]++] = b;
  }
  return { start, list };
}

/** Connected components of vertices where pred(v) is true, restricted to inZone. */
function components(adj, count, pred) {
  const comp = new Int32Array(count).fill(-1);
  const sizes = [];
  const stack = [];
  for (let v = 0; v < count; v++) {
    if (comp[v] >= 0 || !pred(v)) continue;
    const id = sizes.length;
    let size = 0;
    comp[v] = id; stack.push(v);
    while (stack.length) {
      const u = stack.pop(); size++;
      for (let k = adj.start[u]; k < adj.start[u + 1]; k++) {
        const w = adj.list[k];
        if (comp[w] < 0 && pred(w)) { comp[w] = id; stack.push(w); }
      }
    }
    sizes.push(size);
  }
  return { comp, sizes };
}

/**
 * Model-space fill: for texels in `target`, a smooth colour from texels in `valid`
 * that are close on the model in 3D (not close in the atlas, which is a patchwork).
 * Uses a sparse grid of cell averages and a Gaussian over neighbouring cells,
 * widening the search until enough samples are found.
 */
function fill3D(rgb, pos, N, valid, target, cell = 0.0015) {
  const key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  const cells = new Map();
  for (let i = 0; i < N; i++) {
    if (!valid[i]) continue;
    const k = key(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    let c = cells.get(k);
    if (!c) { c = [0, 0, 0, 0, 0, 0, 0]; cells.set(k, c); }
    c[0] += rgb[i * 3]; c[1] += rgb[i * 3 + 1]; c[2] += rgb[i * 3 + 2];
    c[3] += pos[i * 3]; c[4] += pos[i * 3 + 1]; c[5] += pos[i * 3 + 2]; c[6]++;
  }
  const out = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    if (!(target[i] > 0)) continue;
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const gx = Math.floor(x / cell), gy = Math.floor(y / cell), gz = Math.floor(z / cell);
    for (let R = 2; R <= 12; R += 2) {
      const sigma = R * cell * 0.6;
      let r = 0, g = 0, b = 0, w = 0, n = 0;
      for (let dx = -R; dx <= R; dx++) for (let dy = -R; dy <= R; dy++) for (let dz = -R; dz <= R; dz++) {
        const c = cells.get(`${gx + dx},${gy + dy},${gz + dz}`);
        if (!c) continue;
        const d2 = (c[3] / c[6] - x) ** 2 + (c[4] / c[6] - y) ** 2 + (c[5] / c[6] - z) ** 2;
        const k = c[6] * Math.exp(-d2 / (2 * sigma * sigma));
        r += c[0] / c[6] * k; g += c[1] / c[6] * k; b += c[2] / c[6] * k; w += k; n += c[6];
      }
      if (n >= 40 || R === 12) {
        if (w > 0) { out[i * 3] = r / w; out[i * 3 + 1] = g / w; out[i * 3 + 2] = b / w; }
        break;
      }
    }
  }
  return out;
}

/**
 * @param {Uint8Array|Buffer} rgb  atlas pixels, 3 channels, edited in place
 * @param {number} size            atlas width = height
 * @param {{positions, normals, uvs, indices}} mesh
 * @param {{debug?: boolean, log?: Function}} options  debug paints edits: magenta = knit, cyan = neck
 */
export function retouchAtlas(rgb, size, mesh, options = {}) {
  const log = options.log || (() => {});
  const map = rasterizeUV(mesh, size);
  const N = size * size;
  const pos = new Float32Array(N * 3).fill(NaN);
  const p = new Float64Array(3);
  for (let i = 0; i < N; i++) {
    if (!texelPoint(map, mesh, i, p)) continue;
    pos[i * 3] = p[0]; pos[i * 3 + 1] = p[1]; pos[i * 3 + 2] = p[2];
  }
  const edited = new Uint8Array(N);
  const ctx = { rgb, size, mesh, map, pos, N, log, edited, debug: Boolean(options.debug) };
  const stats = {
    collar: retouchCollar(ctx),
    knit: retouchKnitSpecks(ctx),
    soles: retouchSoles(ctx),
  };
  stats.padded = padAtlas(rgb, size, 3, map);
  log(`padding: ${stats.padded} texels outside the islands refilled from the nearest island`);
  return { stats, map };
}

/** Vertices duplicated along UV seams share a position: map each to one welded id. */
function weld(P) {
  const V = P.length / 3;
  const ids = new Uint32Array(V);
  const seen = new Map();
  let n = 0;
  for (let v = 0; v < V; v++) {
    const key = `${Math.round(P[v * 3] * 1e6)},${Math.round(P[v * 3 + 1] * 1e6)},${Math.round(P[v * 3 + 2] * 1e6)}`;
    let id = seen.get(key);
    if (id === undefined) { id = n++; seen.set(key, id); }
    ids[v] = id;
  }
  return { ids, count: n };
}

function retouchCollar(ctx) {
  const { rgb, size, mesh, map, pos, N, log } = ctx;
  const P = mesh.positions, I = mesh.indices;
  const V = P.length / 3;
  const { ids, count: W } = weld(P);
  const WI = new Uint32Array(I.length);
  for (let k = 0; k < I.length; k++) WI[k] = ids[I[k]];
  const WP = new Float32Array(W * 3);
  for (let v = 0; v < V; v++) for (let c = 0; c < 3; c++) WP[ids[v] * 3 + c] = P[v * 3 + c];

  // Neck axis, from the neck just above the collar.
  let sx = 0, sz = 0, cnt = 0;
  for (let v = 0; v < W; v++) {
    const y = WP[v * 3 + 1];
    if (y > 0.892 && y < 0.9 && Math.abs(WP[v * 3]) < 0.06) { sx += WP[v * 3]; sz += WP[v * 3 + 2]; cnt++; }
  }
  const cx = sx / cnt, cz = sz / cnt;
  const Y0 = 0.815, Y1 = 0.905, RMAX = 0.115;
  const inZone = (x, y, z) => y > Y0 && y < Y1 && Math.hypot(x - cx, z - cz) < RMAX;
  const vZone = new Uint8Array(W);
  for (let v = 0; v < W; v++) vZone[v] = inZone(WP[v * 3], WP[v * 3 + 1], WP[v * 3 + 2]) ? 1 : 0;

  // Mean texel luminance per triangle, then per (welded) vertex.
  const T = I.length / 3;
  const triSum = new Float32Array(T), triCnt = new Uint32Array(T);
  for (let i = 0; i < N; i++) {
    const t = map.tri[i];
    if (t < 0) continue;
    if (!vZone[WI[t * 3]] && !vZone[WI[t * 3 + 1]] && !vZone[WI[t * 3 + 2]]) continue;
    triSum[t] += lumAt(rgb, i * 3); triCnt[t]++;
  }
  const vSum = new Float32Array(W), vCnt = new Float32Array(W);
  for (let t = 0; t < T; t++) {
    if (!triCnt[t]) continue;
    const m = triSum[t] / triCnt[t];
    for (let k = 0; k < 3; k++) { const v = WI[t * 3 + k]; vSum[v] += m; vCnt[v]++; }
  }
  // label: 1 = skin, 0 = knit. Outside the zone: head above is skin, the rest knit.
  let label = new Uint8Array(W);
  for (let v = 0; v < W; v++) {
    if (!vZone[v]) { label[v] = WP[v * 3 + 1] >= Y1 ? 1 : 0; continue; }
    label[v] = vCnt[v] && vSum[v] / vCnt[v] > 0.3 ? 1 : 0;
  }

  const adj = adjacency(WI, W);
  // Islands: skin must connect to the head, knit to the jumper outside the zone.
  const flipIslands = () => {
    let flipped = 0;
    for (const value of [1, 0]) {
      const { comp } = components(adj, W, (v) => label[v] === value);
      const keep = new Set();
      for (let v = 0; v < W; v++) if (comp[v] >= 0 && !vZone[v]) keep.add(comp[v]);
      for (let v = 0; v < W; v++) {
        if (vZone[v] && label[v] === value && !keep.has(comp[v])) { label[v] = 1 - value; flipped++; }
      }
    }
    return flipped;
  };
  let flipped = flipIslands();
  // Smooth the edge: a few majority passes over the 1-ring, then islands again.
  for (let pass = 0; pass < 3; pass++) {
    const next = label.slice();
    for (let v = 0; v < W; v++) {
      if (!vZone[v]) continue;
      let sum = 0, c = 0;
      for (let k = adj.start[v]; k < adj.start[v + 1]; k++) { sum += label[adj.list[k]]; c++; }
      next[v] = (sum + label[v] * 2) / (c + 2) > 0.5 ? 1 : 0;
    }
    label = next;
  }
  flipped += flipIslands();
  log(`collar: neck axis (${cx.toFixed(4)}, ${cz.toFixed(4)}), ${W} welded vertices, ${flipped} labels flipped`);

  // Ring distance (in mesh edges) from the skin/knit line, up to MAXR.
  const MAXR = 6;
  const ring = new Uint8Array(W).fill(255);
  let frontier = [];
  for (let v = 0; v < W; v++) {
    if (!vZone[v]) continue;
    for (let k = adj.start[v]; k < adj.start[v + 1]; k++) {
      if (label[adj.list[k]] !== label[v]) { ring[v] = 0; frontier.push(v); break; }
    }
  }
  for (let d = 1; d <= MAXR; d++) {
    const next = [];
    for (const v of frontier) for (let k = adj.start[v]; k < adj.start[v + 1]; k++) {
      const w = adj.list[k];
      if (ring[w] === 255 && vZone[w]) { ring[w] = d; next.push(w); }
    }
    frontier = next;
  }

  // A continuous version of the label, relaxed a few times, gives a smooth line
  // instead of one that zig-zags along triangle edges.
  let field = Float32Array.from(label);
  for (let pass = 0; pass < 4; pass++) {
    const next = field.slice();
    for (let v = 0; v < W; v++) {
      if (!vZone[v]) continue;
      let sum = 0, c = 0;
      for (let k = adj.start[v]; k < adj.start[v + 1]; k++) { sum += field[adj.list[k]]; c++; }
      next[v] = 0.4 * field[v] + 0.6 * (sum / c);
    }
    field = next;
  }

  // Per texel: interpolated label and ring distance.
  const s = new Float32Array(N).fill(-1);
  const rd = new Float32Array(N).fill(255);
  for (let i = 0; i < N; i++) {
    const t = map.tri[i];
    if (t < 0) continue;
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (!inZone(x, y, z)) continue;
    const w0 = map.bary[i * 2], w1 = map.bary[i * 2 + 1], w2 = 1 - w0 - w1;
    const a = WI[t * 3], b = WI[t * 3 + 1], c = WI[t * 3 + 2];
    s[i] = field[a] * w0 + field[b] * w1 + field[c] * w2;
    rd[i] = Math.min(ring[a], 254) * w0 + Math.min(ring[b], 254) * w1 + Math.min(ring[c], 254) * w2;
  }

  // Which texels are wrong for their side?
  //  knit side: lighter than knit anywhere in the zone; near the line, lighter than typical knit
  //  skin side: darker than the mannequin tone; near the line, everything (the ragged fringe)
  const knitValid = new Uint8Array(N), skinValid = new Uint8Array(N);
  const knitFix = new Float32Array(N), skinFix = new Float32Array(N);
  const knitL = [];
  for (let i = 0; i < N; i++) if (s[i] >= 0 && s[i] < 0.5 && rd[i] > 4) knitL.push(lumAt(rgb, i * 3));
  knitL.sort((a, b) => a - b);
  const q = (f) => knitL[Math.floor(f * (knitL.length - 1))];
  const kMed = q(0.5), k90 = q(0.9);
  log(`collar: knit luminance median ${kMed.toFixed(3)}, p90 ${k90.toFixed(3)}, p99 ${q(0.99).toFixed(3)}`);
  const knitGrain = [];
  const knitMean = [0, 0, 0];
  for (let i = 0; i < N; i++) {
    if (s[i] < 0) continue;
    const L = lumAt(rgb, i * 3);
    if (s[i] < 0.5) {
      const near = 1 - smoothstep(3, 5, rd[i]);
      const bad = Math.max(smoothstep(0.15, 0.24, L), near * smoothstep(k90, k90 + 0.04, L));
      if (bad > 0) knitFix[i] = bad;
      else {
        knitValid[i] = 1;
        if (rd[i] > 3) { knitGrain.push(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]); for (let c = 0; c < 3; c++) knitMean[c] += rgb[i * 3 + c]; }
      }
    } else {
      const near = 1 - smoothstep(2.5, 4, rd[i]);
      const bad = Math.max(1 - smoothstep(0.4, 0.5, L), near);
      if (bad > 0) skinFix[i] = bad;
      else skinValid[i] = 1;
    }
  }
  const kn = knitGrain.length / 3;
  for (let c = 0; c < 3; c++) knitMean[c] /= kn;
  const knitFill = fill3D(rgb, pos, N, knitValid, knitFix);
  const skinFill = fill3D(rgb, pos, N, skinValid, skinFix);

  const rand = rng(11);
  let knitCount = 0, skinCount = 0;
  for (let i = 0; i < N; i++) {
    if (knitFix[i] > 0) {
      const g = Math.floor(rand() * kn) * 3;
      const a = knitFix[i];
      for (let c = 0; c < 3; c++) {
        // local tone from the fill + the grain of a real knit texel
        const v = knitFill[i * 3 + c] + (knitGrain[g + c] - knitMean[c]);
        rgb[i * 3 + c] = Math.round(Math.max(0, Math.min(255, rgb[i * 3 + c] * (1 - a) + v * a)));
      }
      if (ctx.debug) { rgb[i * 3] = 255; rgb[i * 3 + 1] = 0; rgb[i * 3 + 2] = 255; }
      ctx.edited[i] = 1;
      knitCount++;
    } else if (skinFix[i] > 0) {
      const a = skinFix[i];
      const jitter = (rand() - 0.5) * 2;
      for (let c = 0; c < 3; c++) {
        const v = skinFill[i * 3 + c] + jitter;
        rgb[i * 3 + c] = Math.round(Math.max(0, Math.min(255, rgb[i * 3 + c] * (1 - a) + v * a)));
      }
      if (ctx.debug) { rgb[i * 3] = 0; rgb[i * 3 + 1] = 255; rgb[i * 3 + 2] = 255; }
      ctx.edited[i] = 1;
      skinCount++;
    }
  }
  log(`collar: ${knitCount} texels refilled as knit, ${skinCount} as neck`);
  return { knitCount, skinCount, flipped };
}

/**
 * Jumper body: the source has a few light flecks in the black knit (a white sliver
 * along the back hem seam, a fleck between arm and torso). A fleck is a texel far
 * lighter than any knit, inside a neighbourhood that is almost all dark knit (so
 * hands, jeans and the neck never qualify). Each fleck and a small halo around it
 * are refilled as knit: local tone from nearby clean knit in 3D, plus real grain.
 */
function retouchKnitSpecks(ctx) {
  const { rgb, pos, N, log } = ctx;
  const Y0 = 0.585, Y1 = 0.83;   // above the hem ribbing, below the shoulders
  const CORE = 0.14;             // knit p99 is ~0.1; the flecks are 0.2–0.8
  const HALO = 0.003;            // grey fringe around a fleck, in model units
  const inBody = (i) => {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (!(y >= Y0 && y < Y1) || ctx.edited[i]) return false;
    return !(y > 0.815 && Math.hypot(x, z) < 0.115); // collar zone is handled elsewhere
  };

  // Dark fraction of every 1 cm cell, read over a 3×3×3 neighbourhood.
  const CELL = 0.01;
  const cellKey = (x, y, z) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)},${Math.floor(z / CELL)}`;
  const cells = new Map();
  for (let i = 0; i < N; i++) {
    const y = pos[i * 3 + 1];
    if (!(y >= Y0 - CELL && y < Y1 + CELL)) continue;
    const k = cellKey(pos[i * 3], y, pos[i * 3 + 2]);
    let c = cells.get(k);
    if (!c) cells.set(k, (c = [0, 0]));
    c[0]++;
    if (lumAt(rgb, i * 3) < 0.1) c[1]++;
  }
  const darkFrac = (x, y, z) => {
    const gx = Math.floor(x / CELL), gy = Math.floor(y / CELL), gz = Math.floor(z / CELL);
    let n = 0, d = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const e = cells.get(`${gx + a},${gy + b},${gz + c}`);
      if (e) { n += e[0]; d += e[1]; }
    }
    return n ? d / n : 0;
  };

  // Fleck cores, bucketed for the halo distance test.
  const H = HALO;
  const cores = new Map();
  const hKey = (x, y, z) => `${Math.floor(x / H)},${Math.floor(y / H)},${Math.floor(z / H)}`;
  let coreCount = 0;
  for (let i = 0; i < N; i++) {
    if (!inBody(i) || lumAt(rgb, i * 3) <= CORE) continue;
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (darkFrac(x, y, z) < 0.75) continue;
    const k = hKey(x, y, z);
    if (!cores.has(k)) cores.set(k, []);
    cores.get(k).push(x, y, z);
    coreCount++;
  }
  if (!coreCount) { log('knit: no flecks found'); return { count: 0 }; }
  const nearCore = (x, y, z) => {
    const gx = Math.floor(x / H), gy = Math.floor(y / H), gz = Math.floor(z / H);
    let best = Infinity;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const list = cores.get(`${gx + a},${gy + b},${gz + c}`);
      if (!list) continue;
      for (let j = 0; j < list.length; j += 3) best = Math.min(best, (list[j] - x) ** 2 + (list[j + 1] - y) ** 2 + (list[j + 2] - z) ** 2);
    }
    return Math.sqrt(best);
  };

  const fix = new Float32Array(N), valid = new Uint8Array(N);
  const grain = [], mean = [0, 0, 0];
  for (let i = 0; i < N; i++) {
    if (!inBody(i)) continue;
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const L = lumAt(rgb, i * 3);
    const d = nearCore(x, y, z);
    const bad = Math.max(1 - smoothstep(HALO * 0.6, HALO, d), d < HALO * 3 ? smoothstep(0.085, 0.12, L) : 0);
    if (bad > 0) { fix[i] = bad; continue; }
    if (L < 0.1) {
      valid[i] = 1;
      if (d < 0.03) { grain.push(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]); for (let c = 0; c < 3; c++) mean[c] += rgb[i * 3 + c]; }
    }
  }
  const gn = grain.length / 3;
  for (let c = 0; c < 3; c++) mean[c] /= gn;
  const tone = fill3D(rgb, pos, N, valid, fix);
  const rand = rng(23);
  let count = 0;
  for (let i = 0; i < N; i++) {
    if (!(fix[i] > 0)) continue;
    const g = Math.floor(rand() * gn) * 3;
    const a = fix[i];
    for (let c = 0; c < 3; c++) {
      const v = tone[i * 3 + c] + (grain[g + c] - mean[c]);
      rgb[i * 3 + c] = Math.round(Math.max(0, Math.min(255, rgb[i * 3 + c] * (1 - a) + v * a)));
    }
    if (ctx.debug) { rgb[i * 3] = 255; rgb[i * 3 + 1] = 160; rgb[i * 3 + 2] = 0; }
    ctx.edited[i] = 1;
    count++;
  }
  log(`knit: ${coreCount} fleck texels found, ${count} refilled with their halo`);
  return { count, coreCount };
}

/**
 * Soles: the gum sole is a beige band from the ground up to a wavy line where the
 * suede upper starts. On the inner sides, where the shoes face each other, the
 * source texture has dark smears and a black stripe running down across the sole.
 * Per shoe, the sole line is found per angle with a high percentile over a wide
 * window (so the stripe doesn't move it). Below it, the sole is rebuilt by frequency
 * separation: each texel keeps its own fine grain, and its broad tone comes from a
 * smooth reference field (a high percentile over ±60°, which smears can't pull
 * down). The black stripe gets that tone plus grain sampled from the real sole.
 */
function retouchSoles(ctx) {
  const { rgb, mesh, map, pos, N, log } = ctx;
  const P = mesh.positions;
  const YMAX = 0.04;
  const nrm = new Float64Array(3), pt = new Float64Array(3);
  let total = 0;
  const result = {};
  for (const side of [-1, 1]) {
    let sx = 0, sz = 0, n = 0;
    for (let v = 0; v < P.length / 3; v++) {
      if (P[v * 3 + 1] < 0.012 && Math.sign(P[v * 3]) === side) { sx += P[v * 3]; sz += P[v * 3 + 2]; n++; }
    }
    const cx = sx / n, cz = sz / n;
    const BINS = 360, YS = 80; // 1° bins, 0.0005 slices
    const beige = new Float32Array(BINS * YS), all = new Float32Array(BINS * YS);
    const binOf = (x, z) => Math.min(BINS - 1, Math.floor(((Math.atan2(x - cx, z - cz) + Math.PI) / (2 * Math.PI)) * BINS));
    const isBeige = (o) => lumAt(rgb, o) > 0.38 && rgb[o] - rgb[o + 2] > 15;
    const onShoe = (x, y, z) => y < YMAX && Math.sign(x) === side && Math.hypot(x - cx, z - cz) < 0.12;
    // outward-facing texels only: the sidewall, not the underside
    const outward = (i) => {
      texelPoint(map, mesh, i, pt, nrm);
      const rx = pt[0] - cx, rz = pt[2] - cz, rl = Math.hypot(rx, rz) || 1;
      return (nrm[0] * rx + nrm[2] * rz) / rl > 0.25;
    };
    for (let i = 0; i < N; i++) {
      const x = pos[i * 3]; if (Number.isNaN(x)) continue;
      const y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      if (!onShoe(x, y, z) || !outward(i)) continue;
      const k = binOf(x, z) * YS + Math.min(YS - 1, Math.floor(y / 0.0005));
      all[k]++; if (isBeige(i * 3)) beige[k]++;
    }
    // per angle: top of the beige band (scan up from just above the ground)
    const raw = new Float64Array(BINS).fill(NaN);
    for (let b = 0; b < BINS; b++) {
      let top = NaN;
      for (let j = 4; j < YS; j++) {
        const k = b * YS + j;
        if (all[k] < 2) continue;
        if (beige[k] / all[k] >= 0.5) top = (j + 1) * 0.0005; else if (!Number.isNaN(top) && j * 0.0005 > top + 0.003) break;
      }
      raw[b] = top;
    }
    // Smears only ever pull the estimate down, so take a high percentile over ±25°.
    const line = circularPercentileNaN(raw, 25, 0.8);
    const fin = line.filter((v) => !Number.isNaN(v));
    log(`sole ${side < 0 ? 'left' : 'right'}: centre (${cx.toFixed(3)}, ${cz.toFixed(3)}), sole line ${Math.min(...fin).toFixed(4)}–${Math.max(...fin).toFixed(4)}`);

    // Where the stripe broke the line, the source line sits far below the
    // neighbours' line: edits may go right up to the line there.
    const brokenRaw = new Uint8Array(BINS);
    for (let b = 0; b < BINS; b++) brokenRaw[b] = Number.isNaN(raw[b]) || raw[b] < line[b] - 0.003 ? 1 : 0;
    // how far below the line edits stop: 1.8 mm normally, 0.3 mm where the line was
    // broken, blended over ±8° so the edge doesn't step
    const stopBelow = new Float64Array(BINS);
    for (let b = 0; b < BINS; b++) {
      let sum = 0;
      for (let d = -8; d <= 8; d++) sum += brokenRaw[(b + d + BINS) % BINS];
      stopBelow[b] = 0.0018 - 0.0015 * Math.min(1, (sum / 17) * 1.6);
    }

    // Sole texels and a robust local tone per angle and height: a high percentile
    // of brightness over a window, which smears (always darker) can't pull down.
    const HB = 64;
    const hist = new Uint32Array(BINS * YS * HB);
    const cellOf = new Int32Array(N).fill(-1);
    const solePx = [];
    let mean = [0, 0, 0];
    for (let i = 0; i < N; i++) {
      const x = pos[i * 3]; if (Number.isNaN(x)) continue;
      const y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      if (!onShoe(x, y, z)) continue;
      const bin = binOf(x, z), yl = line[bin];
      if (Number.isNaN(yl) || y > yl - stopBelow[bin]) continue;
      const cell = bin * YS + Math.min(YS - 1, Math.floor(y / 0.0005));
      cellOf[i] = cell;
      const o = i * 3, L = lumAt(rgb, o);
      if (L > 0.2 && rgb[o] - rgb[o + 2] > 8) hist[cell * HB + Math.min(HB - 1, Math.floor(L * HB))]++;
      if (isBeige(o)) { solePx.push(i); for (let c = 0; c < 3; c++) mean[c] += rgb[o + c]; }
    }
    mean = mean.map((v) => v / solePx.length);
    const meanL = (mean[0] * 0.2126 + mean[1] * 0.7152 + mean[2] * 0.0722) / 255;
    // Reference tone per (angle, height): 80th percentile over ±60° and ±0.5 mm,
    // smoothed across angles. The window is wider than any smear, and a high
    // percentile ignores darker texels; one global offset (the typical gap between
    // the 80th percentile and the median) brings it back to a typical tone.
    const p80 = new Float32Array(BINS * YS).fill(NaN), gaps = [];
    for (let j = 0; j < YS; j++) {
      for (let b0 = 0; b0 < BINS; b0++) {
        const h = new Uint32Array(HB);
        let total = 0;
        for (let db = -60; db <= 60; db++) for (let dj = -1; dj <= 1; dj++) {
          const jj = j + dj; if (jj < 0 || jj >= YS) continue;
          const c = ((b0 + db + BINS) % BINS) * YS + jj;
          for (let k = 0; k < HB; k++) { const v = hist[c * HB + k]; if (v) { h[k] += v; total += v; } }
        }
        if (total < 30) continue;
        let acc = 0, q50 = NaN, q80 = NaN;
        for (let k = 0; k < HB; k++) {
          acc += h[k];
          if (Number.isNaN(q50) && acc >= 0.5 * total) q50 = (k + 0.5) / HB;
          if (acc >= 0.8 * total) { q80 = (k + 0.5) / HB; break; }
        }
        p80[b0 * YS + j] = q80;
        gaps.push(q80 - q50);
      }
    }
    gaps.sort((x, y) => x - y);
    const gap = gaps[gaps.length >> 1] || 0;
    const toneS = new Float32Array(BINS * YS).fill(NaN);
    for (let j = 0; j < YS; j++) for (let b0 = 0; b0 < BINS; b0++) {
      let sum = 0, n = 0;
      for (let db = -10; db <= 10; db++) { const v = p80[((b0 + db + BINS) % BINS) * YS + j]; if (!Number.isNaN(v)) { sum += v; n++; } }
      if (n) toneS[b0 * YS + j] = sum / n - gap;
    }
    const toneOf = (cell) => {
      const v = toneS[cell];
      return Number.isNaN(v) ? meanL : v;
    };

    // Frequency separation: each texel's fine grain (its difference from a 3D blur
    // of the sole) is kept, and its broad tone is replaced by the smooth reference
    // field above. Smears are broad-tone errors, so they disappear, while the gum's
    // texture stays. Texels that aren't gum sole at all (the black stripe) get the
    // reference tone plus grain sampled from the real sole.
    const gum = new Uint8Array(N), soleMask = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      if (cellOf[i] < 0) continue;
      soleMask[i] = 1;
      const o = i * 3;
      if (lumAt(rgb, o) > 0.22 && rgb[o] - rgb[o + 2] > 6) gum[i] = 1;
    }
    // A fine blur over all sole texels: what it removes is the gum's texel-level grain;
    // anything broader (smears) stays in the blur and is replaced below.
    const low = fill3D(rgb, pos, N, soleMask, soleMask, 0.0005);
    const rand = rng(side < 0 ? 21 : 22);
    let count = 0;
    for (let i = 0; i < N; i++) {
      const cell = cellOf[i];
      if (cell < 0) continue;
      const o = i * 3, L = lumAt(rgb, o);
      const y = pos[i * 3 + 1];
      const bin = Math.floor(cell / YS), yl = line[bin];
      const top = yl - stopBelow[bin];
      // the clean broad tone: the smooth reference field, in the sole's own colour
      const k = toneOf(cell) / meanL;
      if (y < 0.004 ? L < 0.15 : !gum[i]) {
        // not gum sole at all (the black stripe): clean tone + grain from the real sole
        const g = solePx[Math.floor(rand() * solePx.length)] * 3;
        for (let c = 0; c < 3; c++) rgb[o + c] = Math.round(Math.max(0, Math.min(255, mean[c] * k + (rgb[g + c] - mean[c]) * 0.8)));
      } else {
        // feather toward the shaded bottom edge and toward the sole line
        const a = smoothstep(0.0035, 0.0075, y) * (1 - smoothstep(top - 0.001, top, y));
        if (a <= 0) continue;
        for (let c = 0; c < 3; c++) {
          const grain = Math.max(-18, Math.min(18, rgb[o + c] - low[o + c]));
          const v = mean[c] * k + grain;
          rgb[o + c] = Math.round(Math.max(0, Math.min(255, rgb[o + c] * (1 - a) + v * a)));
        }
      }
      if (ctx.debug) { rgb[o] = 255; rgb[o + 1] = 0; rgb[o + 2] = 255; }
      ctx.edited[i] = 1;
      count++;
    }
    result[side < 0 ? 'left' : 'right'] = count;
    total += count;
  }
  log(`soles: ${total} texels refilled`);
  return result;
}

function circularPercentileNaN(values, radius, q) {
  const n = values.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const w = [];
    for (let k = -radius; k <= radius; k++) { const v = values[(i + k + n) % n]; if (!Number.isNaN(v)) w.push(v); }
    w.sort((a, b) => a - b);
    out[i] = w.length ? w[Math.min(w.length - 1, Math.floor(q * w.length))] : NaN;
  }
  return out;
}
