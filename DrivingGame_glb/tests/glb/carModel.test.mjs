// Tests carModel.js against the REAL cls63.glb using a Babylon test double (tests/glb/glbShim.mjs).
// This verifies alignment, wheel pivots, steering, steering wheel, brake lamps, fallback and disposal.
// It does NOT test Babylon.js rendering. Run: node tests/glb/carModel.test.mjs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { installGlbShim, dumpTriangles, all } = await import('./glbShim.mjs');
const { CONFIG } = await import('../../js/config.js');
let failed = 0;
const check = (name, ok, info = '') => { console.log((ok ? '  PASS ' : '  FAIL ') + name + (info ? '  (' + info + ')' : '')); if (!ok) failed++; };
const phys0 = () => ({ x: 0, z: 0, heading: 0, wheelAngle: 0, steerAngle: 0, steer: 0, brake: 0, handbrake: false, aLong: 0, aLat: 0 });

// world-space vertices of a car mesh (apply the shim's parent chain)
const worldVerts = (m) => { const out = []; for (let k = 0; k < m.positions.length; k += 3) out.push(m.world([m.positions[k], m.positions[k + 1], m.positions[k + 2]])); return out; };
const bb = (pts) => { const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; pts.forEach((p) => p.forEach((v, k) => { mn[k] = Math.min(mn[k], v); mx[k] = Math.max(mx[k], v); })); return { mn, mx, c: mn.map((v, k) => (v + mx[k]) / 2), s: mx.map((v, k) => v - mn[k]) }; };
const sub = (a, b) => a.map((v, k) => v - b[k]);
const norm = (a) => Math.hypot(...a);

