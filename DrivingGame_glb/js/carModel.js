// Stage 2 visual upgrade: the real Mercedes-Benz CLS 63 AMG (C218) as a glTF model.
//
// THIS FILE IS VISUAL ONLY. It implements the same interface as the procedural car in car.js:
//     update(phys, dt)   bodyPoint([x,y,z])   dispose()   root / body / wheels / steerWheel / meshes
// so the physics, controls, cameras, audio and HUD are untouched. If the GLB cannot be loaded for any reason
// (offline, loader script missing, unexpected file), createCar() quietly falls back to the old procedural car.
//
// Model: "Mersedes CLS 63 | www.vecarz.com" by Nic (https://sketchfab.com/heynic), CC BY-SA 4.0 - see CREDITS.md.
//
// What the loader does with the file:
//   1. Imports the GLB with Babylon's glTF loader (materials + textures stay exactly as authored).
//   2. Bakes every mesh into world space, then finds the orientation, scale and centre from the model itself
//      (grille = front, the four tyres = wheelbase / track / ground), so it works whichever handedness convention
//      the loader used.
//   3. Re-builds the geometry in the car's own frame (origin = middle of the wheelbase on the ground, +Z forward,
//      +X right): static parts merged per material, each wheel kept as separate animatable meshes, the steering wheel
//      kept separate, the rear lamps split off so they can glow when braking.
import { CONFIG } from './config.js';
import { Car as ProceduralCar } from './car.js';

const MODEL = { root: 'assets/cars/', file: 'cls63.glb' };
const WHEEL_MATS = new Set(['WHEELS_FACE', 'WHEELS_CHROME', 'WHEELS_METAL', 'WHEELS_BLACK', 'TIRES', 'BRAKES']);
const TWO_PI = Math.PI * 2;
// Finish settings. Defaults are conservative (deep black paint, clear glass). They can be tried out without editing code:
//   index.html?paintEnv=0.45&paintCoat=0.9&glassAlpha=0.26      (paintEnv = how strongly the paint mirrors the sky, 0..1)
function readLook() {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams('');
  const num = (key, def, lo, hi) => { const v = parseFloat(q.get(key)); return Number.isFinite(v) ? Math.min(Math.max(v, lo), hi) : def; };
  return { paintEnv: num('paintEnv', 0.45, 0, 1.5), paintCoat: num('paintCoat', 0.9, 0, 1), glassAlpha: num('glassAlpha', 0.26, 0.05, 0.9) };
}
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

// ---------------------------------------------------------------------------------------------------------------
// Pure helpers (no Babylon): exported so they can be tested in Node against the real GLB data.
// A "part" = { name, matName, material, pos: Float32Array(3n), nor: Float32Array|null, uv, uv2, idx: Uint32Array }
// ---------------------------------------------------------------------------------------------------------------
export function bbox(pos) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { const v = pos[i + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; }
  return { mn, mx, c: mn.map((v, k) => (v + mx[k]) / 2), s: mx.map((v, k) => v - mn[k]) };
}

/** Bake a mesh's world matrix (Babylon row-vector layout) into its vertex data. Fixes winding for mirrored matrices. */
export function bakeWorld(pos, nor, idx, m) {
  const n = pos.length / 3, P = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    P[i] = x * m[0] + y * m[4] + z * m[8] + m[12];
    P[i + 1] = x * m[1] + y * m[5] + z * m[9] + m[13];
    P[i + 2] = x * m[2] + y * m[6] + z * m[10] + m[14];
  }
  const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], k = m[10];
  const det = a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g);
  let N = null;
  if (nor) {
    // normals use the inverse transpose of the 3x3 part: for row vectors n' = n * inverse(M3)^T
    const co = [e * k - f * h, f * g - d * k, d * h - e * g, c * h - b * k, a * k - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d]; // cofactors
    const s = det < 0 ? -1 : 1;
    N = new Float32Array(nor.length);
    for (let i = 0; i < nor.length; i += 3) {
      const x = nor[i], y = nor[i + 1], z = nor[i + 2];
      let nx = (x * co[0] + y * co[1] + z * co[2]) * s, ny = (x * co[3] + y * co[4] + z * co[5]) * s, nz = (x * co[6] + y * co[7] + z * co[8]) * s;
      const l = Math.hypot(nx, ny, nz) || 1;
      N[i] = nx / l; N[i + 1] = ny / l; N[i + 2] = nz / l;
    }
  }
  let I = idx;
  if (det < 0) { I = new Uint32Array(idx.length); for (let i = 0; i < idx.length; i += 3) { I[i] = idx[i]; I[i + 1] = idx[i + 2]; I[i + 2] = idx[i + 1]; } }
  return { pos: P, nor: N, idx: I, det, n };
}

