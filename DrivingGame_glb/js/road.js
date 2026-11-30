// Road, shoulders, curbs, guard rails, roadside posts and trees.
// Markings are baked into ONE repeating texture so the road is a single mesh (no z-fighting, one draw call).
import { CONFIG } from './config.js';
import { seededRandom, fillNoise, createPaintedTexture, createMatteMaterial } from './scene.js';

/** Paint one repeating road tile: shoulders, asphalt, wheel tracks, edge lines and a dashed centre line. */
function paintRoadTile(ctx, size, rand) {
  const r = CONFIG.road;
  const totalWidth = r.laneWidth * 2 + r.shoulderWidth * 2;
  const px = size / totalWidth;                    // pixels per metre across the road
  const shoulderPx = Math.round(r.shoulderWidth * px);
  const asphaltPx = size - shoulderPx * 2;

  fillNoise(ctx, 0, 0, shoulderPx, size, [140, 130, 112], 34, rand);                     // left shoulder (gravel)
  fillNoise(ctx, size - shoulderPx, 0, shoulderPx, size, [140, 130, 112], 34, rand);     // right shoulder
  fillNoise(ctx, shoulderPx, 0, asphaltPx, size, [60, 63, 68], 26, rand);                // asphalt

  // Slightly darker wheel tracks in the middle of each lane.
  ctx.fillStyle = 'rgba(0,0,0,0.10)';
  [-1, 1].forEach((side) => {
    const laneCentre = size / 2 + side * r.laneWidth * 0.5 * px;
    [-0.8, 0.8].forEach((o) => ctx.fillRect(laneCentre + o * px - 0.3 * px, 0, 0.6 * px, size));
  });

  // Solid white edge lines, 0.4 m inside the asphalt edge.
  const lineW = Math.max(4, Math.round(0.15 * px));
  ctx.fillStyle = '#e9ebec';
  ctx.fillRect(shoulderPx + 0.4 * px, 0, lineW, size);
  ctx.fillRect(size - shoulderPx - 0.4 * px - lineW, 0, lineW, size);
  // Dashed centre line: 4 m dash, 8 m gap (tile covers 12 m).
  ctx.fillRect(size / 2 - lineW / 2, 0, lineW, size * (4 / r.tileLength));
}

/** Instanced helper: one mesh, many copies via thin instances (a single draw call). */
function addInstances(mesh, matrices) {
  const buf = new Float32Array(matrices.length * 16);
  matrices.forEach((m, i) => m.copyToArray(buf, i * 16));
  mesh.thinInstanceSetBuffer('matrix', buf, 16, true);
  mesh.alwaysSelectAsActiveMesh = true; // bounds of thin instances span the whole road
}

export function createRoad(scene) {
  const r = CONFIG.road;
  const rand = seededRandom(2024);
  const totalWidth = r.laneWidth * 2 + r.shoulderWidth * 2;
  const halfRoad = totalWidth / 2;

  // Road surface: a single textured plane.
  const tex = createPaintedTexture(scene, 'roadTex', 512, (ctx, s) => paintRoadTile(ctx, s, rand));
  tex.wrapU = BABYLON.Texture.CLAMP_ADDRESSMODE;
  tex.wrapV = BABYLON.Texture.WRAP_ADDRESSMODE;
  tex.vScale = r.length / r.tileLength;
  const road = BABYLON.MeshBuilder.CreateGround('road', { width: totalWidth, height: r.length, subdivisions: 1 }, scene);
  road.material = createMatteMaterial(scene, 'roadMat', { texture: tex });

  // Curbs: concrete blocks reaching from the grass level up to just above the road.
  const curbMat = createMatteMaterial(scene, 'curbMat', { color: '#b9b8b2' });
  const groundY = CONFIG.world.groundY;
  const curbHeight = 0.2 - groundY;
  [-1, 1].forEach((side) => {
    const curb = BABYLON.MeshBuilder.CreateBox('curb' + side, { width: 0.3, height: curbHeight, depth: r.length }, scene);
    curb.position.set(side * (halfRoad + 0.15), groundY + curbHeight / 2, 0);
    curb.material = curbMat;
  });

  // Guard rails: a long thin bar on each side, held up by instanced posts.
  const railMat = createMatteMaterial(scene, 'railMat', { color: '#9aa1a8' });
  const postMat = createMatteMaterial(scene, 'postMat', { color: '#f1f1ee' });
  const railX = halfRoad + 0.9;
  [-1, 1].forEach((side) => {
    const rail = BABYLON.MeshBuilder.CreateBox('rail' + side, { width: 0.08, height: 0.28, depth: r.length }, scene);
    rail.position.set(side * railX, 0.65, 0);
    rail.material = railMat;
  });
  const post = BABYLON.MeshBuilder.CreateBox('post', { width: 0.12, height: 1.1, depth: 0.12 }, scene);
  post.material = postMat;
  const postMatrices = [];
  for (let z = -r.length / 2; z <= r.length / 2; z += r.postSpacing) {
    [-1, 1].forEach((side) => {
      postMatrices.push(BABYLON.Matrix.Translation(side * (railX + 0.1), CONFIG.world.groundY + 0.55, z));
    });
  }
  addInstances(post, postMatrices);

  createTrees(scene, rand, halfRoad);
  return road;
}

/** Low-poly trees (trunk + cone), instanced so 400 trees cost two draw calls. */
function createTrees(scene, rand, halfRoad) {
  const r = CONFIG.road;
  const trunk = BABYLON.MeshBuilder.CreateCylinder('treeTrunk', { height: 2, diameter: 0.4, tessellation: 6 }, scene);
  const crown = BABYLON.MeshBuilder.CreateCylinder('treeCrown', { height: 5, diameterTop: 0, diameterBottom: 3, tessellation: 7 }, scene);
  crown.convertToFlatShadedMesh();
  trunk.material = createMatteMaterial(scene, 'trunkMat', { color: '#5a4030' });
  crown.material = createMatteMaterial(scene, 'crownMat', { color: '#2f6b3a' });

  const trunkMatrices = [];
  const crownMatrices = [];
  for (let i = 0; i < r.treeCount; i++) {
    const side = rand() < 0.5 ? -1 : 1;
    const x = side * (halfRoad + 10 + rand() * 150);
    const z = (rand() - 0.5) * (r.length - 100);
    const s = 0.8 + rand() * 1.1;
    const scale = new BABYLON.Vector3(s, s, s);
    const groundY = CONFIG.world.groundY;
    trunkMatrices.push(BABYLON.Matrix.Compose(scale, BABYLON.Quaternion.Identity(), new BABYLON.Vector3(x, groundY + s, z)));
    crownMatrices.push(BABYLON.Matrix.Compose(scale, BABYLON.Quaternion.Identity(), new BABYLON.Vector3(x, groundY + 4.5 * s, z)));
  }
  addInstances(trunk, trunkMatrices);
  addInstances(crown, crownMatrices);
}
