// Dev-only stand-in for Babylon.js so the REAL page + real ES modules + the real GLB bytes can run in Chromium when the CDN
// is unreachable. It has no rendering. Everything that is not needed to run the game logic is an inert Proxy.
(function () {
  const mk = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : mk()), apply: () => mk(), construct: () => mk(), set: () => true });
  const store = {};
  const B = new Proxy(function () {}, { get: (t, k) => (k in store ? store[k] : k === 'then' ? undefined : mk()), set: (t, k, v) => { store[k] = v; return true; }, apply: () => mk(), construct: () => mk() });
  window.__frameHooks = [];
  B.Engine = class { static isSupported() { return true; } getRenderingCanvas() { return { clientWidth: 1280 }; } setHardwareScalingLevel() {} resize() {} runRenderLoop(f) { window.__renderLoop = f; } getDeltaTime() { return 16; } getFps() { return 60; } stopRenderLoop() {} dispose() {} get onContextLostObservable() { return { add() {} }; } };
  B.Scene = class { constructor() { this.meshes = []; this.onBeforeRenderObservable = { add: (f) => { window.__frameHooks.push(f); return 1; }, remove() {} }; } getEngine() { return { getDeltaTime: () => 16, getRenderingCanvas: () => ({ clientWidth: 1280 }) }; } whenReadyAsync() { return Promise.resolve(); } dispose() {} freezeMaterials() {} render() { window.__frameHooks.forEach((f) => f()); } };
  B.Scene.FOGMODE_LINEAR = 1;
  B.FreeCamera = class { constructor() { this.position = { x: 0, y: 0, z: 0, set() {}, copyFrom() {} }; this.inputs = { clear() {} }; this.rotation = { set() {} }; this.fov = 0.9; } setTarget() {} dispose() {} };
  B.VertexBuffer = { PositionKind: 'position', NormalKind: 'normal', UVKind: 'uv', UV2Kind: 'uv2' };
  B.RenderTargetTexture = { REFRESHRATE_RENDER_ONCE: 0 };

  // glTF importer: reads the real GLB over HTTP and hands over meshes with world matrices (modern loader convention).
  const mul = (a, b) => { const o = new Float64Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) { let s = 0; for (let k = 0; k < 4; k++) s += a[r * 4 + k] * b[k * 4 + c]; o[r * 4 + c] = s; } return o; };
  if (!window.__noLoader) B.SceneLoader = {
    async ImportMeshAsync(names, root, file, scene, onProgress) {
      const resp = await fetch(root + file); if (!resp.ok) throw new Error('HTTP ' + resp.status + ' for ' + root + file);
      const buf = await resp.arrayBuffer(); if (onProgress) onProgress({ lengthComputable: true, loaded: buf.byteLength, total: buf.byteLength });
      const dv = new DataView(buf); let off = 12, json, bin;
      while (off < buf.byteLength) { const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true); const chunk = buf.slice(off + 8, off + 8 + len); if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(chunk)); else bin = chunk; off += 8 + len; }
      const j = json, tC = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array };
      const read = (a, comps) => { const A = j.accessors[a], v = j.bufferViews[A.bufferView], o = (v.byteOffset || 0) + (A.byteOffset || 0), T = tC[A.componentType], n = A.count * comps, item = T.BYTES_PER_ELEMENT * comps; if (v.byteStride && v.byteStride !== item) { const out = new T(n); for (let i = 0; i < A.count; i++) { const t = new T(bin.slice(o + i * v.byteStride, o + i * v.byteStride + item)); for (let c = 0; c < comps; c++) out[i * comps + c] = t[c]; } return out; } return new T(bin.slice(o, o + n * T.BYTES_PER_ELEMENT)); };
      const mats = j.materials.map((m) => { const o = { name: m.name, metallic: 1, roughness: 1, clearCoat: { isEnabled: false }, environmentIntensity: 1, reflectionTexture: null, maxSimultaneousLights: 4, emissiveColor: null, freeze() { this.frozen = true; }, dispose() {} }; o.clone = function (n) { return Object.assign({}, this, { name: n, clearCoat: { ...this.clearCoat } }); }; return o; });
      const rootM = Float64Array.from([-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1]);   // loader root: rotation.y = PI
      const meshes = [{ name: '__root__', getTotalVertices: () => 0, dispose() {} }];
      const build = (i, parent) => {
        const n = j.nodes[i]; let local;
        if (n.matrix) { local = Float64Array.from(n.matrix); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if ((r === 2) !== (c === 2)) local[r * 4 + c] = -local[r * 4 + c]; }
        else { const t = n.translation || [0, 0, 0], q = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1]; const [x, y, z, w] = [-q[0], -q[1], q[2], q[3]]; const R = [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]; local = new Float64Array(16); local[15] = 1; for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) local[c * 4 + r] = R[r][c] * s[c]; local[12 + r] = r === 2 ? -t[2] : t[r]; } }
        const world = mul(local, parent);
        if (n.mesh !== undefined) j.meshes[n.mesh].primitives.forEach((p) => {
          const pos = Float32Array.from(read(p.attributes.POSITION, 3)); for (let k = 2; k < pos.length; k += 3) pos[k] = -pos[k];
          const nor = p.attributes.NORMAL !== undefined ? Float32Array.from(read(p.attributes.NORMAL, 3)) : null; if (nor) for (let k = 2; k < nor.length; k += 3) nor[k] = -nor[k];
          const idx = Uint32Array.from(read(p.indices, 1)); for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
          const uv = p.attributes.TEXCOORD_0 !== undefined ? read(p.attributes.TEXCOORD_0, 2) : null, uv2 = p.attributes.TEXCOORD_1 !== undefined ? read(p.attributes.TEXCOORD_1, 2) : null;
          meshes.push({ name: n.name, material: mats[p.material], getTotalVertices: () => pos.length / 3, getVerticesData: (k) => ({ position: pos, normal: nor, uv, uv2 }[k] || null), getIndices: () => idx, computeWorldMatrix: () => ({ m: Float32Array.from(world) }), dispose() {} });
        });
        (n.children || []).forEach((c) => build(c, world));
      };
      j.scenes[0].nodes.forEach((r) => build(r, rootM));
      window.__tImportEnd = performance.now();
      return { meshes, transformNodes: [] };
    }
  };
  window.BABYLON = B;
})();
