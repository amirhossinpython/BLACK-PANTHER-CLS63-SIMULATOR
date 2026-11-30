// Stage 2: cameras that follow the car (chase, hood, cockpit). The Stage 1 free camera is untouched
// and stays available as the fourth mode, handled by InspectorCamera in main.js.
import { CONFIG } from './config.js';

const TWO_PI = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const wrapAngle = (a) => { a = (a + Math.PI) % TWO_PI; if (a < 0) a += TWO_PI; return a - Math.PI; };

export class DriveCamera {
  /**
   * @param scene  Babylon scene
   * @param canvas render canvas (drag with the mouse to look around the car in chase view)
   * @param car    Car model (for body-space camera points)
   */
  constructor(scene, canvas, car) {
    this.scene = scene;
    this.canvas = canvas;
    this.car = car;
    this.mode = 'chase';
    this.enabled = false;

    this.camera = new BABYLON.FreeCamera('driveCamera', new BABYLON.Vector3(0, 3, -110), scene);
    this.camera.inputs.clear();
    this.camera.maxZ = CONFIG.world.farClip;
    this.camera.minZ = CONFIG.camera.near;
    this.camera.fov = CONFIG.drive.fov.base;

    this.yaw = CONFIG.car.start.heading;       // smoothed chase direction
    this.orbit = 0;                            // extra yaw from mouse dragging
    this.orbitPitch = 0;
    this.dragging = false;
    this.shake = 0;
    this._t = 0;
    this._pos = new BABYLON.Vector3();         // smoothed chase position
    this._first = true;
    this._tgt = new BABYLON.Vector3();         // reused look-at point (no per-frame allocation)

    this._onDown = (e) => { if (this.enabled && this.mode === 'chase' && e.button === 0) this.dragging = true; };
    this._onUp = () => { this.dragging = false; };
    this._onMove = (e) => {
      if (!this.dragging || !this.enabled) return;
      this.orbit = clamp(this.orbit + e.movementX * 0.006, -Math.PI, Math.PI);
      this.orbitPitch = clamp(this.orbitPitch + e.movementY * 0.004, -0.25, 0.9);
    };
    canvas.addEventListener('pointerdown', this._onDown);
    window.addEventListener('pointerup', this._onUp);
    window.addEventListener('pointermove', this._onMove);
  }

  setMode(mode) {
    this.mode = mode;
    this.camera.minZ = mode === 'cockpit' ? CONFIG.drive.cockpit.near : CONFIG.camera.near;
    this._first = true;
    this.dragging = false;
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) this.dragging = false;
  }

  /** Make this the active camera. */
  activate() { this.scene.activeCamera = this.camera; this._first = true; }

  addShake(amount) { this.shake = Math.max(this.shake, amount); }

  update(dt, phys) {
    if (!this.enabled || dt <= 0) return;
    const d = CONFIG.drive, cam = this.camera;
    this._t += dt;
    const speed = phys.speed;

    // Field of view widens with speed for a feeling of velocity.
    const baseFov = this.mode === 'cockpit' ? d.fov.cockpit : d.fov.base;
    const targetFov = baseFov + d.fov.speedGain * clamp(speed / 70, 0, 1);
    cam.fov += (targetFov - cam.fov) * (1 - Math.exp(-dt * d.fov.smoothing));

    if (this.mode === 'chase') this._chase(dt, phys);
    else this._mounted(dt, phys);

    // Camera shake after hitting a rail.
    if (this.shake > 0.0005) {
      const s = this.shake;
      cam.position.x += Math.sin(this._t * 71) * s;
      cam.position.y += Math.sin(this._t * 83 + 1) * s;
      cam.position.z += Math.sin(this._t * 59 + 2) * s;
      this.shake *= Math.exp(-dt * 7);
    } else this.shake = 0;
  }

  _chase(dt, phys) {
    const c = CONFIG.drive.chase, cam = this.camera;
    // Aim a little towards where the car is actually travelling (shows drifts), but stay behind it when reversing.
    let target = phys.heading;
    if (phys.forwardSpeed > 3 && phys.speed > 5) {
      const travel = Math.atan2(phys.vx, phys.vz);
      target = phys.heading + wrapAngle(travel - phys.heading) * c.velocityBlend;
    }
    if (this._first) { this.yaw = phys.heading; this._first = false; this._pos.set(phys.x, 0, phys.z); }
    this.yaw = wrapAngle(this.yaw + wrapAngle(target - this.yaw) * (1 - Math.exp(-dt * c.yawFollow)));

    // The mouse offset eases back to zero once the button is released.
    if (!this.dragging) {
      const back = Math.exp(-dt * CONFIG.drive.orbitReturn);
      this.orbit *= back; this.orbitPitch *= back;
    }
    const yaw = this.yaw + this.orbit;
    const dist = c.distance + Math.min(c.maxExtra, phys.speed * c.distanceSpeed);
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const h = c.height + this.orbitPitch * 2.2;
    const wantX = phys.x - fx * dist * Math.cos(this.orbitPitch * 0.5);
    const wantZ = phys.z - fz * dist * Math.cos(this.orbitPitch * 0.5);
    cam.position.set(wantX, Math.max(0.7, h), wantZ);

    const tx = phys.x + Math.sin(this.yaw) * c.lookAhead;
    const tz = phys.z + Math.cos(this.yaw) * c.lookAhead;
    this._tgt.set(tx, c.lookHeight, tz);
    cam.setTarget(this._tgt);
  }

  _mounted(dt, phys) {
    const d = CONFIG.drive, set = this.mode === 'hood' ? d.hood : d.cockpit, cam = this.camera;
    const sway = this.mode === 'cockpit' ? -phys.aLat * 0.0035 : 0;     // head moves a little in corners
    const eye = this.car.bodyPoint([set.eye[0] + sway, set.eye[1], set.eye[2]]);
    const look = this.car.bodyPoint([set.look[0] + sway * 2, set.look[1], set.look[2]]);
    cam.position.copyFrom(eye);
    cam.setTarget(look);
  }

  dispose() {
    this.canvas.removeEventListener('pointerdown', this._onDown);
    window.removeEventListener('pointerup', this._onUp);
    window.removeEventListener('pointermove', this._onMove);
    this.camera.dispose();
  }
}

