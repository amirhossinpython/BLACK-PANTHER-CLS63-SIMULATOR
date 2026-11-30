# Black Panther | CLS 63 AMG Simulator — Stage 2 (v0.2)

Babylon.js (loaded from the CDN, needs internet). No build step, no Blender/Unity/Unreal.

## Run
ES modules do not work from `file://`, so serve the folder:
    cd DrivingGame
    python -m http.server 8000      (or: npx serve)
Open http://localhost:8000 in Chrome or Edge.

## Controls
W/S/A/D or arrows drive, Space handbrake, **C exterior <-> cockpit**, **F free camera (Stage 1)**,
R reset car, M mute, Esc/P pause. Free camera keeps its Stage 1 keys (mouse look, Q/E, Shift, wheel, R).

## Files
Stage 1 (unchanged): js/camera.js, js/road.js, js/scene.js, Stage 1 part of css/style.css.
Stage 2 (new): js/car.js, js/carGeometry.js, js/physics.js, js/driveCamera.js, js/controls.js, js/audio.js, tests/run.mjs.
Edited: js/main.js, js/ui.js, js/config.js (appended), index.html, css/style.css (appended).

## Tests (Node only, no browser): `node tests/run.mjs`

## Real CLS 63 AMG model (visual upgrade)
The car now uses the supplied glTF model `assets/cars/cls63.glb` (CC BY-SA 4.0, see CREDITS.md). Only the car's appearance changed:
- `js/carModel.js` (new) loads the GLB and implements the same interface as the old car (`update`, `bodyPoint`, `dispose`, `root`, `body`, `wheels`, `steerWheel`, `meshes`).
- `js/car.js` (the procedural car) is kept unchanged as an automatic fallback. Add `?car=procedural` to the URL to force it.
- Physics, controls, audio, HUD, cameras and the Stage 1 world are unchanged. `js/main.js` has one changed line (it calls `createCar()` instead of `new Car()`), `index.html` loads Babylon's glTF loader and shows the attribution.
- Wheels, the steering wheel and the rear lamps are separate parts of the model; the rest is merged per material for speed.
- Open the browser console (F12): you should see `[car] CLS 63 AMG GLB model loaded`. If you see `falling back to the procedural car`, the GLB or the loader script could not be loaded (needs internet for the CDN).

## Tests
    npm test      -> tests/run.mjs (physics + procedural body) and tests/glb/carModel.test.mjs (carModel.js on the real GLB)
    python3 tests/browser/run.py    (needs Python + Playwright/Chromium) real page + modules in Chromium with a stub instead of Babylon
These use test doubles for Babylon.js (tests/glb/*Shim*.mjs, tests/browser/babylonStub.js): they check the logic and the real model data,
they do NOT render with Babylon.js/WebGL.

## Material refinement (finish only - geometry, cockpit and gameplay untouched)
All changes are in `_tuneMaterials()` / `classifyGlass()` in `js/carModel.js`:
- PAINT (body panels only): deep black, soft clear coat, restrained sky reflection.
- GLASS is shared in the model, so windows (windscreen, rear window, two side-window meshes) and the tail-lamp lenses get their own copies:
  clear, lightly tinted window glass; red tail-lamp lenses that glow brighter when braking. Headlamp covers and mirror glass keep the authored GLASS material.
- TIRES: matt black rubber. WHEELS_FACE: metallic AMG finish. Brake discs/calipers (BRAKES) are not touched.
- Interior, lights, grille, trim, chrome and every other material keep exactly the approved settings.
If the finish needs adjusting on your screen, try it without editing code:
    http://localhost:8000/index.html?paintEnv=0.3&paintCoat=0.8&glassAlpha=0.2
(paintEnv = how strongly the paint mirrors the sky, lower = darker; glassAlpha = window opacity, lower = clearer.)