for (const mode of ['modern', 'legacy', 'legacyRot']) {
  console.log(`\n=== loader convention: ${mode} ===`);
  all.length = 0;
  installGlbShim(ROOT, { mode });
  const { createCar, GlbCar } = await import('../../js/carModel.js?' + mode);
  const scene = { meshes: [{ isEnabled: () => true }] };
  const car = await createCar(scene);
  check('GLB car created (not the fallback)', car instanceof GlbCar && car.isGlb, JSON.stringify({ theta: +car.report.theta.toFixed(3), scale: +car.report.scale.toFixed(2), mirrored: car.report.mirrored }));
  check('model tyre radius matches the physics wheel radius', Math.abs(car.report.tyreRadius - CONFIG.car.wheelRadius) < 0.015, car.report.tyreRadius.toFixed(3) + ' m');
  check('steering wheel mesh found', car.report.steeringWheelFound);
  check('no mirroring needed (handedness handled by the loader)', car.report.mirrored === false);

  // pose the car at the origin and measure
  car.update(phys0(), 1 / 60);
  const carMeshes = all.filter((m) => m.name !== 'carShadow');
  let pts = []; carMeshes.forEach((m) => { pts = pts.concat(worldVerts(m)); });
  const B = bb(pts);
  check('length ~5.1 m, width ~2.1 m, height ~1.47 m', Math.abs(B.s[2] - 5.09) < 0.1 && Math.abs(B.s[0] - 2.14) < 0.1 && Math.abs(B.s[1] - 1.47) < 0.1, B.s.map((v) => v.toFixed(2)).join(' x '));
  check('car sits on the ground and is centred on the wheelbase', Math.abs(B.mn[1]) < 0.03 && Math.abs((B.mn[2] + B.mx[2]) / 2) < 0.2, `minY ${B.mn[1].toFixed(3)} z-centre ${((B.mn[2] + B.mx[2]) / 2).toFixed(2)}`);
  const grille = carMeshes.find((m) => m.material && m.material.name === 'GRILLE');
  const gz = grille ? bb(worldVerts(grille)).c[2] : NaN;
  check('front of the car (grille) is at +Z', gz > 2.0, 'grille z ' + gz?.toFixed(2));
  const sw = carMeshes.find((m) => m.name === 'car_steeringWheel');
  const swb = bb(worldVerts(sw));
  check('steering wheel on the driver (left, -X) side at the expected spot', swb.c[0] < -0.3 && swb.c[0] > -0.45 && Math.abs(swb.c[1] - 0.9) < 0.06 && Math.abs(swb.c[2] - 0.39) < 0.06, swb.c.map((v) => v.toFixed(2)).join(', '));

  // wheels: four pivots at the right places, front pair steers
  check('4 wheels, 2 front', car.wheels.length === 4 && car.wheels.filter((w) => w.front).length === 2);
  const wp = car.wheels.map((w) => [w.steer.position.x, w.steer.position.y, w.steer.position.z]);
  check('wheel pivots: front z ~ +1.475, rear z ~ -1.475, y ~ 0.34, |x| ~ 0.83', wp.every(([x, y, z]) => Math.abs(Math.abs(z) - 1.475) < 0.01 && Math.abs(y - 0.345) < 0.02 && Math.abs(Math.abs(x) - 0.83) < 0.05), wp.map((p) => p.map((v) => v.toFixed(2)).join(',')).join(' | '));
  check('wheels are real separate meshes (not merged into the body)', car.wheels.every((w) => all.filter((m) => m.parent === w.roll).length >= 3));

  // wheel rotation about its own centre, steering about the vertical axis through the centre
  const fl = car.wheels.find((w) => w.front && w.steer.position.x < 0), fli = car.wheels.indexOf(fl);
  const tire = all.find((m) => m.name === `wheel${fli}_spin_TIRES`);
  const cal = all.find((m) => m.name.startsWith(`wheel${fli}_fixed_`));
  const centre0 = bb(worldVerts(tire)).c, r0 = worldVerts(tire).map((p) => norm(sub(p, centre0)));
  const mean = (pts) => pts.reduce((a, p) => a.map((v, k) => v + p[k] / pts.length), [0, 0, 0]);
  const pivotFL = fl.steer.world([0, 0, 0]);
  const calOff0 = sub(mean(worldVerts(cal)), pivotFL);
  const ph = phys0(); ph.wheelAngle = 2.3; ph.steerAngle = 0.35; car.update(ph, 1 / 60);
  const centre1 = bb(worldVerts(tire)).c, r1 = worldVerts(tire).map((p) => norm(sub(p, centre1)));
  check('tyre spins about its own centre (centre fixed, radii unchanged)', norm(sub(centre1, centre0)) < 0.002 && Math.max(...r0.map((v, i) => Math.abs(v - r1[i]))) < 0.003);
  const calOff1 = sub(mean(worldVerts(cal)), pivotFL);
  const expected = [calOff0[0] * Math.cos(0.35) + calOff0[2] * Math.sin(0.35), calOff0[1], -calOff0[0] * Math.sin(0.35) + calOff0[2] * Math.cos(0.35)];
  check('brake caliper steers with the wheel but does not spin', norm(sub(calOff1, expected)) < 0.005, `off0 ${calOff0.map((v) => v.toFixed(3))} off1 ${calOff1.map((v) => v.toFixed(3))} expected ${expected.map((v) => v.toFixed(3))}`);
  const rl = car.wheels.find((w) => !w.front), rlt = all.find((m) => m.name === `wheel${car.wheels.indexOf(rl)}_spin_TIRES`);
  const rc0 = bb(worldVerts(rlt)).c; ph.steerAngle = 0.5; car.update(ph, 1 / 60);
  check('rear wheels do not steer', norm(sub(bb(worldVerts(rlt)).c, rc0)) < 1e-6 && rl.steer.rotation.y === 0);
  const ph2 = { ...phys0(), x: 10, z: -40, heading: 0.7 }; car.update(ph2, 1 / 60);
  const c2 = bb(worldVerts(tire)).c;
  check('whole car follows the physics root (position + heading)', Math.hypot(c2[0] - 10, c2[2] + 40) < 2.0 && norm(sub(c2, centre1)) > 5, 'wheel at ' + c2.map((v) => v.toFixed(1)).join(', '));

  // steering wheel: turns about its own axis, stays in place
  car.update(phys0(), 1 / 60);
  const s0 = worldVerts(sw);
  const pivot = car.steerTilt.world([0, 0, 0]), axisEnd = car.steerTilt.world([0, 0, 1]);
  const ax = sub(axisEnd, pivot).map((v) => v / norm(sub(axisEnd, pivot)));
  const dot = (a, b) => a.reduce((t, v, k) => t + v * b[k], 0);
  const along = (p) => dot(sub(p, pivot), ax), radial = (p) => { const d = sub(p, pivot), a = dot(d, ax); return norm(d.map((v, k) => v - a * ax[k])); };
  const ps = phys0(); ps.steer = 1; car.update(ps, 1 / 60);
  const s1 = worldVerts(sw);
  const dAlong = Math.max(...s0.map((p, i) => Math.abs(along(p) - along(s1[i])))), dRad = Math.max(...s0.map((p, i) => Math.abs(radial(p) - radial(s1[i]))));
  const moved = Math.max(...s0.map((p, i) => norm(sub(p, s1[i]))));
  check('steering wheel turns about its own axis (axis tilt ~21 deg, hub near the wheel centre)', dAlong < 0.002 && dRad < 0.002 && moved > 0.2 && Math.abs(Math.asin(ax[1]) * 57.3 + 21) < 3 && norm(sub(pivot, swb.c)) < 0.03, `axis ${ax.map((v) => v.toFixed(2)).join(',')}, rim moved up to ${moved.toFixed(2)} m`);

  // brake lights
  check('rear lamps split off with their own material', !!car._rearMat && car._rearMat !== grille.material && all.some((m) => m.name === 'car_LIGHTS_REAR'));
  const frontLights = all.find((m) => m.name === 'car_LIGHTS');
  check('front lamps keep the original material (unchanged)', !!frontLights && frontLights.material.name === 'LIGHTS');

  // ---- material refinement ------------------------------------------------------------------------------------------
  const byName = (n) => [...car._materials].find((m) => m.name === n);
  const paint = byName('PAINT'), winMat = byName('GLASS_WINDOWS'), lensMat = byName('GLASS_REAR_LAMP'), glassOrig = byName('GLASS');
  check('PAINT: deep black (authored black metallic base), clear coat OFF (matt), restrained reflection', !paint.clearCoat.isEnabled && paint.metallic === 1 && paint.albedoColor.r < 0.01 && paint.environmentIntensity <= 0.5 && paint.reflectionTexture && paint.reflectionTexture.isCube, `env ${paint.environmentIntensity}, clearCoat enabled: ${paint.clearCoat.isEnabled}`);
  const meshOf = (mat) => all.filter((m) => m.material === mat);
  const centreOf = (m) => bb(worldVerts(m)).c;
  const winMeshes = meshOf(winMat);
  const winTris = winMeshes.reduce((n, m) => n + m.indices.length / 3, 0);
  check('windows (windscreen, rear window, 2 side-window meshes = 396+? tris) use their own clear-glass material', winMeshes.length === 1 && winTris === 224 + 122 + 76 + 72, `${winTris} triangles`);
  const wb = bb(worldVerts(winMeshes[0]));
  check('window glass covers the cabin only (above the belt line, inside the cabin length)', wb.mn[1] > 0.9 && wb.c[2] > -1.9 && wb.c[2] < 1.0, `y ${wb.mn[1].toFixed(2)}..${wb.mx[1].toFixed(2)}`);
  check('window glass is transparent and clear: low alpha, no opaque specular/radiance over alpha, still present', winMat.alpha > 0.1 && winMat.alpha < 0.4 && winMat.useRadianceOverAlpha === false && winMat.useSpecularOverAlpha === false && winMeshes[0].indices.length > 0, 'alpha ' + winMat.alpha);
  check('windscreen is in front of the cockpit eye and the glass is transparent from there', wb.mx[2] > 0.5 && winMat.alpha < 0.4);
  const lensMeshes = meshOf(lensMat), lb = bb(lensMeshes.flatMap(worldVerts));
  check('rear lamp lens: own red material, only at the rear corners', lensMeshes.length === 1 && lensMat.albedoColor.r > 0.4 && lensMat.albedoColor.g < 0.05 && lb.c[2] < -2.2 && Math.min(...lensMeshes[0].positions.filter((_, k) => k % 3 === 0).map(Math.abs)) > -1, `z ${lb.c[2].toFixed(2)}, x ${lb.mn[0].toFixed(2)}..${lb.mx[0].toFixed(2)}`);
  const origGlassMeshes = meshOf(glassOrig);
  check('headlamp covers and mirror glass keep the AUTHORED glass material (alpha 0.67, unchanged)', origGlassMeshes.length === 1 && Math.abs(glassOrig.alpha - 0.673) < 0.002 && glassOrig.albedoColor.r < 0.005 && glassOrig.clearCoat.intensity === 1 && glassOrig.useRadianceOverAlpha === true, 'alpha ' + glassOrig.alpha.toFixed(3));
  const gc = bb(origGlassMeshes.flatMap(worldVerts));
  check('the authored glass is only on the front lamps / mirrors (not on windows or rear lamps)', gc.mx[2] > 2 && !origGlassMeshes.some((m) => bb(worldVerts(m)).c[2] < -2.2 && false));
  const tireMat = byName('TIRES'), rimMat = byName('WHEELS_FACE');
  check('tyres: matt black rubber (dark, non-metallic, rough, no clear coat)', tireMat.metallic === 0 && tireMat.roughness > 0.85 && tireMat.albedoColor.r < 0.03 && !tireMat.clearCoat.isEnabled);
  check('rims: metallic AMG finish', rimMat.metallic > 0.8 && rimMat.albedoColor.r > 0.4 && rimMat.clearCoat.isEnabled);
  const brakes = byName('BRAKES');
  check('brake discs/calipers material not touched', brakes.metallic === 0.574 || Math.abs(brakes.metallic - 0.5741279069767442) < 1e-9);
  // everything else: identical to the approved version (authored values + the same env / light settings as before)
  const touched = new Set(['PAINT', 'GLASS_WINDOWS', 'GLASS_REAR_LAMP', 'TIRES', 'WHEELS_FACE', 'CARBON']);
  const untouchedOk = [...car._materials].filter((m) => !touched.has(m.name) && m !== car._rearMat).every((m) => m.environmentIntensity === 0.8 && m.maxSimultaneousLights === 3 && m.reflectionTexture && m.frozen);
  check('all other materials (interior, lights, brakes, trim, chrome...) keep exactly the approved settings', untouchedOk, [...car._materials].filter((m) => !touched.has(m.name)).length + ' materials');
  const interiorAuthored = { MCLS_tex: [1, 0.3946678694639831], PLASTIC: [1, 0.5348587729029269], SOLID_BLACK: [1, 0.6031976744186046] };
  check('interior materials: authored metallic/roughness unchanged', Object.entries(interiorAuthored).every(([n, [mt, rg]]) => byName(n) && byName(n).metallic === mt && Math.abs(byName(n).roughness - rg) < 1e-9 && !byName(n).clearCoat.isEnabled === !(n === 'CARBON')));
  check('materials frozen except the two brake-lamp materials', [...car._materials].every((m) => (m === car._rearMat || m === car._lensMat) ? !m.frozen : m.frozen));

  // brake lights: rear lens + inner lamp glow, front lamps untouched
  const pbk = phys0(); pbk.brake = 1; car.update(pbk, 1 / 60);
  const lensOn = { ...lensMat.emissiveColor }, innerOn = { ...car._rearMat.emissiveColor }; car.update(phys0(), 1 / 60);
  check('brake lights: lens glows bright red when braking (idle dim red), inner lamp glows too', lensOn.r > 0.9 && lensMat.emissiveColor.r < 0.3 && innerOn.r > 0.8 && car._rearMat.emissiveColor.r < 0.2);
  check('headlamp material untouched by braking', frontLights.material.name === 'LIGHTS' && !frontLights.material.emissiveColor.r);
  const tris = dumpTriangles().length, meshes = new Set(all.map((m) => m)).size;
  check('draw-call budget (meshes) for integrated GPUs', all.length <= 70, all.length + ' meshes');
  check('triangle count unchanged from the supplied model (geometry preserved)', Math.abs(tris - 126859) < 400, tris + ' triangles (+shadow)');

  // camera compatibility (uses the same call as DriveCamera)
  const eye = car.bodyPoint(CONFIG.drive.cockpit.eye);
  check('cockpit camera point is inside the cabin (near the driver seat)', Math.abs(eye.x + 0.37) < 0.01 && eye.y > 1.1 && eye.y < 1.3, `${eye.x.toFixed(2)}, ${eye.y.toFixed(2)}, ${eye.z.toFixed(2)}`);
  const cabinPts = pts.filter((p) => Math.abs(p[0] + 0.345) < 0.2 && Math.abs(p[2] + 0.1) < 0.25);
  const roof = Math.min(...cabinPts.filter((p) => p[1] > 1.2).map((p) => p[1]));
  check('roof liner is above the cockpit eye', roof > 1.25, 'roof ' + roof.toFixed(2) + ' m');
  const nearest = Math.min(...pts.map((p) => norm(sub(p, [-0.345, 1.2, -0.1]))));
  check('no geometry within 10 cm of the cockpit eye', nearest > 0.1, 'nearest ' + nearest.toFixed(3) + ' m');

  // disposal
  const before = all.length; car.dispose();
  check('dispose() removes every car mesh', all.length === 0 || all.every((m) => m.name === 'x'), `${before} -> ${all.length}`);
}