/** Find yaw / scale / centre from the model itself. Returns the transform p' = s * Ry(theta) * p + t and diagnostics. */
export function computeAlignment(parts, wheelbase) {
  const tires = parts.filter((p) => p.matName === 'TIRES');
  if (tires.length !== 4) throw new Error('expected 4 tyre meshes, found ' + tires.length);
  const grille = parts.filter((p) => p.matName === 'GRILLE');
  if (!grille.length) throw new Error('no GRILLE mesh to find the front of the car');
  const tc = tires.map((p) => bbox(p.pos).c);
  const mean = (arr, k) => arr.reduce((s, v) => s + v[k], 0) / arr.length;
  const gc = grille.map((p) => bbox(p.pos).c);
  const fx = mean(gc, 0) - mean(tc, 0), fz = mean(gc, 2) - mean(tc, 2);
  let theta = -Math.atan2(fx, fz);                                  // rotate the front direction onto +Z
  theta = Math.round(theta / (Math.PI / 2)) * (Math.PI / 2);        // the file is axis aligned: snap away tiny asymmetry
  const cs = Math.cos(theta), sn = Math.sin(theta);
  const rot = ([x, y, z]) => [x * cs + z * sn, y, -x * sn + z * cs];
  const rc = tc.map(rot);
  const sortedZ = rc.map((c) => c[2]).sort((a, b) => a - b);
  const zr = (sortedZ[0] + sortedZ[1]) / 2, zf = (sortedZ[2] + sortedZ[3]) / 2;
  const scale = wheelbase / (zf - zr);
  const bottoms = tires.map((p) => bbox(p.pos).mn[1]);
  const groundY = bottoms.reduce((s, v) => s + v, 0) / 4;
  const t = [-mean(rc, 0) * scale, -groundY * scale, -((zf + zr) / 2) * scale];
  const radius = tires.map((p) => (bbox(p.pos).s[1]) / 2 * scale);
  return { theta, scale, t, radius: radius.reduce((s, v) => s + v, 0) / 4, frontVector: [fx, fz] };
}

export function applyAlignment(part, A, mirrorX = false) {
  const cs = Math.cos(A.theta), sn = Math.sin(A.theta), s = A.scale, [tx, ty, tz] = A.t;
  const P = part.pos, N = part.nor;
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i], y = P[i + 1], z = P[i + 2];
    P[i] = (x * cs + z * sn) * s + tx; P[i + 1] = y * s + ty; P[i + 2] = (-x * sn + z * cs) * s + tz;
    if (N) { const nx = N[i], nz = N[i + 2]; N[i] = nx * cs + nz * sn; N[i + 2] = -nx * sn + nz * cs; }
  }
  if (mirrorX) {
    for (let i = 0; i < P.length; i += 3) { P[i] = -P[i]; if (N) N[i] = -N[i]; }
    const I = part.idx; for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; }
  }
}

/** Assign wheel-related parts to the four wheels (rolling parts vs the brake caliper that must not spin). */
export function groupWheels(parts, tireCentres) {
  const wheels = tireCentres.map((c) => ({ c, rolling: [], caliper: [] }));
  const used = new Set();
  parts.forEach((p) => {
    if (!WHEEL_MATS.has(p.matName)) return;
    const b = bbox(p.pos);
    if (b.s[1] > 0.8 || b.s[2] > 0.8) return;
    let best = -1, bd = Infinity;
    wheels.forEach((w, i) => {
      if (Math.abs(b.c[0] - w.c[0]) > 0.35) return;
      const d = Math.hypot(b.c[1] - w.c[1], b.c[2] - w.c[2]);
      if (d < bd) { bd = d; best = i; }
    });
    if (best < 0 || bd > 0.45) return;
    (p.matName === 'BRAKES' && bd > 0.1 ? wheels[best].caliper : wheels[best].rolling).push(p);
    used.add(p);
  });
  return { wheels, used };
}

