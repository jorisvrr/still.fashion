// One textured mesh, one orthographic camera, one fixed light.
// Used by the home hero, the experience viewer and the media capture page.
//
// Angle convention (same as the reference turntables): 0 = front, increasing
// angles turn the nose toward image-left, 90° = profile looking left, 180° = back.

import {
  WebGLRenderer, Scene, OrthographicCamera, Group, Mesh, ShaderMaterial,
  PlaneGeometry, Vector2, Vector3, NoColorSpace, SRGBColorSpace, DoubleSide, BufferAttribute,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export const MODEL_HEIGHT = 1; // the source model is normalised to 1 unit tall, soles at y = 0

export function hasWebGL2() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    const ok = Boolean(gl);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return ok;
  } catch {
    return false;
  }
}

export function modelUrl() {
  const base = import.meta.env.BASE_URL || '/';
  const conn = navigator.connection;
  const light = (conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ''))) ||
    (navigator.deviceMemory && navigator.deviceMemory < 4);
  return `${base}models/${light ? 'mannequin-2k.glb' : 'mannequin.glb'}`;
}

// Coarsest mip level the shader may sample (see the fragment shader). Exported for checks.
export const MAX_TEXTURE_LOD = 1;

let assetPromise = null;

/** Loads the GLB once per page. onProgress receives 0..1 when the size is known. */
export function loadMannequin(onProgress) {
  if (assetPromise) return assetPromise;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  assetPromise = new Promise((resolve, reject) => {
    loader.load(
      modelUrl(),
      (gltf) => {
        let source = null;
        gltf.scene.traverse((o) => { if (o.isMesh && !source) source = o; });
        if (!source) return reject(new Error('No mesh in model'));
        source.updateWorldMatrix(true, false);
        const m = source.material;
        // Baked occlusion arrives as COLOR_0; without it (older builds) use 1 = unoccluded.
        const geo = source.geometry;
        const baked = geo.getAttribute('color');
        geo.setAttribute('aoAttr', baked || new BufferAttribute(new Float32Array(geo.getAttribute('position').count * 4).fill(1), 4));
        resolve({
          geometry: source.geometry,
          matrix: source.matrixWorld.clone(),
          colorMap: m.map,
          normalMap: m.normalMap,
          normalScale: m.normalScale ? m.normalScale.clone() : new Vector2(0.32, 0.32),
        });
      },
      (e) => { if (onProgress && e.total) onProgress(Math.min(1, e.loaded / e.total)); },
      (err) => { assetPromise = null; reject(err); },
    );
  });
  return assetPromise;
}

const vertexShader = /* glsl */`
  attribute vec4 aoAttr;
  varying vec2 vUv;
  varying vec3 vViewPos;
  varying vec3 vViewNormal;
  varying float vHeight;
  varying float vAO;
  void main() {
    vUv = uv;
    vAO = aoAttr.r;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vHeight = world.y;
    vec4 mv = viewMatrix * world;
    vViewPos = mv.xyz;
    vViewNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * mv;
  }
`;

