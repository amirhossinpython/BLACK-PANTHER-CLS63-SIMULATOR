// Dev-only: a tiny stand-in for the parts of Babylon.js that car.js uses. It records the real mesh data
// (same primitives, same transforms) so tests/preview/render.py can draw the car from any angle offline.
// This is NOT used by the game; the game always runs on the real Babylon.js from the CDN.
const R = { // Babylon (left-handed) rotation conventions: +Y: Z->X, +X: Y->Z, +Z: X->Y. Order applied: Z, then X, then Y.
  z: (a, v) => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]],
  x: (a, v) => [v[0], v[1] * Math.cos(a) - v[2] * Math.sin(a), v[1] * Math.sin(a) + v[2] * Math.cos(a)],
  y: (a, v) => [v[0] * Math.cos(a) + v[2] * Math.sin(a), v[1], -v[0] * Math.sin(a) + v[2] * Math.cos(a)]
};
class Vector3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  setAll(v) { return this.set(v, v, v); }
  copyFrom(o) { return this.set(o.x, o.y, o.z); }
  clone() { return new Vector3(this.x, this.y, this.z); }
  normalize() { const l = Math.hypot(this.x, this.y, this.z) || 1; return this.set(this.x / l, this.y / l, this.z / l); }
  static TransformCoordinates(v, m) { const r = m.apply([v.x, v.y, v.z]); return new Vector3(r[0], r[1], r[2]); }
}
class Color3 {
  constructor(r = 0, g = 0, b = 0) { this.r = r; this.g = g; this.b = b; }
  static FromHexString(h) { return new Color3(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255); }
  static Black() { return new Color3(0, 0, 0); }
  static White() { return new Color3(1, 1, 1); }
}
export const all = [];
class TransformNode {
  constructor(name) { this.name = name; this.position = new Vector3(); this.rotation = new Vector3(); this.scaling = new Vector3(1, 1, 1); this.parent = null; }
  local(v, point = true) {
    let p = [v[0] * this.scaling.x, v[1] * this.scaling.y, v[2] * this.scaling.z];
    p = R.y(this.rotation.y, R.x(this.rotation.x, R.z(this.rotation.z, p)));
    return point ? [p[0] + this.position.x, p[1] + this.position.y, p[2] + this.position.z] : p;
  }
  world(v, point = true) { const q = this.local(v, point); return this.parent ? this.parent.world(q, point) : q; }
  computeWorldMatrix() { return this; }
  getWorldMatrix() { return { apply: (v) => this.world(v) }; }
  dispose() {}
}
class Mesh extends TransformNode {
  constructor(name) { super(name); this.positions = []; this.indices = []; this.normals = null; this.uvs = null; this.material = null; all.push(this); }
  dispose() { const i = all.indexOf(this); if (i >= 0) all.splice(i, 1); }
}
class VertexData { applyToMesh(m) { m.positions = this.positions; m.indices = this.indices; m.normals = this.normals || null; m.uvs = this.uvs || null; m.uvs2 = this.uvs2 || null; } }
const make = (name, pos, idx) => { const m = new Mesh(name); m.positions = pos; m.indices = idx; return m; };
const MeshBuilder = {
  CreateBox(name, o) {
    const w = o.width / 2, h = o.height / 2, d = o.depth / 2, p = [];
    for (const x of [-w, w]) for (const y of [-h, h]) for (const z of [-d, d]) p.push(x, y, z);
    const f = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]], i = [];
    f.forEach(([a, b, c, e]) => i.push(a, b, c, a, c, e));
    return make(name, p, i);
  },
  CreateCylinder(name, o) {
    const n = o.tessellation || 24, r = o.diameter / 2, h = o.height / 2, p = [], i = [];
    for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; p.push(r * Math.cos(a), h, r * Math.sin(a), r * Math.cos(a), -h, r * Math.sin(a)); }
    p.push(0, h, 0, 0, -h, 0);
    for (let k = 0; k < n; k++) { const a = 2 * k, b = 2 * ((k + 1) % n); i.push(a, b, a + 1, b, b + 1, a + 1, 2 * n, b, a, 2 * n + 1, a + 1, b + 1); }
    return make(name, p, i);
  },
  CreateTorus(name, o) {
    const n = o.tessellation || 24, m = 8, R0 = o.diameter / 2, r = o.thickness / 2, p = [], i = [];
    for (let a = 0; a < n; a++) for (let b = 0; b < m; b++) {
      const u = (a / n) * Math.PI * 2, v = (b / m) * Math.PI * 2;
      p.push((R0 + r * Math.cos(v)) * Math.cos(u), r * Math.sin(v), (R0 + r * Math.cos(v)) * Math.sin(u));
    }
    for (let a = 0; a < n; a++) for (let b = 0; b < m; b++) {
      const q = (x, y) => (x % n) * m + (y % m);
      i.push(q(a, b), q(a + 1, b), q(a, b + 1), q(a + 1, b), q(a + 1, b + 1), q(a, b + 1));
    }
    return make(name, p, i);
  },
  CreatePlane(name, o) { const w = o.width / 2, h = o.height / 2; return make(name, [-w, -h, 0, w, -h, 0, w, h, 0, -w, h, 0], [0, 1, 2, 0, 2, 3]); },
  CreateGround(name, o) { const w = o.width / 2, h = o.height / 2; return make(name, [-w, 0, -h, w, 0, -h, w, 0, h, -w, 0, h], [0, 2, 1, 0, 3, 2]); }
};
Mesh.MergeMeshes = (parts) => {
  // Bake world transforms like Babylon does. Meshes without normals get flat (per-triangle) normals.
  const out = new Mesh('merged'); out.positions = []; out.indices = []; out.normals = []; let base = 0;
  parts.forEach((m) => {
    const W = [], Nw = [];
    for (let k = 0; k < m.positions.length; k += 3) W.push(m.world([m.positions[k], m.positions[k + 1], m.positions[k + 2]]));
    if (m.normals) for (let k = 0; k < W.length; k++) Nw.push(m.world([m.normals[k * 3], m.normals[k * 3 + 1], m.normals[k * 3 + 2]], false));
    for (let t = 0; t < m.indices.length; t += 3) {
      const ix = [m.indices[t], m.indices[t + 1], m.indices[t + 2]];
      const [a, b, c] = ix.map((i) => W[i]);
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      let f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...f) || 1; f = f.map((q) => q / l);
      ix.forEach((i, j) => { out.positions.push(...W[i]); out.normals.push(...(m.normals ? Nw[i] : f)); out.indices.push(base + j); });
      base += 3;
    }
    all.splice(all.indexOf(m), 1);
  });
  return out;
};
class StandardMaterial {
  constructor(name) { this.name = name; this.diffuseColor = new Color3(1, 1, 1); this.specularColor = new Color3(1, 1, 1); this.emissiveColor = new Color3(0, 0, 0); this.specularPower = 64; this.alpha = 1; this.disableLighting = false; }
}
class DynamicTexture { constructor() { const f = () => new Proxy(function () {}, { get: () => f(), apply: () => f() }); this.ctx = f(); } getContext() { return this.ctx; } update() {} }
class DirectionalLight { constructor() {} }
const B = { Vector3, Color3, TransformNode, Mesh, VertexData, MeshBuilder, StandardMaterial, DynamicTexture, DirectionalLight };