/** The steering wheel is the textured (MCLS_tex) part about 0.35-0.42 m across and thin, near the driver's side. */
export function findSteeringWheel(parts) {
  let best = null;
  parts.forEach((p) => {
    if (p.matName !== 'MCLS_tex') return;
    const b = bbox(p.pos), s = [...b.s].sort((x, y) => x - y);
    if (s[2] > 0.3 && s[2] < 0.5 && s[1] > 0.3 && s[0] > 0.1 && s[0] < 0.3 && b.c[1] > 0.7 && b.c[1] < 1.1 && Math.abs(b.c[0]) < 0.7 && b.c[2] > 0 && b.c[2] < 0.8) {
      if (!best || p.pos.length > best.pos.length) best = p;
    }
  });
  return best;
}

/**
 * The GLASS material is shared by very different parts. Classify a GLASS mesh (already in the car frame):
 *   'window'   - windscreen, rear window, side windows (high up, tall, inside the cabin length)
 *   'rearLamp' - tail-lamp lens covers (rear end, lamp height)
 *   'other'    - headlamp covers, bumper lamp covers, mirror glass: left exactly as authored
 */
export function classifyGlass(part) {
  const b = bbox(part.pos);
  if (b.c[2] < -2.2 && b.c[1] > 0.6 && b.c[1] < 1.05) return 'rearLamp';
  if (b.c[1] > 1.1 && b.s[1] > 0.25 && b.c[2] > -1.9 && b.c[2] < 1.0) return 'window';
  return 'other';
}

/** Axis of least spread (the wheel's rotation axis) of a point cloud, via Jacobi eigen decomposition. */
export function thinAxis(pos) {
  const n = pos.length / 3; let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < pos.length; i += 3) { cx += pos[i]; cy += pos[i + 1]; cz += pos[i + 2]; }
  cx /= n; cy /= n; cz /= n;
  let a = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < pos.length; i += 3) {
    const d = [pos[i] - cx, pos[i + 1] - cy, pos[i + 2] - cz];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) a[r][c] += d[r] * d[c];
  }
  let v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 30; sweep++) {
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(a[p][q]) < 1e-12) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]), t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const akp = a[k][p], akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
      for (let k = 0; k < 3; k++) { const apk = a[p][k], aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
      for (let k = 0; k < 3; k++) { const vkp = v[k][p], vkq = v[k][q]; v[k][p] = c * vkp - s * vkq; v[k][q] = s * vkp + c * vkq; }
    }
  }
  const ev = [a[0][0], a[1][1], a[2][2]], i = ev.indexOf(Math.min(...ev));
  let ax = [v[0][i], v[1][i], v[2][i]];
  if (ax[2] < 0) ax = ax.map((x) => -x);                              // point forward (+Z)
  return ax;
}

/** Split a part into two by a per-triangle predicate on the triangle's centroid [x,y,z]. Vertices are re-indexed. */
export function splitPart(part, pred) {
  const groups = [[], []];
  const P = part.pos, I = part.idx;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const cen = [(P[a * 3] + P[b * 3] + P[c * 3]) / 3, (P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1]) / 3, (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3];
    groups[pred(cen) ? 1 : 0].push(a, b, c);
  }
  return groups.map((tris) => {
    const map = new Map(), order = [];
    const idx = new Uint32Array(tris.length);
    tris.forEach((v, k) => { let m = map.get(v); if (m === undefined) { m = order.length; map.set(v, m); order.push(v); } idx[k] = m; });
    const take = (src, size) => { if (!src) return null; const out = new Float32Array(order.length * size); order.forEach((v, k) => { for (let q = 0; q < size; q++) out[k * size + q] = src[v * size + q]; }); return out; };
    return { ...part, pos: take(P, 3), nor: take(part.nor, 3), uv: take(part.uv, 2), uv2: take(part.uv2, 2), idx };
  });
}

