// Scene creation: lights, fog, sky dome, sun, grass ground and distant mountains.
// Babylon.js is used through the global BABYLON object (loaded from the CDN in index.html).
import { CONFIG } from './config.js';

/** Small deterministic random generator so the world looks identical on every run. */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fill a rectangle of a 2D canvas context with per-pixel noise around a base colour. */
export function fillNoise(ctx, x, y, w, h, [r, g, b], amount, rand) {
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * amount;
    d[i] = r + n; d[i + 1] = g + n * 1.15; d[i + 2] = b + n; d[i + 3] = 255; // Uint8ClampedArray clamps
  }
  ctx.putImageData(img, x, y);
}

/** Create a mip-mapped square DynamicTexture painted by painter(ctx, size). */
export function createPaintedTexture(scene, name, size, painter) {
  const tex = new BABYLON.DynamicTexture(name, size, scene, true);
  painter(tex.getContext(), size);
  tex.update();
  tex.anisotropicFilteringLevel = 8;
  return tex;
}

/** A matte material: no specular highlights keeps the look clean and cheap. */
export function createMatteMaterial(scene, name, { color = '#ffffff', texture = null } = {}) {
  const mat = new BABYLON.StandardMaterial(name, scene);
  mat.diffuseColor = BABYLON.Color3.FromHexString(color);
  mat.specularColor = BABYLON.Color3.Black();
  if (texture) mat.diffuseTexture = texture;
  return mat;
}

/** Build the base scene. Returns the scene and the meshes that must follow the camera. */
export function createScene(engine) {
  const w = CONFIG.world;
  const scene = new BABYLON.Scene(engine);
  const horizon = BABYLON.Color3.FromHexString(w.skyHorizon);

  scene.clearColor = horizon.toColor4();
  scene.fogMode = BABYLON.Scene.FOGMODE_LINEAR;
  scene.fogColor = horizon;
  scene.fogStart = w.fogStart;
  scene.fogEnd = w.fogEnd;
  scene.skipPointerMovePicking = true; // no mouse picking needed in this stage

  // Ambient + sun lighting (no shadows in Stage 1).
  const ambient = new BABYLON.HemisphericLight('ambient', new BABYLON.Vector3(0, 1, 0), scene);
  ambient.intensity = 0.62;
  ambient.diffuse = BABYLON.Color3.FromHexString('#f4f8ff');
  ambient.groundColor = BABYLON.Color3.FromHexString('#7d8a6c');
  ambient.specular = BABYLON.Color3.Black();

  const sunDir = new BABYLON.Vector3(...w.sunDirection).normalize();
  const sun = new BABYLON.DirectionalLight('sun', sunDir, scene);
  sun.intensity = 0.8;
  sun.diffuse = BABYLON.Color3.FromHexString('#fff2dc');
  sun.specular = BABYLON.Color3.Black();

  const rand = seededRandom(1337);
  const sky = createSky(scene, sunDir);
  createGround(scene, rand);
  createMountains(scene, rand);
  return { scene, skyMeshes: sky };
}

/** Gradient sky dome (vertex colours, no texture) plus a simple sun disc. */
function createSky(scene, sunDir) {
  const w = CONFIG.world;
  const dome = BABYLON.MeshBuilder.CreateSphere('skyDome', { diameter: w.skyRadius * 2, segments: 16, sideOrientation: BABYLON.Mesh.BACKSIDE }, scene);
  const top = BABYLON.Color3.FromHexString(w.skyTop);
  const hor = BABYLON.Color3.FromHexString(w.skyHorizon);
  const pos = dome.getVerticesData(BABYLON.VertexBuffer.PositionKind);
  const colors = new Float32Array((pos.length / 3) * 4);
  for (let i = 0; i < pos.length / 3; i++) {
    const t = Math.pow(Math.min(Math.max(pos[i * 3 + 1] / w.skyRadius, 0), 1), 0.55);
    const c = BABYLON.Color3.Lerp(hor, top, t);
    colors.set([c.r, c.g, c.b, 1], i * 4);
  }
  dome.setVerticesData(BABYLON.VertexBuffer.ColorKind, colors);

  const domeMat = new BABYLON.StandardMaterial('skyMat', scene);
  domeMat.disableLighting = true;
  domeMat.emissiveColor = BABYLON.Color3.White();
  domeMat.fogEnabled = false;
  domeMat.disableDepthWrite = true;
  dome.material = domeMat;

  const sunDisc = BABYLON.MeshBuilder.CreateSphere('sunDisc', { diameter: 60, segments: 8 }, scene);
  sunDisc.position = sunDir.scale(-w.skyRadius * 0.9);
  const sunMat = new BABYLON.StandardMaterial('sunMat', scene);
  sunMat.disableLighting = true;
  sunMat.emissiveColor = BABYLON.Color3.FromHexString('#fff6d8');
  sunMat.fogEnabled = false;
  sunDisc.material = sunMat;

  // Follow the camera so the sky never gets closer or farther away.
  dome.infiniteDistance = true;
  sunDisc.infiniteDistance = true;
  return [dome, sunDisc];
}

