// Stage 2: vehicle dynamics for the CLS 63 AMG.
// Pure maths (no Babylon), so it can be tested in Node. Units: metres, seconds, radians, Newtons.
//
// The car keeps a WORLD velocity vector. Every step it is split into a forward part (vf) and a sideways
// part (vr) relative to where the car points. The tyres remove the sideways part (limited by grip), which
// gives understeer when pushed too hard, slides under the handbrake and a natural feeling of weight.
import { CONFIG } from './config.js';

const G = 9.81;
const TWO_PI = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const wrapAngle = (a) => { a = (a + Math.PI) % TWO_PI; if (a < 0) a += TWO_PI; return a - Math.PI; };

/** Piecewise-linear lookup in a [[x, y], ...] table (x ascending). */
export function curve(table, x) {
  if (x <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    if (x <= table[i][0]) {
      const [x0, y0] = table[i - 1], [x1, y1] = table[i];
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return table[table.length - 1][1];
}

export class VehiclePhysics {
  constructor(cfg = CONFIG.car) {
    this.cfg = cfg;
    this.crash = 0;            // strongest wall impact (m/s) since consumeCrash() was last called
    this.reset();
  }

  reset() {
    const c = this.cfg;
    this.x = c.start.x; this.z = c.start.z; this.heading = c.start.heading;
    this.vx = 0; this.vz = 0;
    this.yawRate = 0;
    this.steer = 0;            // smoothed steering input, -1 (left) .. 1 (right)
    this.gear = 1;
    this.reverse = false;
    this.rpm = c.engine.idle;
    this.shiftTimer = 0;
    this.wheelAngle = 0;       // accumulated wheel rotation (rad), for the visual wheels
    this.steerAngle = 0;       // visual front wheel angle (rad)

    // Outputs read by the HUD, camera, sound and car model.
    this.forwardSpeed = 0;     // m/s along the car's nose (negative when reversing)
    this.lateralSpeed = 0;     // m/s sideways slip
    this.speed = 0;            // m/s magnitude
    this.aLong = 0;            // m/s2 along the nose
    this.aLat = 0;             // m/s2 to the right (+) / left (-)
    this.throttle = 0; this.brake = 0; this.handbrake = false;
    this.slip = 0;             // 0..1 tyre squeal amount
    this.surface = 'asphalt';
    this.onLimiter = false;
    this.shifting = false;
    this.crash = 0;
    this._crashCooldown = 0;
  }

  /** Strongest wall hit since the last call (m/s), then cleared. */
  consumeCrash() { const v = this.crash; this.crash = 0; return v; }

  get speedKmh() { return Math.abs(this.forwardSpeed) * 3.6; }

  /** Advance the simulation. input = { throttle 0..1, brake 0..1, steer -1..1, handbrake bool, park bool (optional) }. */
  step(input, dt) {
    if (dt <= 0) return;
    const c = this.cfg, e = c.engine;
    const sinH = Math.sin(this.heading), cosH = Math.cos(this.heading);

    // Velocity in the car's own axes.
    let vf = this.vx * sinH + this.vz * cosH;
    let vr = this.vx * cosH - this.vz * sinH;
    const speed = Math.hypot(this.vx, this.vz);
    const hb = !!input.handbrake;

    // --- Surface ---------------------------------------------------------------------------
    const onGravel = Math.abs(this.x) > c.road.asphaltHalf;
    this.surface = onGravel ? 'gravel' : 'asphalt';
    const mu = onGravel ? c.grip.gravel : c.grip.asphalt;
    const rollRes = onGravel ? c.gravelResistance : c.rollingResistance;

    // --- Steering input (slower and gentler the faster we go) -------------------------------
    const sc = c.steer;
    const steerRate = (input.steer !== 0 ? sc.rate : sc.returnRate) / (1 + speed / sc.speedFade);
    this.steer += clamp(input.steer - this.steer, -steerRate * dt, steerRate * dt);

    // --- Drive direction: W = forward, S = brake, and reverse once stopped ----------------------
    if (this.reverse) {
      if (input.throttle > 0.1 && vf > -0.5) this.reverse = false;
    } else if (input.brake > 0.1 && input.throttle < 0.1 && vf < 0.8) {
      this.reverse = true;
    }
    const driveIn = this.reverse ? input.brake : input.throttle;
    const brakeIn = this.reverse ? input.throttle : input.brake;
    this.throttle = driveIn; this.brake = brakeIn; this.handbrake = hb;

    // --- Gearbox and engine speed ---------------------------------------------------------
    const ratio = (this.reverse ? e.reverseRatio : e.ratios[this.gear - 1]) * e.finalDrive;
    const rpmFromWheels = (Math.abs(vf) / c.wheelRadius) * ratio * 60 / TWO_PI;
    let rpmTarget = Math.max(e.idle, rpmFromWheels);
    if (driveIn > 0.05 && rpmFromWheels < e.launchRpm) {          // clutch slip: revs rise on launch
      rpmTarget = Math.max(rpmTarget, e.idle + (e.launchRpm - e.idle) * driveIn);
    }
    this.rpm += (rpmTarget - this.rpm) * (1 - Math.exp(-dt * 14));

    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    this.shifting = this.shiftTimer > 0;
    if (!this.reverse) {
      if (vf < 2 && this.gear > 1) this.gear = 1;
      else if (this.shiftTimer === 0) {
        const up = e.upshiftBase + e.upshiftThrottle * driveIn;
        const down = e.downshiftBase + e.downshiftThrottle * driveIn;
        if (this.gear < e.ratios.length && rpmFromWheels > up) { this.gear++; this.shiftTimer = e.shiftTime; }
        else if (this.gear > 1 && rpmFromWheels < down) { this.gear--; this.shiftTimer = e.shiftTime * 0.6; }
      }
    }

    // --- Longitudinal force ---------------------------------------------------------------
    const limit = (this.reverse ? c.maxReverseKmh : c.maxSpeedKmh) / 3.6;
    this.onLimiter = this.rpm >= e.limiter || Math.abs(vf) >= limit;
    let torque = curve(e.torque, this.rpm) * driveIn;
    if (this.rpm >= e.limiter || this.shiftTimer > 0) torque = 0;
    let fDrive = (torque * ratio * e.efficiency) / c.wheelRadius;
    const fGrip = mu * c.mass * G * c.driveGripShare;
    const driveSaturated = fDrive > fGrip;
    fDrive = Math.min(fDrive, fGrip) * clamp((limit - Math.abs(vf)) / 1, 0, 1);
    if (this.reverse) fDrive = -fDrive;

    const k = 0.5 * c.air.rho * c.air.cdA;                       // aerodynamic drag coefficient
    let fBrake = brakeIn * mu * c.mass * G * c.brakeGrip;
    if (hb) fBrake += mu * c.mass * G * c.handbrake.decel;
    if (input.park) fBrake += mu * c.mass * G * 0.8;           // parked while the free camera is active
    const decel = (c.mass * G * rollRes + fBrake) / c.mass;      // always opposes motion, never reverses it

    let newVf = vf + (fDrive / c.mass - (k * speed * vf) / c.mass) * dt;
    const dv = decel * dt;
    if (Math.abs(newVf) <= dv && Math.abs(fDrive) < 1) newVf = 0;
    else newVf -= Math.sign(newVf) * Math.min(dv, Math.abs(newVf));
    const aLong = (newVf - vf) / dt;

    // --- Lateral force (tyre grip with a friction circle) -----------------------------------
    const gripG = mu * G;
    let aLatMax = gripG * Math.sqrt(Math.max(0.15, 1 - Math.pow(aLong / (gripG * 1.15), 2)));
    if (hb) aLatMax *= c.handbrake.latGrip;
    const aLatWanted = Math.min(Math.abs(vr) * c.latStiffness, aLatMax);
    const aLat = -Math.sign(vr) * aLatWanted;
    const newVr = vr + aLat * dt - ((k * speed * vr) / c.mass) * dt;

    // Back to world axes.
    this.vx = newVf * sinH + newVr * cosH;
    this.vz = newVf * cosH - newVr * sinH;

    // --- Yaw ------------------------------------------------------------------------------------
    const aSteer = (gripG * sc.limitFactor) / (1 + Math.pow(Math.abs(newVf) / sc.highSpeedFade, 2));
    const geometric = Math.abs(newVf) * Math.tan(sc.maxAngle) / c.wheelbase;   // rad/s at full lock
    const limited = aSteer / Math.max(Math.abs(newVf), 1);
    let yawTarget = this.steer * Math.sign(newVf) * Math.min(geometric, limited) * (onGravel ? 0.85 : 1);
    if (hb && Math.abs(newVf) > 4) yawTarget *= c.handbrake.yawBoost;
    this.yawRate += (yawTarget - this.yawRate) * (1 - Math.exp(-dt * 9));
    this.heading = wrapAngle(this.heading + this.yawRate * dt);

    // --- Position, road looping and the guard rails -------------------------------------------
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    const wrap = c.road.wrapLength;
    if (this.z > wrap / 2) this.z -= wrap; else if (this.z < -wrap / 2) this.z += wrap;
    this._collide(dt);

    // --- Outputs --------------------------------------------------------------------------------
    const sh = Math.sin(this.heading), ch = Math.cos(this.heading);
    this.forwardSpeed = this.vx * sh + this.vz * ch;
    this.lateralSpeed = this.vx * ch - this.vz * sh;
    this.speed = Math.hypot(this.vx, this.vz);
    this.aLong += (aLong - this.aLong) * (1 - Math.exp(-dt * 12));
    this.aLat += (aLat - this.aLat) * (1 - Math.exp(-dt * 12));
    this.wheelAngle += (this.forwardSpeed / c.wheelRadius) * dt;
    this.steerAngle = this.steer * (sc.maxAngle - (sc.maxAngle - 0.06) * clamp(Math.abs(this.forwardSpeed) / 55, 0, 1));

    const slipLat = Math.abs(this.lateralSpeed) / 3.2;
    const slipLaunch = driveSaturated && this.speed < 18 ? 0.55 * (1 - this.speed / 18) : 0;
    const slipBrake = brakeIn > 0.95 && this.speed > 12 ? 0.35 : 0;
    const slipHb = hb && this.speed > 6 ? 0.8 : 0;
    this.slip = clamp(Math.max(slipLat, slipLaunch, slipBrake, slipHb), 0, 1);
    if (this.surface === 'gravel') this.slip = Math.max(this.slip, clamp(this.speed / 30, 0, 0.5));
  }

  /** Invisible guard rails on both sides: bounce a little, scrub speed and straighten the car. */
  _collide(dt) {
    const c = this.cfg;
    const lim = c.road.railLimit;
    this._crashCooldown = Math.max(0, this._crashCooldown - dt);
    const side = this.x > lim ? 1 : this.x < -lim ? -1 : 0;
    if (!side) return;

    const impact = Math.max(0, this.vx * side);                // speed into the rail
    this.x = side * lim;
    if (impact > 0) this.vx = -this.vx * 0.15;
    this.vz *= 1 - 0.12 * Math.min(1, impact / 10);            // scrape loses some forward speed
    this.vz *= Math.exp(-dt * 0.35);
    if (impact > 1.5 && this._crashCooldown === 0) {
      this.crash = Math.max(this.crash, impact);
      this._crashCooldown = 0.35;
    }
    // Swing the nose back parallel to the road (0 or PI).
    const target = Math.cos(this.heading) >= 0 ? 0 : Math.PI;
    this.heading = wrapAngle(this.heading + wrapAngle(target - this.heading) * (1 - Math.exp(-dt * 5)));
    this.yawRate *= 0.5;
  }
}