// A small studio, in linear light:
//  - soft hemisphere light (bright from above, a dimmer bounce from the floor),
//    shadowed by the baked ambient occlusion
//  - a key light from the upper left and a gentle fill from the right; the lights
//    stay with the camera, so the model turns through them like on a turntable
//  - per material, recognised from the texture colour: a satin highlight on the
//    mannequin, a soft sheen on knit and denim, a matte gum sole
// The result goes through a neutral highlight roll-off (from Khronos PBR Neutral),
// which keeps garment colours true, and is written as sRGB.
const fragmentShader = /* glsl */`
  uniform sampler2D colorMap;
  uniform sampler2D normalMap;
  uniform vec2 normalScale;
  uniform float useNormalMap;
  uniform float exposure;
  uniform float aoStrength;
  uniform float maxUvDeriv; // UV derivative cap = 2^maxLod / texture size (see setAsset)
  varying vec2 vUv;
  varying vec3 vViewPos;
  varying vec3 vViewNormal;
  varying float vHeight;
  varying float vAO;

  const float PI = 3.14159265;

  vec3 perturb(vec3 eyePos, vec3 n, vec3 mapN, float faceDir, vec2 st0, vec2 st1) {
    vec3 q0 = dFdx(eyePos);
    vec3 q1 = dFdy(eyePos);
    vec3 q1perp = cross(q1, n);
    vec3 q0perp = cross(n, q0);
    vec3 T = q1perp * st0.x + q0perp * st1.x;
    vec3 B = q1perp * st0.y + q0perp * st1.y;
    float det = max(dot(T, T), dot(B, B));
    float s = det == 0.0 ? 0.0 : faceDir * inversesqrt(det);
    return normalize(T * (mapN.x * s) + B * (mapN.y * s) + n * mapN.z);
  }

  // GGX specular with a Smith visibility term
  float ggx(float NdotH, float NdotL, float NdotV, float rough) {
    float a = rough * rough;
    float a2 = a * a;
    float d = NdotH * NdotH * (a2 - 1.0) + 1.0;
    float D = a2 / (PI * d * d);
    float k = a * 0.5;
    float vis = 0.25 / ((NdotL * (1.0 - k) + k) * (NdotV * (1.0 - k) + k));
    return D * vis;
  }

  // Charlie sheen distribution (cloth)
  float sheenD(float NdotH, float rough) {
    float inv = 1.0 / max(rough, 0.07);
    float sin2 = max(1.0 - NdotH * NdotH, 0.0078125);
    return (2.0 + inv) * pow(sin2, inv * 0.5) / (2.0 * PI);
  }

  // Khronos PBR Neutral's highlight roll-off, without its shadow toe: the toe
  // crushes near-black garments, and here the darks carry the knit and the denim.
  vec3 neutralTonemap(vec3 c) {
    const float startCompression = 0.8 - 0.04;
    const float desaturation = 0.15;
    float peak = max(c.r, max(c.g, c.b));
    if (peak < startCompression) return c;
    const float d = 1.0 - startCompression;
    float newPeak = 1.0 - d * d / (peak + d - startCompression);
    c *= newPeak / peak;
    float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
    return mix(c, vec3(newPeak), g);
  }

  vec3 toSRGB(vec3 c) {
    c = clamp(c, 0.0, 1.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }

  void main() {
    float faceDir = gl_FrontFacing ? 1.0 : -1.0;
    // UV derivatives, capped so the mip footprint stays ~2 texels. The atlas packs black
    // knit islands a few texels from light mannequin islands; at coarser mips the knit's
    // edge texels average in the light colour and every seam shows as a light hairline
    // (worst in quads that straddle a seam, where the derivatives jump across the atlas).
    // The canvas is supersampled, so the natural level is ~1 anyway.
    vec2 uvDx = dFdx(vUv), uvDy = dFdy(vUv);
    uvDx *= min(1.0, maxUvDeriv / max(length(uvDx), 1e-9));
    uvDy *= min(1.0, maxUvDeriv / max(length(uvDy), 1e-9));
    vec3 albedo = textureGrad(colorMap, vUv, uvDx, uvDy).rgb; // linear (sRGB texture decoded by the GPU)

    // Material from colour: mannequin = light neutral grey; gum sole = warm beige low
    // on the shoe; the rest is fabric (knit, denim, suede, laces).
    vec3 p = sqrt(albedo); // perceptual-ish, good enough to classify
    float L = dot(p, vec3(0.2126, 0.7152, 0.0722));
    float chroma = max(p.r, max(p.g, p.b)) - min(p.r, min(p.g, p.b));
    float skin = smoothstep(0.55, 0.68, L) * (1.0 - smoothstep(0.04, 0.09, chroma)) * smoothstep(0.075, 0.11, vHeight);
    float sole = smoothstep(0.05, 0.1, p.r - p.b) * smoothstep(0.45, 0.6, L) * (1.0 - smoothstep(0.025, 0.035, vHeight));
    float fabric = clamp(1.0 - skin - sole, 0.0, 1.0);

    vec3 n = normalize(vViewNormal) * faceDir;
    if (useNormalMap > 0.5) {
      vec3 mapN = textureGrad(normalMap, vUv, uvDx, uvDy).xyz * 2.0 - 1.0;
      mapN.xy *= normalScale * mix(1.35, 0.7, skin);
      n = perturb(vViewPos, n, mapN, faceDir, uvDx, uvDy);
    }
    vec3 v = vec3(0.0, 0.0, 1.0); // orthographic camera
    float NdotV = clamp(dot(n, v), 0.001, 1.0);

    float ao = mix(1.0, vAO, aoStrength);
    float aoDirect = mix(1.0, ao, 0.45);

    // hemisphere: sky above, floor bounce below
    vec3 sky = vec3(0.71, 0.715, 0.73);
    vec3 ground = vec3(0.53, 0.525, 0.515);
    vec3 ambient = mix(ground, sky, n.y * 0.5 + 0.5) * ao;

    vec3 keyDir = normalize(vec3(-0.48, 0.45, 1.0));
    vec3 fillDir = normalize(vec3(0.75, 0.12, 0.62));
    float wrap = mix(0.32, 0.12, skin); // cloth scatters light around the form a little
    float keyD = max(0.0, (dot(n, keyDir) + wrap) / (1.0 + wrap));
    float fillD = max(0.0, dot(n, fillDir));
    vec3 key = vec3(0.42, 0.416, 0.405);
    vec3 fill = vec3(0.15, 0.153, 0.16);

    vec3 color = albedo * (ambient + (key * keyD + fill * fillD) * aoDirect);

    // specular / sheen from the key light
    vec3 h = normalize(keyDir + v);
    float NdotL = max(dot(n, keyDir), 0.0);
    float NdotH = max(dot(n, h), 0.0);
    float VdotH = max(dot(v, h), 0.0);
    float fres = 0.04 + 0.96 * pow(1.0 - VdotH, 5.0);
    float satin = ggx(NdotH, NdotL, NdotV, 0.42) * fres * NdotL;
    float gum = ggx(NdotH, NdotL, NdotV, 0.75) * fres * NdotL;
    float cloth = sheenD(NdotH, 0.55) * NdotL / (4.0 * (NdotL + NdotV - NdotL * NdotV));
    color += key * aoDirect * (skin * satin * 0.9 + sole * gum * 0.5);
    color += key * aoDirect * fabric * cloth * vec3(0.02, 0.02, 0.022);
    // soft grazing sheen all round: velvety knit, the edge of the mannequin's form
    float graze = pow(1.0 - NdotV, 3.0);
    color += ao * graze * (fabric * vec3(0.008, 0.008, 0.009) + skin * 0.06 * albedo);

    color = toSRGB(neutralTonemap(color * exposure));
    // a small lift for near-black fabric (as on the original site), so black knit
    // keeps its texture on screen instead of reading as a flat silhouette
    float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color += vec3(0.03 * (1.0 - smoothstep(0.04, 0.3, lum)) * (0.5 + 0.5 * keyD) * fabric);
    gl_FragColor = vec4(color, 1.0);
  }
`;