/** Concatenate parts that share a material into one set of arrays; optionally re-centre by subtracting `origin`. */
export function concatParts(list, origin = [0, 0, 0], rotInv = null) {
  let nv = 0, ni = 0;
  list.forEach((p) => { nv += p.pos.length / 3; ni += p.idx.length; });
  const pos = new Float32Array(nv * 3), nor = list.every((p) => p.nor) ? new Float32Array(nv * 3) : null;
  const uv = list.every((p) => p.uv) ? new Float32Array(nv * 2) : null, uv2 = list.every((p) => p.uv2) ? new Float32Array(nv * 2) : null;
  const idx = new Uint32Array(ni);
  let vo = 0, io = 0;
  list.forEach((p) => {
    const n = p.pos.length / 3;
    for (let i = 0; i < n; i++) {
      let x = p.pos[i * 3] - origin[0], y = p.pos[i * 3 + 1] - origin[1], z = p.pos[i * 3 + 2] - origin[2];
      let nx = 0, ny = 0, nz = 0;
      if (nor) { nx = p.nor[i * 3]; ny = p.nor[i * 3 + 1]; nz = p.nor[i * 3 + 2]; }
      if (rotInv) { [x, y, z] = rotInv([x, y, z]); if (nor) [nx, ny, nz] = rotInv([nx, ny, nz]); }
      pos[(vo + i) * 3] = x; pos[(vo + i) * 3 + 1] = y; pos[(vo + i) * 3 + 2] = z;
      if (nor) { nor[(vo + i) * 3] = nx; nor[(vo + i) * 3 + 1] = ny; nor[(vo + i) * 3 + 2] = nz; }
      if (uv) { uv[(vo + i) * 2] = p.uv[i * 2]; uv[(vo + i) * 2 + 1] = p.uv[i * 2 + 1]; }
      if (uv2) { uv2[(vo + i) * 2] = p.uv2[i * 2]; uv2[(vo + i) * 2 + 1] = p.uv2[i * 2 + 1]; }
    }
    for (let i = 0; i < p.idx.length; i++) idx[io + i] = p.idx[i] + vo;
    vo += n; io += p.idx.length;
  });
  return { pos, nor, uv, uv2, idx };
}

// ---------------------------------------------------------------------------------------------------------------
// The car
// ---------------------------------------------------------------------------------------------------------------
export class GlbCar {
  static async create(scene, onProgress = () => {}) {
    const car = new GlbCar(scene);
    try { await car._load(onProgress); } catch (err) { car.dispose(); throw err; }
    return car;
  }

  constructor(scene) {
    this.scene = scene;
    this.cfg = CONFIG.car;
    this.isGlb = true;
    this.meshes = [];
    this.wheels = [];
    this.root = new BABYLON.TransformNode('carRoot', scene);      // position + heading (driven by the physics)
    this.body = new BABYLON.TransformNode('carBody', scene);      // pitch + roll on top of the root
    this.body.parent = this.root;
    // The steering wheel node always exists so update() never needs to check; the real mesh is attached in _load().
    this.steerTilt = new BABYLON.TransformNode('steerTilt', scene);
    this.steerTilt.parent = this.body;
    this.steerTilt.position.set(-0.37, 0.9, 0.39);
    this.steerWheel = new BABYLON.TransformNode('steerWheel', scene);
    this.steerWheel.parent = this.steerTilt;
    this.pitch = 0; this.roll = 0;
    this._braking = null;
    this._materials = new Set();
    this.report = {};
  }