/** One huge grass plane with a tiled noise texture. */
function createGround(scene, rand) {
  const w = CONFIG.world;
  const tile = 24; // metres per texture tile
  const tex = createPaintedTexture(scene, 'grassTex', 512, (ctx, s) => fillNoise(ctx, 0, 0, s, s, [74, 122, 54], 46, rand));
  tex.uScale = tex.vScale = w.groundSize / tile;
  const mat = createMatteMaterial(scene, 'grassMat', { texture: tex });
  const ground = BABYLON.MeshBuilder.CreateGround('ground', { width: w.groundSize, height: w.groundSize, subdivisions: 1 }, scene);
  ground.position.y = w.groundY;
  ground.material = mat;
}

/** Distant low-poly mountain range merged into ONE mesh (one draw call), coloured by height. */
function createMountains(scene, rand) {
  const parts = [];
  const count = 40;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.12;
    if (Math.abs(Math.sin(angle)) < 0.22) continue; // keep the view along the road open
    const radius = 2800 + rand() * 500;
    const height = 150 + rand() * 280;
    const base = height * (1.3 + rand() * 0.7);
    const m = BABYLON.MeshBuilder.CreateCylinder('mountain' + i, {
      height, diameterTop: 0, diameterBottom: base, tessellation: 7, subdivisions: 6, cap: BABYLON.Mesh.NO_CAP
    }, scene);
    m.rotation.y = rand() * Math.PI * 2;
    m.position.set(Math.sin(angle) * radius, height / 2 - 5, Math.cos(angle) * radius);
    m.bakeCurrentTransformIntoVertices();
    m.convertToFlatShadedMesh();

    // Colour by height: grey-blue rock lower down, snow near the peak.
    const pos = m.getVerticesData(BABYLON.VertexBuffer.PositionKind);
    const colors = new Float32Array((pos.length / 3) * 4);
    for (let v = 0; v < pos.length / 3; v++) {
      const t = Math.min(Math.max((pos[v * 3 + 1] + 5) / height, 0), 1);
      const snow = Math.min(Math.max((t - 0.68) / 0.15, 0), 1);
      const shade = 0.78 + t * 0.35;
      const r = (0.36 * shade) * (1 - snow) + 0.95 * snow;
      const g = (0.43 * shade) * (1 - snow) + 0.96 * snow;
      const b = (0.5 * shade) * (1 - snow) + 0.98 * snow;
      colors.set([r, g, b, 1], v * 4);
    }
    m.setVerticesData(BABYLON.VertexBuffer.ColorKind, colors);
    parts.push(m);
  }
  if (!parts.length) return;
  const range = BABYLON.Mesh.MergeMeshes(parts, true, true);
  range.name = 'mountains';
  range.material = createMatteMaterial(scene, 'mountainMat');
}

/**
 * Final pass once everything is built: sky draws first in its own rendering group
 * (depth is cleared before the world), static meshes get frozen world matrices.
 */
export function finalizeScene(scene, skyMeshes) {
  scene.meshes.forEach((mesh) => {
    mesh.isPickable = false;
    if (skyMeshes.includes(mesh)) {
      mesh.renderingGroupId = 0;
    } else {
      mesh.renderingGroupId = 1;
      mesh.freezeWorldMatrix();
      mesh.doNotSyncBoundingInfo = true;
    }
  });
  scene.freezeMaterials(); // materials never change in this stage
}
