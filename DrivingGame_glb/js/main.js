// Application entry point: engine setup, loading sequence, start/pause state machine, cleanup.
// Stage 1: road + environment + free camera.  Stage 2: the CLS 63 AMG, driving physics, drive cameras, sound.
import { CONFIG } from './config.js';
import { UI } from './ui.js';
import { createScene, finalizeScene } from './scene.js';
import { createRoad } from './road.js';
import { InspectorCamera } from './camera.js';
import { createCar } from './carModel.js';          // visual GLB car (falls back to the procedural car in car.js)
import { VehiclePhysics } from './physics.js';
import { DriveCamera } from './driveCamera.js';
import { DriveControls } from './controls.js';
import { CarAudio } from './audio.js';

const ui = new UI();
const settings = { sensitivity: CONFIG.camera.sensitivity.value, resolution: '720', volume: CONFIG.audio.volume };
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

const MODES = CONFIG.drive.modes;                       // ['chase', 'cockpit']; the free camera is toggled with F
const PARKED = { throttle: 0, brake: 0, steer: 0, handbrake: false, park: true };

let engine = null, scene = null, inspector = null, fpsTimer = null;
let car = null, physics = null, driveCam = null, controls = null, audio = null, driveObserver = null;
let modeIndex = 0;              // index into MODES (chase / cockpit)
let freeActive = false;         // Stage 1 free camera on/off
let state = 'loading';          // 'loading' | 'menu' | 'running' | 'paused'
let lockHeld = false;           // true once the pointer was locked, so losing it means "pause"
let lastPauseTime = 0;

const currentMode = () => (freeActive ? 'free' : MODES[modeIndex]);
const isFree = () => freeActive;

/** Keep the internal render size near 1280x720 (or native) regardless of window size. */
function applyResolution() {
  const canvas = engine.getRenderingCanvas();
  const cssWidth = canvas.clientWidth || window.innerWidth;
  const level = settings.resolution === 'native'
    ? 1 / (window.devicePixelRatio || 1)
    : Math.max(1, cssWidth / CONFIG.render.baseWidth);
  engine.setHardwareScalingLevel(level);
  engine.resize();
}

/** Turn on the right camera + input for the current mode. Pointer lock is only used by the free camera. */
function applyMode() {
  const free = isFree();
  const running = state === 'running';
  inspector.setEnabled(running && free);
  driveCam.setEnabled(running && !free);
  controls.setEnabled(running && !free);
  ui.setDashVisible(!free);
  if (running && free) inspector.requestLock();
}

/** C: switch between the exterior (chase) view and the first-person cockpit view. */
function toggleView() {
  if (freeActive) setFree(false);                      // C from the free camera returns to the car first
  else {
    modeIndex = (modeIndex + 1) % MODES.length;
    driveCam.setMode(MODES[modeIndex]);
    driveCam.activate();
  }
  applyMode();
  ui.updateDash(dashData());
}

/** F: the Stage 1 free-fly inspection camera (the car is parked while it is active). */
function setFree(on) {
  if (on === freeActive) return;
  freeActive = on;
  const cam = inspector.camera;
  if (on) {
    // Start the free camera right behind the car so nothing jumps.
    const h = physics.heading;
    cam.position.set(physics.x - Math.sin(h) * 9, 3.6, physics.z - Math.cos(h) * 9);
    inspector.yaw = inspector.targetYaw = h;
    inspector.pitch = inspector.targetPitch = 0.14;
    inspector.targetFov = cam.fov = CONFIG.camera.fov;
    inspector.velocity.setAll(0);
    cam.rotation.set(inspector.pitch, inspector.yaw, 0);
    scene.activeCamera = cam;
  } else {
    lockHeld = false; inspector.releaseLock();         // leaving the free camera must not trigger "pause"
    driveCam.setMode(MODES[modeIndex]);
    driveCam.activate();
  }
  applyMode();
  ui.updateDash(dashData());
}

function resetCar() {
  physics.reset();
  car.update(physics, 1 / 60);
  driveCam.activate();
  driveCam.update(1 / 60, physics);
}

function beginPlay() {
  state = 'running';
  ui.showScreen(null);
  audio.start();
  audio.resume();
  applyMode();
}

function pausePlay() {
  if (state !== 'running') return;
  state = 'paused';
  lastPauseTime = performance.now();
  inspector.setEnabled(false);
  driveCam.setEnabled(false);
  controls.setEnabled(false);
  inspector.releaseLock();
  audio.suspend();
  ui.showScreen('pause');
}

function dashData() {
  return {
    speedKmh: physics.speedKmh,
    gear: physics.reverse ? 'R' : 'D' + physics.gear,
    rpm: physics.rpm,
    redline: CONFIG.car.engine.limiter,
    brake: physics.brake > 0.05,
    handbrake: physics.handbrake,
    limiter: physics.onLimiter && physics.throttle > 0.5,
    muted: audio.muted,
    mode: currentMode()
  };
}