  async _load(onProgress) {
    const SL = BABYLON.SceneLoader;
    if (!SL || !SL.ImportMeshAsync) throw new Error('Babylon SceneLoader is not available');
    onProgress(0.02, 'Preparing reflections…');
    this._makeReflection();

    onProgress(0.05, 'Loading the CLS 63 AMG model…');
    const result = this._imported = await SL.ImportMeshAsync('', MODEL.root, MODEL.file, this.scene, (ev) => {
      if (ev && ev.lengthComputable && ev.total) onProgress(0.05 + 0.75 * clamp(ev.loaded / ev.total, 0, 1), 'Loading the CLS 63 AMG model…');
    });

    // 1. Bake every loaded mesh into world space.
    onProgress(0.82, 'Preparing the model…');
    const parts = [];
    result.meshes.forEach((mesh) => {
      if (!mesh.getTotalVertices || mesh.getTotalVertices() === 0) return;
      const mat = mesh.material;
      if (!mat || mat.subMaterials) throw new Error('unsupported material layout on ' + mesh.name);
      const pos = mesh.getVerticesData(BABYLON.VertexBuffer.PositionKind);
      const nor = mesh.getVerticesData(BABYLON.VertexBuffer.NormalKind);
      const idx = mesh.getIndices();
      const m = mesh.computeWorldMatrix(true).m;
      const baked = bakeWorld(Float32Array.from(pos), nor ? Float32Array.from(nor) : null, Uint32Array.from(idx), m);
      const uv = mesh.getVerticesData(BABYLON.VertexBuffer.UVKind), uv2 = mesh.getVerticesData(BABYLON.VertexBuffer.UV2Kind);
      parts.push({ name: mesh.name, matName: mat.name, material: mat, pos: baked.pos, nor: baked.nor, uv: uv ? Float32Array.from(uv) : null, uv2: uv2 ? Float32Array.from(uv2) : null, idx: baked.idx });
    });
    result.meshes.slice().forEach((m) => m.dispose(false, false));
    (result.transformNodes || []).slice().forEach((n) => n.dispose(false, false));
    result.meshes.forEach((m) => { if (m.material) this._materials.add(m.material); });   // we still own (and later dispose) their materials
    this._imported = null;
    if (!parts.length) throw new Error('the GLB contained no geometry');

    // 2. Orientation / scale / centre from the model itself.
    const A = computeAlignment(parts, this.cfg.wheelbase);
    parts.forEach((p) => applyAlignment(p, A));
    let mirrored = false;
    const wheelPart = findSteeringWheel(parts);
    if (wheelPart && bbox(wheelPart.pos).c[0] > 0) {                 // left-hand drive expected: the wheel must be at -X
      parts.forEach((p) => applyAlignment(p, { theta: 0, scale: 1, t: [0, 0, 0] }, true));
      mirrored = true;
    }
    this.report = { theta: A.theta, scale: A.scale, tyreRadius: A.radius, mirrored, steeringWheelFound: !!wheelPart, parts: parts.length };
    if (Math.abs(A.radius - this.cfg.wheelRadius) > 0.03) console.warn('[car] model tyre radius', A.radius.toFixed(3), 'differs from the physics wheel radius', this.cfg.wheelRadius);

    // 3. Wheels (separate, animatable), steering wheel, rear lamps, everything else merged per material.
    const tireCentres = parts.filter((p) => p.matName === 'TIRES').map((p) => bbox(p.pos).c);
    const { wheels, used } = groupWheels(parts, tireCentres);
    const consumed = new Set(used);
    if (wheelPart) consumed.add(wheelPart);

    onProgress(0.88, 'Building the car…');
    wheels.forEach((w, i) => this._buildWheel(w, i));
    if (wheelPart) this._buildSteeringWheel(wheelPart);

    const rest = parts.filter((p) => !consumed.has(p));
    const byMaterial = new Map();
    // The authored GLASS material is shared by windows, lamp covers and mirrors: give the windows and the tail-lamp lenses
    // their own copies, so changing them cannot touch the headlamp covers or mirror glass (those keep the authored material).
    const glassBase = (parts.find((p) => p.matName === 'GLASS') || {}).material;
    if (glassBase && glassBase.clone) { this._glassWindow = glassBase.clone('GLASS_WINDOWS'); this._lensMat = glassBase.clone('GLASS_REAR_LAMP'); }
    rest.forEach((p) => {
      let list;
      if (p.matName === 'GLASS' && this._glassWindow) {
        const kind = classifyGlass(p);
        if (kind === 'window') { list = byMaterial.get(this._glassWindow) || []; list.push({ ...p, material: this._glassWindow }); byMaterial.set(this._glassWindow, list); return; }
        if (kind === 'rearLamp') {
          const [other, lens] = splitPart(p, (cen) => Math.abs(cen[0]) > 0.42);      // lamp lenses sit at the corners; anything central stays plain glass
          if (lens.idx.length) { list = byMaterial.get(this._lensMat) || []; list.push({ ...lens, material: this._lensMat }); byMaterial.set(this._lensMat, list); }
          if (other.idx.length) { list = byMaterial.get(p.material) || []; list.push(other); byMaterial.set(p.material, list); }
          return;
        }
      }
      if (p.matName === 'LIGHTS') {                                   // split front lamps from rear lamps so only the rear can glow
        const [front, rear] = splitPart(p, (c) => c[2] < -0.5);
        this._rearLamp = this._rearLamp || { parts: [], material: p.material };
        if (rear.idx.length) this._rearLamp.parts.push(rear);
        if (front.idx.length) { list = byMaterial.get(p.material) || []; list.push(front); byMaterial.set(p.material, list); }
        return;
      }
      list = byMaterial.get(p.material) || []; list.push(p); byMaterial.set(p.material, list);
    });
    byMaterial.forEach((list, material) => {
      const data = concatParts(list);
      this._addMesh('car_' + material.name, data, material, this.body);
    });
    if (this._rearLamp && this._rearLamp.parts.length) {
      const base = this._rearLamp.material;
      const mat = base.clone ? base.clone('LIGHTS_REAR') : base;      // own material, so only the rear lamps change colour
      this._rearMat = mat;
      this._setBrake(false);
      this._addMesh('car_LIGHTS_REAR', concatParts(this._rearLamp.parts), mat, this.body);
    }

    // 4. Materials: glossy black paint, reflections, freeze for speed.
    onProgress(0.95, 'Finishing materials…');
    this._tuneMaterials();
    this._buildShadow();
    this.meshes.forEach((m) => { m.isPickable = false; m.renderingGroupId = 1; });
    onProgress(1, 'Ready');
  }

