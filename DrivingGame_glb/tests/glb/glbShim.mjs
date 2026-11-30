// Dev-only test double for the parts of Babylon.js that carModel.js uses, including a faithful emulation of what the
// glTF loader hands over (hierarchy, world matrices, materials by name). It reads the REAL cls63.glb, so the
// alignment / wheel / steering-wheel logic is tested against the real model data. It is not the game and it is not a renderer.
import fs from 'node:fs';
import { installShim, dumpTriangles, all } from './baseShim.mjs';
export { dumpTriangles, all };

const I4 = () => Float64Array.from([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
const mul = (a, b) => { const o = new Float64Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { let s = 0; for (let k = 0; k < 4; k++) s += a[r*4+k] * b[k*4+c]; o[r*4+c] = s; } return o; };
const transpose = (a) => { const o = new Float64Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[r*4+c] = a[c*4+r]; return o; };
function trsColumn(t, q, s) {            // glTF is column-vector: M = T * R * S
  const [x, y, z, w] = q;
  const R = [[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)], [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]];
  const M = I4();
  for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) M[r*4+c] = R[r][c] * s[c]; M[r*4+3] = t[r]; }
  return M;
}

export function installGlbShim(projectRoot, { mode = 'modern', failLoad = false, dropMaterial = null } = {}) {
  const B = installShim();
  const base = B.Mesh;
  B.VertexBuffer = { PositionKind: 'position', NormalKind: 'normal', UVKind: 'uv', UV2Kind: 'uv2' };
  B.VertexData.ComputeNormals = (p, i, n) => { n.length = 0; for (let k = 0; k < p.length; k++) n.push(0); n[1] = 1; };
  B.Color3.prototype.clone = function () { return new B.Color3(this.r, this.g, this.b); };
  B.RenderTargetTexture = { REFRESHRATE_RENDER_ONCE: 0 };
  B.ReflectionProbe = class { constructor(name) { this.name = name; this.position = new B.Vector3(); this.renderList = []; this.cubeTexture = { isCube: true }; } dispose() {} };
  B.PBRMaterial = class {
    constructor(name) { this.name = name; this.metallic = 1; this.roughness = 1; this.clearCoat = { isEnabled: false, intensity: 0, roughness: 0 }; this.environmentIntensity = 1; this.reflectionTexture = null; this.maxSimultaneousLights = 4; this.emissiveColor = new B.Color3(0, 0, 0); this.albedoColor = new B.Color3(0, 0, 0); this.directIntensity = 1; this.useRadianceOverAlpha = true; this.useSpecularOverAlpha = true; this.needDepthPrePass = false; this.backFaceCulling = false; this.diffuseColor = new B.Color3(1, 1, 1); this.specularColor = new B.Color3(1, 1, 1); this.specularPower = 64; this.alpha = 1; this.disableLighting = false; this.frozen = false; }
    clone(name) { const m = new B.PBRMaterial(name); Object.assign(m, this, { name, emissiveColor: this.emissiveColor.clone(), albedoColor: this.albedoColor.clone(), clearCoat: { ...this.clearCoat } }); return m; }
    freeze() { this.frozen = true; } dispose() {}
  };

  class ImpNode { constructor(name, local, parent) { this.name = name; this._local = local; this._parent = parent; } world() { return this._parent ? mul(this._local, this._parent.world()) : this._local; } dispose() {} }
  class ImpMesh extends base {
    constructor(name, local, parent) { super(name); this._local = local; this._parent = parent; }
    world_() { return this._parent ? mul(this._local, this._parent.world()) : this._local; }
    computeWorldMatrix() { return { m: Float32Array.from(this.world_()) }; }
    getTotalVertices() { return this.positions.length / 3; }
    getVerticesData(kind) { return { position: this.positions, normal: this.normals, uv: this.uvs, uv2: this.uvs2 }[kind] || null; }
    getIndices() { return this.indices; }
  }

  const glb = (() => {
    const d = fs.readFileSync(projectRoot + '/assets/cars/cls63.glb');
    let off = 12, json = null, bin = null;
    while (off < d.length) { const len = d.readUInt32LE(off), type = d.toString('ascii', off + 4, off + 8); const chunk = d.subarray(off + 8, off + 8 + len); if (type === 'JSON') json = JSON.parse(chunk.toString('utf8')); else bin = chunk; off += 8 + len; }
    return { json, bin };
  })();

  B.SceneLoader = {
    async ImportMeshAsync(names, root, file, scene, onProgress) {
      if (failLoad) throw new Error('simulated load failure');
      if (onProgress) { onProgress({ lengthComputable: true, loaded: 1, total: 2 }); onProgress({ lengthComputable: true, loaded: 2, total: 2 }); }
      const { json: j, bin } = glb;
      const readAcc = (a, comps) => {
        const A = j.accessors[a], v = j.bufferViews[A.bufferView], o = (v.byteOffset || 0) + (A.byteOffset || 0), n = A.count * comps;
        const T = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[A.componentType];
        const stride = v.byteStride, item = T.BYTES_PER_ELEMENT * comps;
        if (stride && stride !== item) { const out = new T(n); for (let i = 0; i < A.count; i++) for (let c = 0; c < comps; c++) out[i * comps + c] = new T(bin.buffer.slice(bin.byteOffset + o + i * stride, bin.byteOffset + o + i * stride + item))[c]; return out; }
        return new T(bin.buffer.slice(bin.byteOffset + o, bin.byteOffset + o + n * T.BYTES_PER_ELEMENT));
      };
      const mats = j.materials.map((m) => { const pm = new B.PBRMaterial(m.name); const p = m.pbrMetallicRoughness || {}; pm.metallic = p.metallicFactor ?? 1; pm.roughness = p.roughnessFactor ?? 1; if (m.extensions && m.extensions.KHR_materials_clearcoat) pm.clearCoat = { isEnabled: true, intensity: m.extensions.KHR_materials_clearcoat.clearcoatFactor || 0, roughness: 0 }; const bc = p.baseColorFactor || [1,1,1,1]; pm.diffuseColor = new B.Color3(bc[0], bc[1], bc[2]); pm.albedoColor = new B.Color3(bc[0], bc[1], bc[2]); pm.alpha = bc[3]; pm.hasTexture = !!p.baseColorTexture; return pm; });
      const lh = mode === 'modern';
      const rootLocal = mode === 'modern' ? Float64Array.from([-1,0,0,0, 0,1,0,0, 0,0,-1,0, 0,0,0,1])        // rotation.y = PI
        : mode === 'legacy' ? Float64Array.from([1,0,0,0, 0,1,0,0, 0,0,-1,0, 0,0,0,1])                      // scaling.z = -1
        : Float64Array.from([-1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);                                         // legacy + rotation.y = PI (net: x mirrored)
      const rootNode = new base('__root__'); rootNode._local = rootLocal; rootNode._parent = null; rootNode.world_ = () => rootLocal; rootNode.computeWorldMatrix = () => ({ m: Float32Array.from(rootLocal) });
      rootNode.getTotalVertices = () => 0;
      const meshes = [rootNode], tnodes = [];
      const build = (i, parent) => {
        const n = j.nodes[i];
        let t = n.translation || [0, 0, 0], q = n.rotation || [0, 0, 0, 1];
        const s = n.scale || [1, 1, 1];
        if (lh) { t = [t[0], t[1], -t[2]]; q = [-q[0], -q[1], q[2], q[3]]; }
        let local;
        if (n.matrix) {                                  // glTF matrices are column-major: reading the array row-major gives the row-vector matrix
          local = Float64Array.from(n.matrix);
          if (lh) for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if ((r === 2) !== (c === 2)) local[r * 4 + c] = -local[r * 4 + c];   // z-flip conjugation
        } else local = transpose(trsColumn(t, q, s));
        if (n.mesh !== undefined) {
          const prims = j.meshes[n.mesh].primitives;
          prims.forEach((p) => {
            const m = new ImpMesh(n.name || 'mesh', local, parent);
            let pos = Float32Array.from(readAcc(p.attributes.POSITION, 3)), nor = p.attributes.NORMAL !== undefined ? Float32Array.from(readAcc(p.attributes.NORMAL, 3)) : null;
            let idx = Uint32Array.from(readAcc(p.indices, 1));
            if (lh) { for (let k = 2; k < pos.length; k += 3) pos[k] = -pos[k]; if (nor) for (let k = 2; k < nor.length; k += 3) nor[k] = -nor[k]; for (let k = 0; k < idx.length; k += 3) { const tmp = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = tmp; } }
            m.positions = pos; m.normals = nor; m.indices = idx;
            m.uvs = p.attributes.TEXCOORD_0 !== undefined ? readAcc(p.attributes.TEXCOORD_0, 2) : null; m.uvs2 = p.attributes.TEXCOORD_1 !== undefined ? readAcc(p.attributes.TEXCOORD_1, 2) : null;
            m.material = mats[p.material];
            if (dropMaterial && m.material.name === dropMaterial) { m.dispose(); return; }
            meshes.push(m);
          });
          const pn = new ImpNode(n.name, local, parent); (n.children || []).forEach((c) => build(c, pn));
        } else { const node = new ImpNode(n.name, local, parent); tnodes.push(node); (n.children || []).forEach((c) => build(c, node)); }
      };
      const rootImp = new ImpNode('__rootnode__', rootLocal, null);
      j.scenes[0].nodes.forEach((r) => build(r, rootImp));
      return { meshes, transformNodes: tnodes };
    }
  };
  B.Mesh = base;
  return B;
}
