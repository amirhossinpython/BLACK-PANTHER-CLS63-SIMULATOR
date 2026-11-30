// Headless checks for the Stage 2 maths (no browser, no Babylon needed): npm test  /  node tests/run.mjs
import { VehiclePhysics } from '../js/physics.js';
import { buildBodyShells } from '../js/carGeometry.js';
import { CONFIG } from '../js/config.js';

let failed = 0;
const check = (name, ok, info = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (info ? '  (' + info + ')' : '')); if (!ok) failed++; };
const DT = 1 / 100;
const run = (p, input, secs, stop) => { for (let t = 0; t < secs; t += DT) { p.step(input, DT); if (stop && stop(t)) return t; } return secs; };
const FULL = { throttle: 1, brake: 0, steer: 0, handbrake: false };
const IDLE = { throttle: 0, brake: 0, steer: 0, handbrake: false };

// Acceleration: a CLS 63 AMG S does 0-100 km/h in about 4 s.
let p = new VehiclePhysics(); p.x = 0; p.z = -2000;
let t100 = null;
run(p, FULL, 40, (t) => { if (!t100 && p.speedKmh >= 100) t100 = t; });
check('0-100 km/h between 3.5 and 4.8 s', t100 > 3.5 && t100 < 4.8, t100 && t100.toFixed(2) + ' s');
check('top speed held at the 250 km/h limiter', p.speedKmh > 245 && p.speedKmh < 251, p.speedKmh.toFixed(1) + ' km/h');

// Braking from 100 km/h.
p = new VehiclePhysics(); p.x = 0; p.z = 0; p.vz = 100 / 3.6; p.gear = 4;
const z0 = p.z;
run(p, { throttle: 0, brake: 1, steer: 0, handbrake: false }, 10, () => p.speed < 0.05);
check('100 -> 0 km/h in under 45 m', p.z - z0 < 45, (p.z - z0).toFixed(1) + ' m');

// Idle stays still; reverse works and is limited; throttle after reverse drives forward again.
p = new VehiclePhysics(); run(p, IDLE, 3);
check('car stays parked at idle', p.speed === 0 && Math.round(p.rpm) === CONFIG.car.engine.idle);
run(p, { throttle: 0, brake: 1, steer: 0, handbrake: false }, 6);
check('holding brake at standstill reverses (max ~32 km/h)', p.forwardSpeed < -5 && p.forwardSpeed > -9.1, p.forwardSpeed.toFixed(1) + ' m/s');
run(p, FULL, 4);
check('throttle after reversing drives forward', p.forwardSpeed > 10 && !p.reverse);

// Steering turns the car; at 200 km/h the same input is much gentler (stability).
p = new VehiclePhysics(); p.x = -5.5; p.z = 0; p.vz = 60 / 3.6; p.gear = 3;
run(p, { throttle: 0.2, brake: 0, steer: 1, handbrake: false }, 1.5);
check('steering right at 60 km/h turns the nose right', p.heading > 0.15, (p.heading * 57.3).toFixed(1) + ' deg');
const fast = new VehiclePhysics(); fast.x = 0; fast.z = -1500; fast.vz = 200 / 3.6; fast.gear = 6;
run(fast, { throttle: 0.5, brake: 0, steer: 1, handbrake: false }, 1.5);
check('steering at 200 km/h stays gentle (< 4.5 m/s2 lateral)', Math.abs(fast.aLat) < 4.5, fast.aLat.toFixed(2) + ' m/s2');

// Walls: the car is kept on the road and the impact is reported.
p = new VehiclePhysics(); p.x = 5; p.z = 0; p.heading = 0.5; p.vx = Math.sin(0.5) * 30; p.vz = Math.cos(0.5) * 30;
run(p, FULL, 3);
check('guard rail keeps the car on the road', Math.abs(p.x) <= CONFIG.car.road.railLimit + 1e-6);
check('wall impact is reported once', p.consumeCrash() > 5 && p.consumeCrash() === 0);

// Fuzz: random-ish inputs for 5 minutes never produce NaN or leave the road.
p = new VehiclePhysics(); let bad = false;
for (let i = 0; i < 30000 && !bad; i++) {
  const t = i * DT;
  p.step({ throttle: Math.sin(t * 0.3) > 0 ? 1 : 0, brake: Math.sin(t * 0.17) > 0.8 ? 1 : 0,
    steer: Math.sin(t * 0.9) > 0.3 ? 1 : Math.sin(t * 0.9) < -0.3 ? -1 : 0, handbrake: Math.sin(t * 0.11) > 0.9 }, DT);
  bad = !Number.isFinite(p.x + p.z + p.heading + p.rpm) || Math.abs(p.x) > CONFIG.car.road.railLimit + 0.01;
}
check('5 minute fuzz run stays finite and on the road', !bad);

// Body geometry: sensible size, no NaN, valid indices, outward normals.
const c = CONFIG.car, half = c.wheelbase / 2;
const shells = buildBodyShells(c.bodyRear, c.bodyFront, { wheelZ: [half, -half], wheelRadius: c.wheelRadius });
let ok = true, minZ = 1e9, maxZ = -1e9, maxX = 0, maxY = 0, tris = 0;
Object.values(shells).forEach((g) => {
  const n = g.positions.length / 3; tris += g.indices.length / 3;
  ok = ok && g.positions.every(Number.isFinite) && g.normals.every(Number.isFinite) && Math.max(...g.indices) < n;
  for (let i = 0; i < n; i++) { minZ = Math.min(minZ, g.positions[i * 3 + 2]); maxZ = Math.max(maxZ, g.positions[i * 3 + 2]); maxX = Math.max(maxX, Math.abs(g.positions[i * 3])); maxY = Math.max(maxY, g.positions[i * 3 + 1]); }
});
check('body mesh is valid', ok, tris + ' triangles');
check('body is ~4.94 m long, ~1.9 m wide, ~1.43 m tall', Math.abs(maxZ - minZ - 4.94) < 0.02 && Math.abs(maxX * 2 - 1.9) < 0.05 && Math.abs(maxY - 1.43) < 0.03,
  (maxZ - minZ).toFixed(2) + ' x ' + (maxX * 2).toFixed(2) + ' x ' + maxY.toFixed(2));

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