  // ---- geometry helpers ------------------------------------------------------------------------------------------
  _addMesh(name, data, material, parent) {
    const mesh = new BABYLON.Mesh(name, this.scene);
    const vd = new BABYLON.VertexData();
    vd.positions = data.pos; vd.indices = data.idx;
    if (data.nor) vd.normals = data.nor; else { const n = []; BABYLON.VertexData.ComputeNormals(data.pos, data.idx, n); vd.normals = n; }
    if (data.uv) vd.uvs = data.uv;
    if (data.uv2) vd.uvs2 = data.uv2;
    vd.applyToMesh(mesh);
    mesh.material = material;
    mesh.parent = parent;
    this._materials.add(material);
    this.meshes.push(mesh);
    return mesh;
  }

  _buildWheel(w, i) {
    const [cx, cy, cz] = w.c;
    const steer = new BABYLON.TransformNode('wheelSteer' + i, this.scene);
    steer.parent = this.root;                                         // wheels stay on the ground (not on the body roll)
    steer.position.set(cx, cy, cz);
    const roll = new BABYLON.TransformNode('wheelRoll' + i, this.scene);
    roll.parent = steer;
    const group = (list, parent, tag) => {
      const byMat = new Map();
      list.forEach((p) => { const l = byMat.get(p.material) || []; l.push(p); byMat.set(p.material, l); });
      byMat.forEach((l, material) => this._addMesh(`wheel${i}_${tag}_${material.name}`, concatParts(l, w.c), material, parent));
    };
    group(w.rolling, roll, 'spin');                                   // tyre, rim parts and brake disc: rotate
    group(w.caliper, steer, 'fixed');                                 // caliper: steers but does not spin
    this.wheels.push({ steer, roll, front: cz > 0, caliper: null });
  }

  _buildSteeringWheel(part) {
    const b = bbox(part.pos), axis = thinAxis(part.pos);
    const tilt = -Math.atan2(axis[1], axis[2]);                       // same convention as the procedural car (rotation.x < 0 tilts the top toward the driver)
    this.steerTilt.position.set(b.c[0], b.c[1], b.c[2]);
    this.steerTilt.rotation.x = tilt;
    const c = Math.cos(-tilt), s = Math.sin(-tilt);
    const inv = ([x, y, z]) => [x, y * c - z * s, y * s + z * c];     // undo the tilt so the mesh sits upright in the node
    const mesh = this._addMesh('car_steeringWheel', concatParts([part], b.c, inv), part.material, this.steerWheel);
    this.report.steeringAxis = axis;
    return mesh;
  }

  // ---- materials -------------------------------------------------------------------------------------------------
  /** A one-time render of the real Stage 1 world (sky, mountains, road, trees) into a small cube map for reflections. */
  _makeReflection() {
    this.reflection = null;
    try {
      if (!BABYLON.ReflectionProbe) return;
      const probe = new BABYLON.ReflectionProbe('carReflection', 128, this.scene);
      probe.position.set(this.cfg.start.x, 1.2, this.cfg.start.z);
      this.scene.meshes.forEach((m) => { if (m.isEnabled && m.isEnabled()) probe.renderList.push(m); });
      probe.refreshRate = BABYLON.RenderTargetTexture ? BABYLON.RenderTargetTexture.REFRESHRATE_RENDER_ONCE : 0;
      this.probe = probe;
      this.reflection = probe.cubeTexture;
    } catch (err) { console.warn('[car] reflection probe unavailable, using plain lighting:', err); }
  }