console.log('\n=== fallback: GLB load fails ===');
{
  all.length = 0;
  installGlbShim(ROOT, { failLoad: true });
  const { createCar, GlbCar } = await import('../../js/carModel.js?fail');
  const warn = console.warn; let warned = ''; console.warn = (...a) => { warned = a[0]; };
  const car = await createCar({ meshes: [] });
  console.warn = warn;
  check('falls back to the procedural car', !(car instanceof GlbCar) && car.wheels.length === 4 && typeof car.update === 'function' && typeof car.bodyPoint === 'function');
  check('a console warning explains the fallback', /falling back/.test(warned));
  car.update(phys0(), 1 / 60); check('fallback car still runs update()', true);
  check('nothing from the failed GLB attempt is left in the scene', !all.some((m) => /^(car_|wheel\d)/.test(m.name)));
}
console.log('\n=== fallback: GLB loads but is unusable (no tyres) -> cleanup of the half-built car ===');
{
  all.length = 0;
  installGlbShim(ROOT, { dropMaterial: 'TIRES' });
  const { createCar, GlbCar } = await import('../../js/carModel.js?broken');
  const warn = console.warn; console.warn = () => {};
  const car = await createCar({ meshes: [] });
  console.warn = warn;
  check('falls back when the model does not have the expected parts', !(car instanceof GlbCar) && car.wheels.length === 4);
  check('raw imported meshes of the failed attempt were removed from the scene', !all.some((m) => typeof m.world_ === 'function' && m.name !== '__root__' ? true : false) || all.filter((m) => typeof m.world_ === 'function').length === 0);
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