/** Runs once per frame before rendering: physics (in small fixed-size steps), model, camera, sound, dashboard. */
function driveUpdate() {
  if (state !== 'running') return;
  const dt = Math.min(engine.getDeltaTime() / 1000, 0.1);
  if (dt <= 0) return;

  const input = isFree() ? PARKED : controls.read();
  const steps = Math.max(1, Math.ceil(dt * 100));       // never integrate with a step longer than 10 ms
  for (let i = 0; i < steps; i++) physics.step(input, dt / steps);

  const crash = physics.consumeCrash();
  if (crash > 0) { audio.crash(crash); driveCam.addShake(Math.min(0.06, crash * 0.004)); }

  car.update(physics, dt);
  driveCam.update(dt, physics);
  audio.update(physics, dt);
  ui.updateDash(dashData());
}

function setupInput() {
  ui.bind({
    onStart: beginPlay,
    onResume: beginPlay,
    onSensitivity: (v) => { settings.sensitivity = v; },
    onResolution: (v) => { settings.resolution = v; applyResolution(); },
    onVolume: (v) => { settings.volume = v; audio.setVolume(v); }
  });

  // Esc releases pointer lock in the browser, which we treat as "pause" (free camera only).
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === engine.getRenderingCanvas();
    if (locked) lockHeld = true;
    else if (lockHeld) { lockHeld = false; pausePlay(); }
  });

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (state === 'running') pausePlay();
      // Ignore the Esc that just released the pointer lock so the pause menu does not instantly close.
      else if (state === 'paused' && performance.now() - lastPauseTime > 400) beginPlay();
      return;
    }
    if (state !== 'running') return;
    if (e.code === 'KeyC') toggleView();
    else if (e.code === 'KeyF') setFree(!freeActive);
    else if (e.code === 'KeyR' && !isFree()) resetCar();   // in the free camera, R still resets that camera (Stage 1)
    else if (e.code === 'KeyM') { audio.toggleMute(); ui.updateDash(dashData()); }
  });

  document.addEventListener('visibilitychange', () => { if (document.hidden) pausePlay(); });
  window.addEventListener('resize', applyResolution);
}

/** Free everything when the page closes. */
function cleanup() {
  clearInterval(fpsTimer);
  if (scene && driveObserver) scene.onBeforeRenderObservable.remove(driveObserver);
  if (audio) audio.dispose();
  if (controls) controls.dispose();
  if (driveCam) driveCam.dispose();
  if (car) car.dispose();
  if (inspector) inspector.dispose();
  if (scene) scene.dispose();
  if (engine) engine.dispose();
  audio = controls = driveCam = car = physics = inspector = scene = engine = null;
}

async function init() {
  if (!window.BABYLON) throw new Error('Babylon.js could not be loaded from the CDN. Check your internet connection and reload.');
  if (!BABYLON.Engine.isSupported()) throw new Error('WebGL is not available in this browser. Use a current version of Chrome or Edge.');

  ui.setProgress(0.05, 'Starting graphics engine…');
  await nextFrame();
  const canvas = document.getElementById('renderCanvas');
  // Antialiasing off and 1:1 CSS pixels keep the load low on integrated GPUs.
  engine = new BABYLON.Engine(canvas, false, { powerPreference: 'high-performance', stencil: false, preserveDrawingBuffer: false }, false);
  engine.onContextLostObservable.add(() => ui.showError('The graphics context was lost. Reload the page to continue.'));
  applyResolution();

  ui.setProgress(0.25, 'Creating sky, light and terrain…');
  await nextFrame();
  const built = createScene(engine);
  scene = built.scene;

  ui.setProgress(0.55, 'Building the road and roadside…');
  await nextFrame();
  createRoad(scene);

  ui.setProgress(0.75, 'Preparing cameras…');
  await nextFrame();
  inspector = new InspectorCamera(scene, canvas, settings);
  finalizeScene(scene, built.skyMeshes);                 // Stage 1 world is frozen here; the car is added afterwards

  ui.setProgress(0.88, 'Building the Black Panther…');
  await nextFrame();
  physics = new VehiclePhysics();
  car = await createCar(scene, (f, text) => ui.setProgress(0.88 + 0.1 * f, text));   // same interface as before
  controls = new DriveControls();
  audio = new CarAudio();
  driveCam = new DriveCamera(scene, canvas, car);
  driveCam.setMode(currentMode());
  driveCam.activate();
  car.update(physics, 1 / 60);                           // place the car and camera so the start menu shows them
  driveCam.setEnabled(true); driveCam.update(1 / 60, physics); driveCam.setEnabled(false);
  driveObserver = scene.onBeforeRenderObservable.add(driveUpdate);
  setupInput();
  await scene.whenReadyAsync();

  engine.runRenderLoop(() => {
    try {
      scene.render();
    } catch (err) {
      engine.stopRenderLoop();
      console.error(err);
      ui.showError('A rendering error occurred: ' + err.message);
    }
  });
  fpsTimer = setInterval(() => ui.updateFps(engine.getFps()), CONFIG.render.fpsInterval);

  ui.setProgress(1, 'Ready');
  state = 'menu';
  ui.showScreen('start');
}

window.addEventListener('error', (e) => ui.showError('Unexpected error: ' + e.message));
window.addEventListener('pagehide', cleanup);
init().catch((err) => { console.error(err); ui.showError(err.message); });
