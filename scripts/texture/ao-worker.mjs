// Worker for ao.mjs: casts hemisphere rays for a range of vertices.
import { workerData, parentPort } from 'node:worker_threads';
import { BufferGeometry, BufferAttribute, Ray, Vector3, DoubleSide } from 'three';
import { MeshBVH } from 'three-mesh-bvh';

const { positions, indices, points, normals, out, start, end, rays, distance, floorY, seed } = workerData;

const geometry = new BufferGeometry();
geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
geometry.setIndex(new BufferAttribute(new Uint32Array(indices), 1));
const bvh = new MeshBVH(geometry, { maxLeafSize: 8 });

// Cosine-weighted directions on a Fibonacci spiral (low discrepancy), in a local frame.
const local = [];
const golden = Math.PI * (3 - Math.sqrt(5));
for (let i = 0; i < rays; i++) {
  const u = (i + 0.5) / rays;
  const r = Math.sqrt(u);
  const phi = i * golden;
  local.push([r * Math.cos(phi), r * Math.sin(phi), Math.sqrt(1 - u)]);
}

let s = seed >>> 0;
const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);

const ray = new Ray();
const n = new Vector3(), t = new Vector3(), b = new Vector3(), o = new Vector3(), d = new Vector3();
for (let w = start; w < end; w++) {
  n.set(normals[w * 3], normals[w * 3 + 1], normals[w * 3 + 2]);
  // frame around the normal, randomly rotated per vertex to decorrelate the pattern
  t.set(Math.abs(n.x) < 0.9 ? 1 : 0, Math.abs(n.x) < 0.9 ? 0 : 1, 0).cross(n).normalize();
  b.crossVectors(n, t);
  const rot = rand() * Math.PI * 2, cr = Math.cos(rot), sr = Math.sin(rot);
  o.set(points[w * 3], points[w * 3 + 1], points[w * 3 + 2]).addScaledVector(n, 0.0004);
  let occ = 0;
  for (const [lx0, ly0, lz] of local) {
    const lx = lx0 * cr - ly0 * sr, ly = lx0 * sr + ly0 * cr;
    d.set(0, 0, 0).addScaledVector(t, lx).addScaledVector(b, ly).addScaledVector(n, lz).normalize();
    ray.origin.copy(o); ray.direction.copy(d);
    let dist = Infinity;
    const hit = bvh.raycastFirst(ray, DoubleSide, 0, distance);
    if (hit) dist = hit.distance;
    if (d.y < -1e-4) {
      const tf = (o.y - floorY) / -d.y;
      if (tf < dist) dist = tf;
    }
    if (dist < distance) {
      const x = dist / distance;
      occ += 1 - x * x; // close hits count fully, far hits fade out
    }
  }
  out[w] = 1 - occ / rays;
}
parentPort.postMessage('done');