  _tuneMaterials() {
    const L = this._look = readLook();
    // Step 1 - unchanged from the approved version: every material gets the reflection map and the same environment strength.
    this._materials.forEach((m) => {
      try {
        if (this.reflection && 'reflectionTexture' in m) m.reflectionTexture = this.reflection;
        if ('maxSimultaneousLights' in m) m.maxSimultaneousLights = 3;
        if ('environmentIntensity' in m) m.environmentIntensity = 0.8;
      } catch (err) { console.warn('[car] could not tune material', m.name, err); }
    });
    // Step 2 - the ONLY materials whose look is refined (body paint, windows, tail-lamp lenses, tyres, rim faces).
    // Interior, lights, brakes, trim, grille, chrome and all other materials are not touched here.
    const C = (r, g, b) => new BABYLON.Color3(r, g, b);
    const set = (m, props) => Object.keys(props).forEach((k) => { if (k in m) m[k] = props[k]; });
    this._materials.forEach((m) => {
      try {
        switch (m.name) {
          case 'PAINT':                         // deep automotive black: authored black metallic base, soft clear coat, restrained sky reflection
            set(m, { albedoColor: C(0.004, 0.004, 0.005), environmentIntensity: L.paintEnv, directIntensity: 0.85 });
            if (m.clearCoat) m.clearCoat.isEnabled = false;
            break;
          case 'GLASS_WINDOWS':                 // clear, lightly tinted: reflections fade with the glass so nothing veils the view
            set(m, { albedoColor: C(0.02, 0.028, 0.034), alpha: L.glassAlpha, metallic: 0, roughness: 0.08, environmentIntensity: 0.35, useRadianceOverAlpha: false, useSpecularOverAlpha: false, needDepthPrePass: false, backFaceCulling: false });
            if (m.clearCoat) { m.clearCoat.isEnabled = true; m.clearCoat.intensity = 0.25; m.clearCoat.roughness = 0.02; }
            break;
          case 'GLASS_REAR_LAMP':               // red tail-lamp lens
            set(m, { albedoColor: C(0.6, 0.012, 0.012), alpha: 0.72, metallic: 0, roughness: 0.12, environmentIntensity: 0.4, useRadianceOverAlpha: false, backFaceCulling: false, emissiveColor: C(0.2, 0, 0) });
            if (m.clearCoat) m.clearCoat.isEnabled = false;
            break;
          case 'TIRES':                         // matt black rubber
            set(m, { albedoColor: C(0.014, 0.014, 0.015), metallic: 0, roughness: 0.92, environmentIntensity: 0.15, directIntensity: 0.8 });
            if (m.clearCoat) m.clearCoat.isEnabled = false;
            break;
          case 'WHEELS_FACE':                   // metallic AMG rim finish (rim geometry/hierarchy untouched)
            set(m, { albedoColor: C(0.52, 0.53, 0.56), metallic: 0.85, roughness: 0.3, environmentIntensity: 0.9 });
            if (m.clearCoat) { m.clearCoat.isEnabled = true; m.clearCoat.intensity = 0.5; m.clearCoat.roughness = 0.04; }
            break;
          case 'CARBON':                        // outer door-mirror housings only: match the black body paint
            set(m, { albedoColor: C(0.004, 0.004, 0.005), roughness: 0.68, environmentIntensity: L.paintEnv, directIntensity: 0.85 });
            if (m.clearCoat) m.clearCoat.isEnabled = false;
            break;
          default: break;
        }
      } catch (err) { console.warn('[car] could not tune material', m.name, err); }
    });
    this._materials.forEach((m) => { if (m !== this._rearMat && m !== this._lensMat && m.freeze) m.freeze(); });
  }

