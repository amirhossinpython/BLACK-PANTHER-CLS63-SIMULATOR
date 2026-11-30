// Stage 2: the Black Panther - a procedural Mercedes-Benz CLS 63 AMG (C218), built only from code.
// Body is lofted from cross-sections (see carGeometry.js); wheels, lamps, grille and cabin are small primitives.
// The car's origin is the middle of the wheelbase on the ground; +Z is forward, +X is the right side.
import { CONFIG } from './config.js';
import { buildBodyShells, topSurfaceY } from './carGeometry.js';

const C3 = (hex) => BABYLON.Color3.FromHexString(hex);
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

export class Car {
  constructor(scene) {
    this.scene = scene;
    this.cfg = CONFIG.car;
    this.meshes = [];                                  // every mesh of the car (used by the car-only light)
    this.root = new BABYLON.TransformNode('carRoot', scene);      // position + heading
    this.body = new BABYLON.TransformNode('carBody', scene);      // pitch + roll on top of the root
    this.body.parent = this.root;
    this.pitch = 0; this.roll = 0;
    this._braking = null;

    this._materials();
    this._buildBody();
    this._buildLamps();
    this._buildDetails();
    this._buildInterior();
    this._buildWheels();
    this._buildShadow();
    this._buildLight();
  }

  // ------------------------------------------------------------------------------------------
  // Helpers
  // ------------------------------------------------------------------------------------------
  _track(mesh, parent = this.body) {
    mesh.parent = parent;
    mesh.isPickable = false;
    mesh.renderingGroupId = 1;                         // same group as the world (the sky is group 0)
    this.meshes.push(mesh);
    return mesh;
  }

