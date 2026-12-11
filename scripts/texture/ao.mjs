// Baked ambient occlusion per vertex.
//
// For every vertex, rays are cast over the hemisphere around its normal against
// the mesh itself and a floor at the soles. Close hits darken more than far ones.
// The result is soft contact shading (armpits, collar, between the legs, shoes on
// the floor) that a single real-time light can't produce. Stored as a vertex
// attribute, it costs nothing at render time.
//
// Work is split over worker threads; each builds its own BVH.

import { Worker } from 'node:worker_threads';
import os from 'node:os';

/**
 * @param {{positions: Float32Array, normals: Float32Array, indices: Uint32Array}} mesh
 * @param {{rays?: number, distance?: number, floorY?: number, log?: Function}} opts
 * @returns {Promise<Float32Array>} occlusion-free fraction per vertex, 0..1
 */
export async function bakeAO(mesh, opts = {}) {
  const { positions, normals, indices } = mesh;
  const V = positions.length / 3;
  const rays = opts.rays ?? 96;
  const distance = opts.distance ?? 0.11;
  const floorY = opts.floorY ?? 0;
  const log = opts.log || (() => {});

  // Weld duplicates (UV seams) so both sides of a seam get the same value.
  const ids = new Uint32Array(V);
  const seen = new Map();
  const wp = [], wn = [];
  for (let v = 0; v < V; v++) {
    const key = `${Math.round(positions[v * 3] * 1e6)},${Math.round(positions[v * 3 + 1] * 1e6)},${Math.round(positions[v * 3 + 2] * 1e6)}`;
    let id = seen.get(key);
    if (id === undefined) {
      id = wp.length / 3; seen.set(key, id);
      wp.push(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
      wn.push(0, 0, 0);
    }
    ids[v] = id;
    wn[id * 3] += normals[v * 3]; wn[id * 3 + 1] += normals[v * 3 + 1]; wn[id * 3 + 2] += normals[v * 3 + 2];
  }
  const W = wp.length / 3;
  const pts = new Float32Array(wp), nrm = new Float32Array(wn);
  for (let w = 0; w < W; w++) {
    const l = Math.hypot(nrm[w * 3], nrm[w * 3 + 1], nrm[w * 3 + 2]) || 1;
    nrm[w * 3] /= l; nrm[w * 3 + 1] /= l; nrm[w * 3 + 2] /= l;
  }

  const threads = Math.max(1, Math.min(10, os.cpus().length - 1));
  const shared = (arr) => {
    const buf = new SharedArrayBuffer(arr.byteLength);
    const view = new arr.constructor(buf);
    view.set(arr);
    return view;
  };
  const sPos = shared(Float32Array.from(positions));
  const sIdx = shared(Uint32Array.from(indices));
  const sPts = shared(pts), sNrm = shared(nrm);
  const out = new Float32Array(new SharedArrayBuffer(W * 4));
  const t0 = Date.now();
  await Promise.all(Array.from({ length: threads }, (_, k) => new Promise((resolve, reject) => {
    const start = Math.floor((W * k) / threads), end = Math.floor((W * (k + 1)) / threads);
    const worker = new Worker(new URL('./ao-worker.mjs', import.meta.url), {
      workerData: { positions: sPos, indices: sIdx, points: sPts, normals: sNrm, out, start, end, rays, distance, floorY, seed: k + 1 },
    });
    worker.on('message', resolve);
    worker.on('error', reject);
    worker.on('exit', (c) => { if (c !== 0) reject(new Error(`AO worker exited with ${c}`)); });
  })));
  log(`ao: ${W} vertices × ${rays} rays on ${threads} threads in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

  // Two light smoothing passes over the welded mesh to remove ray noise.
  const adjStart = new Uint32Array(W + 1);
  for (let i = 0; i < indices.length; i += 3) for (let k = 0; k < 3; k++) adjStart[ids[indices[i + k]] + 1] += 2;
  for (let w = 0; w < W; w++) adjStart[w + 1] += adjStart[w];
  const fill = adjStart.slice(0, W);
  const adj = new Uint32Array(adjStart[W]);
  for (let i = 0; i < indices.length; i += 3) {
    const a = ids[indices[i]], b = ids[indices[i + 1]], c = ids[indices[i + 2]];
    adj[fill[a]++] = b; adj[fill[a]++] = c; adj[fill[b]++] = a; adj[fill[b]++] = c; adj[fill[c]++] = a; adj[fill[c]++] = b;
  }
  let ao = Float32Array.from(out);
  for (let pass = 0; pass < 2; pass++) {
    const next = new Float32Array(W);
    for (let w = 0; w < W; w++) {
      let s = 0, n = 0;
      for (let k = adjStart[w]; k < adjStart[w + 1]; k++) { s += ao[adj[k]]; n++; }
      next[w] = n ? ao[w] * 0.5 + (s / n) * 0.5 : ao[w];
    }
    ao = next;
  }

  const result = new Float32Array(V);
  for (let v = 0; v < V; v++) result[v] = ao[ids[v]];
  return result;
}