// Contact shadow, drawn on a plane behind the feet. Each foot casts a soft ellipse
// whose position and width follow the foot as the model turns, plus a wide, faint
// shadow under both. It doesn't turn itself, so it reads as the floor.
const shadowFragment = /* glsl */`
  varying vec2 vPos;
  uniform vec3 footA; // projected centre x, half width, unused
  uniform vec3 footB;
  uniform float strength;
  float blob(vec2 p, vec3 f, float h) {
    vec2 q = vec2((p.x - f.x) / (f.y + 0.018), p.y / h);
    return pow(max(0.0, 1.0 - length(q)), 1.6);
  }
  void main() {
    float tight = max(blob(vPos, footA, 0.0075), blob(vPos, footB, 0.0075));
    float minX = min(footA.x - footA.y, footB.x - footB.y), maxX = max(footA.x + footA.y, footB.x + footB.y);
    vec3 both = vec3((minX + maxX) * 0.5, (maxX - minX) * 0.5 + 0.03, 0.0);
    float wide = blob(vPos, both, 0.03);
    float a = strength * (0.55 * tight + 0.6 * wide);
    gl_FragColor = vec4(0.09, 0.1, 0.12, min(a, 0.5));
  }
`;

export class MannequinStage {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{maxPixelRatio?: number, preserveDrawingBuffer?: boolean, onContextLost?: Function, onContextRestored?: Function}} options
   */
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.maxPixelRatio = options.maxPixelRatio ?? 2;
    this.renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: Boolean(options.preserveDrawingBuffer),
    });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = 'srgb-linear'; // no conversion: the shaders write display (sRGB) values
    this.scene = new Scene();
    this.camera = new OrthographicCamera(-1, 1, 1, -1, -10, 10);
    this.camera.position.set(0, 0, 5);
    this.turntable = new Group();
    this.scene.add(this.turntable);
    this.view = { angle: 0, centerX: 0, centerY: 0.5, viewHeight: 1.1 };
    this.size = { w: 0, h: 0, dpr: 1 };
    this.ready = false;

    this.feet = null;
    this.shadow = new Mesh(
      new PlaneGeometry(0.9, 0.09),
      new ShaderMaterial({
        uniforms: {
          strength: { value: 0.5 },
          footA: { value: new Vector3(-0.065, 0.035, 0) },
          footB: { value: new Vector3(0.065, 0.035, 0) },
        },
        vertexShader: 'varying vec2 vPos; void main(){ vPos = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: shadowFragment,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.shadow.position.set(0, 0, -0.3);
    this.shadow.renderOrder = -1;
    this.scene.add(this.shadow);

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.ready = false;
      options.onContextLost?.();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      if (this.asset) this.setAsset(this.asset);
      options.onContextRestored?.();
    });
  }

  setAsset(asset) {
    this.asset = asset;
    if (this.mesh) this.turntable.remove(this.mesh);
    const maxAniso = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
    for (const t of [asset.colorMap, asset.normalMap]) {
      if (!t) continue;
      // colour is decoded from sRGB by the GPU (correct filtering and mipmaps in linear light)
      t.colorSpace = t === asset.colorMap ? SRGBColorSpace : NoColorSpace;
      t.anisotropy = maxAniso;
      t.needsUpdate = true;
    }
    this.feet = footOutlines(asset);
    const material = new ShaderMaterial({
      uniforms: {
        colorMap: { value: asset.colorMap },
        normalMap: { value: asset.normalMap },
        normalScale: { value: asset.normalScale },
        useNormalMap: { value: asset.normalMap ? 1 : 0 },
        exposure: { value: 1 },
        aoStrength: { value: 1 },
        maxUvDeriv: { value: Math.pow(2, MAX_TEXTURE_LOD) / (asset.colorMap?.image?.width || 4096) },
      },
      vertexShader,
      fragmentShader,
      side: DoubleSide,
    });
    this.mesh = new Mesh(asset.geometry, material);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.matrix.copy(asset.matrix);
    this.mesh.frustumCulled = false;
    this.turntable.add(this.mesh);
    // Upload textures and compile now, so the first visible frame doesn't hitch.
    this.renderer.compile(this.scene, this.camera);
    this.renderer.initTexture?.(asset.colorMap);
    if (asset.normalMap) this.renderer.initTexture?.(asset.normalMap);
    this.ready = true;
  }

  /** Reads the canvas's CSS size. Returns true if the drawing buffer changed. */
  resize() {
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    // Render at least 2× (supersampled on 1× screens: the browser's downscale smooths edges
    // and fine knit), capped at ~4.2 MP so large screens stay smooth.
    const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 2), this.maxPixelRatio, Math.sqrt(4_200_000 / (w * h)));
    if (w === this.size.w && h === this.size.h && dpr === this.size.dpr) return false;
    this.size = { w, h, dpr };
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    return true;
  }

  /** angle in radians; centerY and viewHeight in model units (model is 1 tall). */
  setView(view) {
    Object.assign(this.view, view);
  }

  render() {
    if (!this.ready) return false;
    const { w, h } = this.size;
    if (!w || !h) return false;
    const { angle, centerX, centerY, viewHeight } = this.view;
    const halfH = viewHeight / 2;
    const halfW = halfH * (w / h);
    const cam = this.camera;
    cam.left = centerX - halfW;
    cam.right = centerX + halfW;
    cam.top = centerY + halfH;
    cam.bottom = centerY - halfH;
    cam.updateProjectionMatrix();
    const a = normaliseAngle(angle);
    this.turntable.rotation.y = -a;
    if (this.feet) {
      // where each foot lands on screen at this angle: x' = x cos a − z sin a
      const c = Math.cos(a), s = Math.sin(a);
      const u = this.shadow.material.uniforms;
      this.feet.forEach((pts, k) => {
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < pts.length; i += 2) {
          const x = pts[i] * c - pts[i + 1] * s;
          if (x < lo) lo = x;
          if (x > hi) hi = x;
        }
        (k ? u.footB : u.footA).value.set((lo + hi) / 2, (hi - lo) / 2, 0);
      });
    }
    this.renderer.render(this.scene, cam);
    return true;
  }

  dispose() {
    this.renderer.dispose();
  }
}

/** Outline points (x, z pairs) of each sole, from the vertices nearest the floor. */
function footOutlines(asset) {
  const pos = asset.geometry.getAttribute('position');
  const v = new Vector3();
  const feet = [[], []];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(asset.matrix);
    if (v.y > 0.004) continue;
    feet[v.x < 0 ? 0 : 1].push(v.x, v.z);
  }
  // thin to at most ~400 points per foot; the extremes are what matter
  return feet.map((f) => {
    if (f.length <= 800) return Float32Array.from(f);
    const step = Math.ceil(f.length / 800) * 2;
    const out = [];
    for (let i = 0; i < f.length; i += step) out.push(f[i], f[i + 1]);
    return Float32Array.from(out);
  });
}

/** Wraps to [0, 2π). A full turn lands on exactly 0, so the end frame equals the start frame. */
export function normaliseAngle(a) {
  const TAU = Math.PI * 2;
  const r = ((a % TAU) + TAU) % TAU;
  return Math.abs(r - TAU) < 1e-9 ? 0 : r;
}