  _box(name, [w, h, d], [x, y, z], material, { parent = this.body, rot = null } = {}) {
    const m = BABYLON.MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene);
    m.position.set(x, y, z);
    if (rot) m.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0);
    m.material = material;
    return this._track(m, parent);
  }

  _material(name, color, { spec = 0, power = 32, emissive = null, alpha = 1, unlit = false } = {}) {
    const mat = new BABYLON.StandardMaterial(name, this.scene);
    mat.diffuseColor = C3(color);
    mat.specularColor = new BABYLON.Color3(spec, spec, spec);
    mat.specularPower = power;
    if (emissive) mat.emissiveColor = C3(emissive);
    if (unlit) mat.disableLighting = true;
    if (alpha < 1) mat.alpha = alpha;
    mat.backFaceCulling = false;                       // lofted shells are seen from both sides (cockpit view)
    return mat;
  }

  _materials() {
    // Gloss black paint: tiny diffuse, strong highlight from the car-only light, plus a pale sky tint on the edges.
    this.paint = this._material('carPaint', '#07080a', { spec: 1, power: 220 });
    if (BABYLON.FresnelParameters) {
      this.paint.emissiveFresnelParameters = new BABYLON.FresnelParameters({
        bias: 0.04, power: 3.2, leftColor: BABYLON.Color3.Black(), rightColor: new BABYLON.Color3(0.33, 0.42, 0.56)
      });
      this.paint.emissiveColor = BABYLON.Color3.White();   // the fresnel colours above are multiplied with this
    }
    this.trim = this._material('carTrim', '#0d0e10', { spec: 0.18, power: 24 });
    this.chrome = this._material('carChrome', '#b9bdc4', { spec: 1, power: 90, emissive: '#3b3e43' });
    this.glass = this._material('carGlass', '#0b1118', { spec: 1, power: 160, alpha: 0.32 });
    this.tire = this._material('carTire', '#0c0c0d', { spec: 0.05 });
    this.rim = this._material('carRim', '#2b2e33', { spec: 0.8, power: 70, emissive: '#15171a' });
    this.disc = this._material('carDisc', '#9a9fa6', { spec: 0.6, power: 50, emissive: '#2a2c2f' });
    this.caliper = this._material('carCaliper', '#c51a1f', { spec: 0.4, emissive: '#5a0c0e' });
    this.led = this._material('carLed', '#e6f0ff', { unlit: true, emissive: '#e6f0ff' });
    this.tail = this._material('carTail', '#300000', { unlit: true, emissive: '#6a0a0a' });
    this.interior = this._material('carInterior', '#131417', { spec: 0.12, power: 20 });
    this.leather = this._material('carLeather', '#0b0c0e', { spec: 0.2, power: 18 });
    this.ambient = this._material('carAmbientLed', '#3a7bff', { unlit: true, emissive: '#3a7bff' });
    this.screen = this._material('carScreen', '#0a1830', { unlit: true, emissive: '#16408a' });
  }

  _plate(text, z, y, faceFront) {
    const tex = new BABYLON.DynamicTexture('plate' + z, { width: 256, height: 64 }, this.scene, true);
    const ctx = tex.getContext();
    ctx.fillStyle = '#f1f1ec'; ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = '#1b1d20'; ctx.lineWidth = 4; ctx.strokeRect(3, 3, 250, 58);
    ctx.fillStyle = '#16181b'; ctx.font = 'bold 36px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 128, 35);
    tex.update();
    const mat = this._material('plateMat' + z, '#ffffff', { spec: 0.1 });
    mat.diffuseTexture = tex;
    mat.emissiveColor = new BABYLON.Color3(0.28, 0.28, 0.27);
    const plane = BABYLON.MeshBuilder.CreatePlane('plate' + z, { width: 0.52, height: 0.13 }, this.scene);
    plane.position.set(0, y, z);
    if (faceFront) plane.rotation.y = Math.PI;         // planes face -Z by default (rear); front plate faces +Z
    plane.material = mat;
    this._track(plane);
  }

  // ------------------------------------------------------------------------------------------
  // Body, lamps, details
  // ------------------------------------------------------------------------------------------
  _buildBody() {
    const c = this.cfg, half = c.wheelbase / 2;
    const shells = buildBodyShells(c.bodyRear, c.bodyFront, { wheelZ: [half, -half], wheelRadius: c.wheelRadius });
    const make = (name, data, mat) => {
      const mesh = new BABYLON.Mesh(name, this.scene);
      const vd = new BABYLON.VertexData();
      vd.positions = data.positions; vd.indices = data.indices; vd.normals = data.normals;
      vd.applyToMesh(mesh);
      mesh.material = mat;
      return this._track(mesh);
    };
    make('bodyRear', shells.lowerRear, this.paint);
    make('bodyTub', shells.lowerMid, this.paint);
    make('bodyFront', shells.lowerFront, this.paint);
    make('bodyCabin', shells.cabin, this.glass);
    make('bodyRoof', shells.roof, this.paint);

    // Dark underbody so nothing can be seen through the wheel arches, plus side skirts and front splitter.
    this._box('underbody', [1.5, 0.06, 4.3], [0, 0.17, -0.12], this.trim);
    [-1, 1].forEach((s) => {
      this._box('skirt' + s, [0.07, 0.1, 2.35], [s * 0.925, 0.3, 0], this.trim);
      this._box('mirror' + s, [0.11, 0.08, 0.17], [s * 0.985, 1.04, 0.62], this.paint);
      this._box('mirrorGlass' + s, [0.09, 0.06, 0.006], [s * 0.985, 1.04, 0.531], this.chrome);
      this._box('mirrorStalk' + s, [0.12, 0.025, 0.05], [s * 0.93, 1.0, 0.58], this.trim);
    });
    this._box('splitter', [1.5, 0.03, 0.26], [0, 0.19, c.bodyFront - 0.1], this.trim);
    this._box('trunkLip', [1.3, 0.03, 0.14], [0, 0.99, c.bodyRear + 0.22], this.paint, { rot: [-0.16, 0, 0] });
    this._box('sharkFin', [0.03, 0.05, 0.16], [0, 1.44, -1.0], this.trim);
  }

  _buildLamps() {
    const c = this.cfg;
    const sFront = 0.955, zFront = c.bodyRear + sFront * (c.bodyFront - c.bodyRear);
    [-1, 1].forEach((s) => {
      // Headlamp: dark housing with a bright LED "eyebrow" and a lower daytime-light strip.
      const y = topSurfaceY(sFront, 0.66) - 0.03;
      const housing = this._box('headlamp' + s, [0.5, 0.12, 0.12], [s * 0.66, y, zFront], this.trim, { rot: [0.05, s * 0.5, 0] });
      this._box('headLed' + s, [0.44, 0.022, 0.012], [0, 0.03, 0.062], this.led, { parent: housing });
      this._box('headLed2' + s, [0.3, 0.014, 0.012], [0, -0.012, 0.062], this.led, { parent: housing });
      this._box('bumperLed' + s, [0.36, 0.028, 0.02], [s * 0.6, 0.33, c.bodyFront - 0.03], this.led, { rot: [0, s * 0.35, 0] });
      // Tail lamp.
      this._box('taillamp' + s, [0.52, 0.1, 0.07], [s * 0.62, 0.8, c.bodyRear + 0.06], this.tail, { rot: [0, -s * 0.3, 0] });
    });
  }

  _buildDetails() {
    const c = this.cfg, front = c.bodyFront, rear = c.bodyRear;
    // Front fascia: dark grille with a chrome bar, star emblem, lower intake.
    this._box('grille', [0.98, 0.22, 0.03], [0, 0.47, front + 0.012], this.trim);
    this._box('grilleBar', [0.98, 0.022, 0.04], [0, 0.49, front + 0.02], this.chrome);
    this._box('grilleBarTop', [0.98, 0.012, 0.04], [0, 0.575, front + 0.02], this.chrome);
    this._box('grilleBarLow', [0.98, 0.012, 0.04], [0, 0.375, front + 0.02], this.chrome);
    const star = new BABYLON.TransformNode('star', this.scene);
    star.parent = this.body; star.position.set(0, 0.49, front + 0.045);
    const ring = BABYLON.MeshBuilder.CreateTorus('starRing', { diameter: 0.12, thickness: 0.012, tessellation: 24 }, this.scene);
    ring.rotation.x = Math.PI / 2; ring.material = this.chrome; this._track(ring, star);
    [0, 1, 2].forEach((i) => {
      const arm = this._box('starArm' + i, [0.011, 0.058, 0.012], [0, 0, 0], this.chrome, { parent: star });
      arm.rotation.z = (i * 2 * Math.PI) / 3;
      arm.position.set(-Math.sin(arm.rotation.z) * 0.029, Math.cos(arm.rotation.z) * 0.029, 0);
    });
    this._box('lowerIntake', [1.1, 0.1, 0.02], [0, 0.31, front + 0.008], this.trim);

    // Rear: plates, diffuser, four exhaust tips.
    this._plate('CLS 63 AMG', rear - 0.006, 0.55, false);
    this._plate('CLS 63 AMG', front + 0.006, 0.36, true);
    this._box('diffuser', [1.0, 0.1, 0.05], [0, 0.29, rear - 0.015], this.trim);
    [-0.58, -0.4, 0.4, 0.58].forEach((x, i) => {
      const tip = BABYLON.MeshBuilder.CreateCylinder('exhaust' + i, { diameter: 0.095, height: 0.14, tessellation: 16 }, this.scene);
      tip.rotation.x = Math.PI / 2; tip.position.set(x, 0.33, rear - 0.03); tip.material = this.chrome;
      this._track(tip);
    });
  }

  /** Instrument cluster: speedometer + rev counter dials painted once (static, so it costs nothing per frame). */
  _clusterMaterial() {
    const tex = new BABYLON.DynamicTexture('clusterTex', { width: 512, height: 160 }, this.scene, true);
    const g = tex.getContext();
    g.fillStyle = '#05080f'; g.fillRect(0, 0, 512, 160);
    [[128, 'km/h', 12, 320], [384, 'x1000 rpm', 8, 7]].forEach(([cx, label, steps, max], d) => {
      g.strokeStyle = '#cfd6de'; g.fillStyle = '#cfd6de'; g.lineWidth = 3;
      g.beginPath(); g.arc(cx, 82, 62, 0, Math.PI * 2); g.stroke();
      for (let i = 0; i <= steps; i++) {
        const a = Math.PI * 0.75 + (i / steps) * Math.PI * 1.5, red = d === 1 && i >= steps - 1;
        g.strokeStyle = red ? '#e03038' : '#cfd6de';
        g.beginPath(); g.moveTo(cx + Math.cos(a) * 52, 82 + Math.sin(a) * 52); g.lineTo(cx + Math.cos(a) * 60, 82 + Math.sin(a) * 60); g.stroke();
        g.font = '14px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillStyle = red ? '#e03038' : '#cfd6de';
        g.fillText(String(d === 0 ? Math.round((i / steps) * max / 10) * 10 : i), cx + Math.cos(a) * 40, 82 + Math.sin(a) * 40);
      }
      g.fillStyle = '#8fa0b4'; g.font = '13px Arial'; g.fillText(label, cx, 112);
      g.strokeStyle = '#e03038'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx, 82); g.lineTo(cx + Math.cos(Math.PI * 0.75) * 46, 82 + Math.sin(Math.PI * 0.75) * 46); g.stroke();
    });
    g.fillStyle = '#9fb3ff'; g.font = 'bold 15px Arial'; g.textAlign = 'center'; g.fillText('AMG', 256, 30);
    tex.update();
    const mat = new BABYLON.StandardMaterial('clusterMat', this.scene);
    mat.diffuseColor = BABYLON.Color3.Black(); mat.specularColor = BABYLON.Color3.Black();
    mat.emissiveTexture = tex; mat.disableLighting = true; mat.backFaceCulling = false;
    return mat;
  }

  _buildInterior() {
    const t = this.trim, l = this.leather;
    this._box('floor', [1.5, 0.05, 2.3], [0, 0.42, -0.35], this.interior);
    this._box('dash', [1.45, 0.2, 0.42], [0, 0.95, 0.62], this.interior, { rot: [-0.12, 0, 0] });
    this._box('dashLed', [1.4, 0.012, 0.012], [0, 1.045, 0.47], this.ambient);
    this._box('cluster', [0.46, 0.13, 0.012], [-0.37, 1.04, 0.5], this._clusterMaterial(), { rot: [-0.45, 0, 0] });
    // Rear-view mirror (hangs from the roof), air vents and gear selector.
    this._box('rearMirror', [0.26, 0.065, 0.035], [0, 1.2, 0.33], this.trim, { rot: [-0.12, 0, 0] });
    this._box('rearMirrorGlass', [0.235, 0.05, 0.006], [0, 1.2, 0.313], this.chrome, { rot: [-0.12, 0, 0] });
    this._box('mirrorArm', [0.025, 0.1, 0.025], [0, 1.28, 0.36], this.trim);
    [-0.2, -0.1, 0.1, 0.2].forEach((x, i) => this._box('vent' + i, [0.07, 0.035, 0.012], [x, 0.98, 0.585], this.chrome));
    this._box('shifter', [0.05, 0.12, 0.05], [0, 0.72, 0.12], this.chrome, { rot: [-0.4, 0, 0] });
    this._box('centerScreen', [0.42, 0.14, 0.012], [0.05, 1.06, 0.52], this.screen, { rot: [-0.25, 0, 0] });
    this._box('console', [0.26, 0.2, 1.3], [0, 0.58, -0.1], t);
    [-0.37, 0.37].forEach((x, i) => {
      this._box('seat' + i, [0.5, 0.14, 0.5], [x, 0.55, -0.22], l);
      this._box('seatBack' + i, [0.5, 0.62, 0.12], [x, 0.9, -0.5], l, { rot: [-0.14, 0, 0] });
      this._box('headrest' + i, [0.24, 0.16, 0.09], [x, 1.28, -0.55], l);
    });
    this._box('rearSeat', [1.38, 0.14, 0.5], [0, 0.55, -1.1], l);
    this._box('rearSeatBack', [1.38, 0.6, 0.12], [0, 0.9, -1.4], l, { rot: [-0.1, 0, 0] });

    // Steering wheel (turns with the steering input).
    const tilt = new BABYLON.TransformNode('wheelTilt', this.scene);
    tilt.parent = this.body; tilt.position.set(-0.37, 1.0, 0.36); tilt.rotation.x = -0.35;
    this.steerWheel = new BABYLON.TransformNode('steerWheel', this.scene);
    this.steerWheel.parent = tilt;
    const rimMesh = BABYLON.MeshBuilder.CreateTorus('steerRim', { diameter: 0.36, thickness: 0.035, tessellation: 28 }, this.scene);
    rimMesh.rotation.x = Math.PI / 2; rimMesh.material = l; this._track(rimMesh, this.steerWheel);
    this._box('steerBarH', [0.3, 0.035, 0.03], [0, 0, 0], t, { parent: this.steerWheel });
    this._box('steerBarV', [0.04, 0.16, 0.03], [0, -0.06, 0], t, { parent: this.steerWheel });
    this._box('steerHub', [0.09, 0.09, 0.035], [0, 0, 0], this.chrome, { parent: this.steerWheel });
  }

  // ------------------------------------------------------------------------------------------
  // Wheels: steer node (front only) -> roll node (spins) -> tyre, rim, brake disc. Calipers stay on the steer node.
  // ------------------------------------------------------------------------------------------
  _buildWheels() {
    const c = this.cfg, r = c.wheelRadius, w = c.wheelWidth;
    this.wheels = [];
    [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(([side, axle], idx) => {
      const steer = new BABYLON.TransformNode('wheelSteer' + idx, this.scene);
      steer.parent = this.root;
      steer.position.set(side * c.trackWidth / 2 + side * 0.02, r, axle * c.wheelbase / 2);
      const roll = new BABYLON.TransformNode('wheelRoll' + idx, this.scene);
      roll.parent = steer;

      const tire = BABYLON.MeshBuilder.CreateCylinder('tire' + idx, { diameter: r * 2, height: w, tessellation: 30 }, this.scene);
      tire.rotation.z = Math.PI / 2; tire.material = this.tire; this._track(tire, roll);

      // Rim = outer lip + hub + 10 spokes, merged into ONE mesh per wheel.
      const x = side * (w / 2 - 0.012);
      const parts = [];
      const lip = BABYLON.MeshBuilder.CreateTorus('lip', { diameter: r * 1.46, thickness: 0.045, tessellation: 28 }, this.scene);
      lip.rotation.z = Math.PI / 2; lip.position.x = x; parts.push(lip);
      const hub = BABYLON.MeshBuilder.CreateCylinder('hub', { diameter: 0.13, height: 0.03, tessellation: 14 }, this.scene);
      hub.rotation.z = Math.PI / 2; hub.position.x = x; parts.push(hub);
      for (let i = 0; i < 5; i++) {
        const spoke = BABYLON.MeshBuilder.CreateBox('spoke', { width: 0.014, height: r * 1.42, depth: 0.05 }, this.scene);
        spoke.position.x = x; spoke.rotation.x = (i * Math.PI) / 5; parts.push(spoke);
      }
      const rim = BABYLON.Mesh.MergeMeshes(parts, true, true);
      rim.name = 'rim' + idx; rim.material = this.rim; this._track(rim, roll);

      const disc = BABYLON.MeshBuilder.CreateCylinder('disc' + idx, { diameter: r * 1.1, height: 0.022, tessellation: 24 }, this.scene);
      disc.rotation.z = Math.PI / 2; disc.position.x = side * 0.07; disc.material = this.disc; this._track(disc, roll);

      const caliper = this._box('caliper' + idx, [0.055, 0.11, 0.17], [side * 0.075, 0.14, axle * -0.03], this.caliper, { parent: steer });
      this.wheels.push({ steer, roll, front: axle > 0, caliper });
    });
  }

  /** Soft contact shadow under the car (no real shadows in Stage 2 either - cheap on integrated GPUs). */
  _buildShadow() {
    const tex = new BABYLON.DynamicTexture('carShadowTex', { width: 128, height: 128 }, this.scene, true);
    const ctx = tex.getContext();
    const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    g.addColorStop(0, 'rgba(0,0,0,0.62)'); g.addColorStop(0.65, 'rgba(0,0,0,0.3)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.clearRect(0, 0, 128, 128); ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    tex.hasAlpha = true; tex.update();
    const mat = new BABYLON.StandardMaterial('carShadowMat', this.scene);
    mat.diffuseTexture = tex; mat.useAlphaFromDiffuseTexture = true;
    mat.diffuseColor = BABYLON.Color3.Black(); mat.specularColor = BABYLON.Color3.Black();
    mat.emissiveColor = BABYLON.Color3.Black(); mat.disableLighting = true;
    mat.zOffset = -4;                                  // wins against the road surface without flicker
    const plane = BABYLON.MeshBuilder.CreateGround('carShadow', { width: 2.7, height: 6.3 }, this.scene);
    plane.position.set(0, 0.012, -0.1);
    plane.material = mat;
    this._track(plane, this.root);
  }

  /** The Stage 1 lights have no specular, so the paint gets its own sun light that only touches the car. */
  _buildLight() {
    const sunDir = new BABYLON.Vector3(...CONFIG.world.sunDirection).normalize();
    this.light = new BABYLON.DirectionalLight('carSun', sunDir, this.scene);
    this.light.diffuse = BABYLON.Color3.Black();
    this.light.specular = new BABYLON.Color3(1, 0.97, 0.9);
    this.light.intensity = 1.4;
    this.light.includedOnlyMeshes = this.meshes;
  }

  // ------------------------------------------------------------------------------------------
  // Per-frame update and camera helpers
  // ------------------------------------------------------------------------------------------
  /** Copy the physics state onto the model. */
  update(phys, dt) {
    const a = this.cfg.attitude;
    this.root.position.set(phys.x, 0, phys.z);
    this.root.rotation.y = phys.heading;

    // Body pitch/roll follow acceleration (nose lifts when accelerating, dives when braking, leans outward in turns).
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
    this.steerWheel.rotation.z = -phys.steer * 1.9;     // right input turns the wheel clockwise as the driver sees it

    const braking = phys.brake > 0.05 || phys.handbrake;
    if (braking !== this._braking) {                    // brighter tail lamps while braking
      this._braking = braking;
      this.tail.emissiveColor = braking ? new BABYLON.Color3(1, 0.1, 0.1) : new BABYLON.Color3(0.42, 0.04, 0.04);
    }
  }

  /** World position of a point given in the car's body space (follows pitch and roll). */
  bodyPoint([x, y, z]) {
    this.body.computeWorldMatrix(true);
    return BABYLON.Vector3.TransformCoordinates(new BABYLON.Vector3(x, y, z), this.body.getWorldMatrix());
  }

  dispose() {
    this.light.dispose();
    this.meshes.forEach((m) => m.dispose(false, false));
    this.root.dispose();
  }
}