  /** Soft contact shadow under the car (the Stage 1 scene has no real shadows). */
  _buildShadow() {
    const tex = new BABYLON.DynamicTexture('carShadowTex', { width: 128, height: 128 }, this.scene, true);
    const g = tex.getContext();
    const grad = g.createRadialGradient(64, 64, 6, 64, 64, 62);
    grad.addColorStop(0, 'rgba(0,0,0,0.62)'); grad.addColorStop(0.65, 'rgba(0,0,0,0.3)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.clearRect(0, 0, 128, 128); g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    tex.hasAlpha = true; tex.update();
    const mat = new BABYLON.StandardMaterial('carShadowMat', this.scene);
    mat.diffuseTexture = tex; mat.useAlphaFromDiffuseTexture = true;
    mat.diffuseColor = BABYLON.Color3.Black(); mat.specularColor = BABYLON.Color3.Black();
    mat.emissiveColor = BABYLON.Color3.Black(); mat.disableLighting = true; mat.zOffset = -4;
    const plane = BABYLON.MeshBuilder.CreateGround('carShadow', { width: 2.7, height: 6.3 }, this.scene);
    plane.position.set(0, 0.012, -0.1);
    plane.material = mat; plane.parent = this.root;
    this.meshes.push(plane);
  }

  // ---- per-frame update (same behaviour as the procedural car) ---------------------------------------------------
  _setBrake(on) {
    if (!BABYLON.Color3) return;
    if (this._rearMat) this._rearMat.emissiveColor = on ? new BABYLON.Color3(0.9, 0.05, 0.05) : new BABYLON.Color3(0.1, 0.0, 0.0);
    if (this._lensMat) this._lensMat.emissiveColor = on ? new BABYLON.Color3(1.0, 0.07, 0.07) : new BABYLON.Color3(0.2, 0.0, 0.0);   // brighter red lens when braking
  }

  update(phys, dt) {
    const a = this.cfg.attitude;
    this.root.position.set(phys.x, 0, phys.z);
    this.root.rotation.y = phys.heading;

    const k = 1 - Math.exp(-dt * a.response);
    const pitchT = clamp(-phys.aLong * a.pitchPerAccel, -a.maxPitch, a.maxPitch);
    const rollT = clamp(phys.aLat * a.rollPerAccel, -a.maxRoll, a.maxRoll);
    this.pitch += (pitchT - this.pitch) * k;
    this.roll += (rollT - this.roll) * k;
    this.body.rotation.x = this.pitch;
    this.body.rotation.z = this.roll;

    this.wheels.forEach((w) => {
      w.roll.rotation.x = phys.wheelAngle;
      if (w.front) w.steer.rotation.y = phys.steerAngle;
    });
    this.steerWheel.rotation.z = -phys.steer * 1.9;

    const braking = phys.brake > 0.05 || phys.handbrake;
    if (braking !== this._braking) { this._braking = braking; this._setBrake(braking); }
  }

  bodyPoint([x, y, z]) {
    this.body.computeWorldMatrix(true);
    return BABYLON.Vector3.TransformCoordinates(new BABYLON.Vector3(x, y, z), this.body.getWorldMatrix());
  }

  dispose() {
    if (this.probe) { try { this.probe.dispose(); } catch (e) { /* ignore */ } }
    // If loading failed half way, the raw imported meshes may still be in the scene: remove them and their materials too.
    if (this._imported) {
      const imp = this._imported; this._imported = null;
      (imp.meshes || []).forEach((m) => { if (m.material) this._materials.add(m.material); try { m.dispose(false, false); } catch (e) { /* ignore */ } });
      (imp.transformNodes || []).forEach((n) => { try { n.dispose(false, false); } catch (e) { /* ignore */ } });
    }
    this.meshes.forEach((m) => m.dispose(false, false));
    this._materials.forEach((m) => { if (m.dispose) { try { m.dispose(false, true); } catch (e) { /* ignore */ } } });
    [this.steerWheel, this.steerTilt, this.body, this.root].forEach((n) => n && n.dispose());
  }
}

/** Create the car: the real GLB model if it loads, otherwise the old procedural car (same interface). */
export async function createCar(scene, onProgress = () => {}) {
  const wanted = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('car') : null;
  if (wanted !== 'procedural') {
    try {
      const car = await GlbCar.create(scene, onProgress);
      console.info('[car] CLS 63 AMG GLB model loaded', car.report);
      return car;
    } catch (err) {
      console.warn('[car] The GLB model could not be used - falling back to the procedural car.', err);
    }
  }
  return new ProceduralCar(scene);
}