export function installShim() { globalThis.BABYLON = B; return B; }
export function dumpTriangles(skip = /^carShadow$/) {
  const tris = [];
  all.forEach((m) => {
    if (skip.test(m.name) || !m.positions.length) return;
    const mat = m.material || new StandardMaterial('none');
    if (mat.diffuseTexture && mat.diffuseTexture.hasAlpha) return;          // transparent decals (text, shadow)
    const pc = (mat.diffuseTexture || mat.emissiveTexture || {}).previewColor;
    const W = [];
    for (let k = 0; k < m.positions.length; k += 3) W.push(m.world([m.positions[k], m.positions[k + 1], m.positions[k + 2]]));
    const N = m.normals ? W.map((_, k) => m.world([m.normals[k * 3], m.normals[k * 3 + 1], m.normals[k * 3 + 2]], false)) : null;
    for (let t = 0; t < m.indices.length; t += 3) {
      const ix = [m.indices[t], m.indices[t + 1], m.indices[t + 2]];
      const pcc = pc ? Color3.FromHexString(pc) : null; const dif = pcc && !mat.emissiveTexture ? [pcc.r * 0.35, pcc.g * 0.35, pcc.b * 0.35] : [mat.diffuseColor.r, mat.diffuseColor.g, mat.diffuseColor.b]; const emi = pcc && mat.emissiveTexture ? [0.1, 0.2, 0.35] : [mat.emissiveColor.r, mat.emissiveColor.g, mat.emissiveColor.b];
      tris.push({ v: ix.map((i) => W[i]), n: N ? ix.map((i) => N[i]) : null, d: dif, e: emi, s: mat.specularColor.r, p: mat.specularPower, a: mat.alpha, u: !!mat.disableLighting, mesh: m.name });
    }
  });
  return tris;
}
