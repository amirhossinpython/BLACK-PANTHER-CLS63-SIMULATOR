// Temporary free-fly inspection camera with smoothed mouse look, WASD movement and smooth zoom.
import { CONFIG } from './config.js';

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

export class InspectorCamera {
  /**
   * @param scene    Babylon scene
   * @param canvas   render canvas (receives pointer lock and wheel input)
   * @param settings shared object with a live `sensitivity` number
   */
  constructor(scene, canvas, settings) {
    const c = CONFIG.camera;
    this.scene = scene;
    this.canvas = canvas;
    this.settings = settings;
    this.enabled = false;
    this.dragging = false;          // fallback look mode when pointer lock is unavailable
    this.keys = new Set();
    this.velocity = new BABYLON.Vector3();

    this.camera = new BABYLON.FreeCamera('inspectorCamera', new BABYLON.Vector3(c.start.x, c.start.y, c.start.z), scene);
    this.camera.inputs.clear();     // all input is handled below
    this.camera.minZ = c.near;
    this.camera.maxZ = CONFIG.world.farClip;
    scene.activeCamera = this.camera;
    this.resetView();

    this._bindInput();
    this._observer = scene.onBeforeRenderObservable.add(() => {
      this._update(Math.min(scene.getEngine().getDeltaTime() / 1000, 0.1));
    });
  }

  resetView() {
    const c = CONFIG.camera;
    this.camera.position.set(c.start.x, c.start.y, c.start.z);
    this.yaw = this.targetYaw = 0;
    this.pitch = this.targetPitch = c.startPitch;
    this.targetFov = c.fov;
    this.camera.fov = c.fov;
    this.velocity.setAll(0);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (!enabled) { this.keys.clear(); this.dragging = false; }
  }

  requestLock() {
    const p = this.canvas.requestPointerLock && this.canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => {}); // browser may refuse right after Esc; drag-to-look still works
  }

  releaseLock() {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  _bindInput() {
    const c = CONFIG.camera;
    this._onMouseMove = (e) => {
      if (!this.enabled) return;
      if (document.pointerLockElement !== this.canvas && !this.dragging) return;
      const k = c.rotationSpeed * this.settings.sensitivity;
      this.targetYaw += e.movementX * k;
      this.targetPitch = clamp(this.targetPitch + e.movementY * k, -c.pitchLimit, c.pitchLimit);
    };
    this._onKeyDown = (e) => {
      if (!this.enabled) return;
      this.keys.add(e.code);
      if (e.code === 'KeyR') this.resetView();
    };
    this._onKeyUp = (e) => this.keys.delete(e.code);
    this._onBlur = () => this.keys.clear();
    this._onWheel = (e) => {
      e.preventDefault();
      if (!this.enabled) return;
      this.targetFov = clamp(this.targetFov + Math.sign(e.deltaY) * c.zoomStep, c.minFov, c.maxFov);
    };
    this._onPointerDown = (e) => { if (this.enabled && e.button === 0) this.dragging = true; };
    this._onPointerUp = () => { this.dragging = false; };

    document.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false });
  }

  _update(dt) {
    if (!this.enabled || dt <= 0) return;
    const c = CONFIG.camera;
    const cam = this.camera;

    // Smooth look and zoom (exponential easing, frame-rate independent).
    const look = 1 - Math.exp(-dt * c.lookSmoothing);
    this.yaw += (this.targetYaw - this.yaw) * look;
    this.pitch += (this.targetPitch - this.pitch) * look;
    cam.fov += (this.targetFov - cam.fov) * (1 - Math.exp(-dt * c.zoomSmoothing));
    cam.rotation.set(this.pitch, this.yaw, 0);

    // Movement relative to where the camera is looking (Babylon: +Z forward, left-handed).
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const sp = Math.sin(this.pitch), cp = Math.cos(this.pitch);
    const k = this.keys;
    const f = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    const r = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    const u = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
    let dx = sy * cp * f + cy * r;
    let dy = -sp * f + u;
    let dz = cy * cp * f - sy * r;
    const len = Math.hypot(dx, dy, dz);
    if (len > 1) { dx /= len; dy /= len; dz /= len; }
    const speed = c.moveSpeed * (k.has('ShiftLeft') || k.has('ShiftRight') ? c.fastMultiplier : 1);
    const ease = 1 - Math.exp(-dt * c.moveSmoothing);
    this.velocity.x += (dx * speed - this.velocity.x) * ease;
    this.velocity.y += (dy * speed - this.velocity.y) * ease;
    this.velocity.z += (dz * speed - this.velocity.z) * ease;

    // Apply movement and keep the camera inside sensible limits.
    const p = cam.position;
    p.x = clamp(p.x + this.velocity.x * dt, -c.bounds, c.bounds);
    p.y = clamp(p.y + this.velocity.y * dt, c.minHeight, c.maxHeight);
    p.z = clamp(p.z + this.velocity.z * dt, -c.bounds, c.bounds);
  }

  dispose() {
    document.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    window.removeEventListener('pointerup', this._onPointerUp);
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('wheel', this._onWheel);
    this.scene.onBeforeRenderObservable.remove(this._observer);
    this.camera.dispose();
  }
}
