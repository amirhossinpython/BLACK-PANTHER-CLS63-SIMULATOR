// Stage 2: geometry helpers used to build the CLS 63 AMG body.
// Pure maths (no Babylon), so the shapes can be checked in Node. The car is lofted from cross-sections.

/** Smooth curve through [[t, value], ...] keys (Catmull-Rom with finite-difference tangents). */
export function interp(keys, t) {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0][1];
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 1;
  while (keys[i][0] < t) i++;
  const [t0, v0] = keys[i - 1], [t1, v1] = keys[i];
  const p = keys[Math.max(i - 2, 0)], q = keys[Math.min(i + 1, n - 1)];
  const m0 = i - 1 > 0 ? (v1 - p[1]) / (t1 - p[0]) : (v1 - v0) / (t1 - t0);
  const m1 = i + 1 < n ? (q[1] - v0) / (q[0] - t0) : (v1 - v0) / (t1 - t0);
  const h = t1 - t0, u = (t - t0) / h, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * v0 + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * v1 + (u3 - u2) * h * m1;
}

const sgnPow = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);

/**
 * Superellipse ring in the XY plane: a rounded rectangle (n ~ 4) or a rounded roof shape (n ~ 3).
 * Points run from the right side, up over the top, down the left side and under the floor.
 * Optional arc: only angles in [a0, a1] (radians, 0 = right, PI/2 = top) for open surfaces like the roof panel.
 */
export function superRing(halfWidth, yBottom, yTop, n, count, z = 0, arc = null) {
  const pts = [];
  const cy = (yBottom + yTop) / 2, hh = (yTop - yBottom) / 2;
  for (let i = 0; i < count; i++) {
    const a = arc ? arc[0] + (i / (count - 1)) * (arc[1] - arc[0]) : (i / count) * Math.PI * 2;
    pts.push([halfWidth * sgnPow(Math.cos(a), 2 / n), cy + hh * sgnPow(Math.sin(a), 2 / n), z]);
  }
  return pts;
}

/**
 * Loft a list of rings (arrays of [x, y, z], ordered by increasing z) into a mesh.
 * Returns { positions, indices, normals }. Normals are smooth and always point away from the car's centre line.
 * opts.closed: ring wraps around (default true). opts.caps: close both ends with flat fans (only if closed).
 */
export function loft(rings, opts = {}) {
  const closed = opts.closed !== false;
  const caps = opts.caps !== false && closed;
  const nr = rings.length, n = rings[0].length;
  const positions = [], indices = [];
  rings.forEach((ring) => ring.forEach((p) => positions.push(p[0], p[1], p[2])));
  const segs = closed ? n : n - 1;
  for (let k = 0; k < nr - 1; k++) {
    for (let j = 0; j < segs; j++) {
      const a = k * n + j, b = k * n + ((j + 1) % n), c = (k + 1) * n + j, d = (k + 1) * n + ((j + 1) % n);
      indices.push(a, c, b, b, c, d);
    }
  }

  // Smooth normals: accumulate face normals, then orient every vertex away from its ring's centre.
  const normals = new Array(positions.length).fill(0);
  for (let t = 0; t < indices.length; t += 3) {
    const [i0, i1, i2] = [indices[t], indices[t + 1], indices[t + 2]];
    const ax = positions[i1 * 3] - positions[i0 * 3], ay = positions[i1 * 3 + 1] - positions[i0 * 3 + 1], az = positions[i1 * 3 + 2] - positions[i0 * 3 + 2];
    const bx = positions[i2 * 3] - positions[i0 * 3], by = positions[i2 * 3 + 1] - positions[i0 * 3 + 1], bz = positions[i2 * 3 + 2] - positions[i0 * 3 + 2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    [i0, i1, i2].forEach((i) => { normals[i * 3] += nx; normals[i * 3 + 1] += ny; normals[i * 3 + 2] += nz; });
  }
  let agree = 0;
  for (let k = 0; k < nr; k++) {
    let cx = 0, cy = 0;
    rings[k].forEach((p) => { cx += p[0]; cy += p[1]; });
    cx /= n; cy /= n;
    for (let j = 0; j < n; j++) {
      const i = k * n + j;
      agree += normals[i * 3] * (positions[i * 3] - cx) + normals[i * 3 + 1] * (positions[i * 3 + 1] - cy);
    }
  }
  const flip = agree < 0 ? -1 : 1;                       // consistent winding: flip them all at once if needed
  for (let i = 0; i < normals.length; i++) normals[i] *= flip;
  for (let i = 0; i < normals.length; i += 3) {
    const l = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= l; normals[i + 1] /= l; normals[i + 2] /= l;
  }

  if (caps) {                                            // flat end caps with their own vertices (hard edge)
    const addCap = (ring, nz) => {
      let cx = 0, cy = 0;
      ring.forEach((p) => { cx += p[0]; cy += p[1]; });
      cx /= n; cy /= n;
      const base = positions.length / 3;
      positions.push(cx, cy, ring[0][2]); normals.push(0, 0, nz);
      ring.forEach((p) => { positions.push(p[0], p[1], p[2]); normals.push(0, 0, nz); });
      for (let j = 0; j < n; j++) indices.push(base, base + 1 + j, base + 1 + ((j + 1) % n));
    };
    addCap(rings[0], -1);
    addCap(rings[nr - 1], 1);
  }
  return { positions, indices, normals };
}

// ---------------------------------------------------------------------------------------------
// CLS 63 AMG body shells. s runs 0 (rear) .. 1 (front); Z = zRear + s * (zFront - zRear).
// ---------------------------------------------------------------------------------------------
const PROFILE = {
  lowerHalfWidth: [[0, 0.72], [0.02, 0.87], [0.06, 0.935], [0.2, 0.945], [0.5, 0.945], [0.8, 0.945], [0.93, 0.91], [0.985, 0.79], [1, 0.64]],
  lowerTop: [[0, 0.88], [0.04, 0.97], [0.14, 1.0], [0.3, 0.995], [0.5, 0.965], [0.7, 0.95], [0.84, 0.9], [0.95, 0.76], [1, 0.62]],
  lowerBottom: [[0, 0.36], [0.03, 0.27], [0.1, 0.22], [0.9, 0.2], [0.97, 0.17], [1, 0.2]],
  cabinHalfWidth: [[0.17, 0.72], [0.3, 0.8], [0.6, 0.8], [0.7, 0.74]],
  cabinTop: [[0.17, 0.97], [0.26, 1.24], [0.36, 1.38], [0.46, 1.42], [0.55, 1.4], [0.63, 1.2], [0.7, 0.93]],
  cabinBottom: 0.85
};

/** Height of the lower body's top surface at station s, x metres from the centre line (for placing lamps etc.). */
export function topSurfaceY(s, x) {
  const hw = interp(PROFILE.lowerHalfWidth, s), yb = interp(PROFILE.lowerBottom, s), yt = interp(PROFILE.lowerTop, s);
  const u = Math.min(Math.abs(x) / hw, 0.999);
  return (yb + yt) / 2 + ((yt - yb) / 2) * Math.pow(1 - Math.pow(u, 4.2), 1 / 4.2);
}

/**
 * Build the body shells (lower body in three parts, glass cabin, roof panel).
 * opts.wheelZ: Z of each axle; opts.wheelRadius / opts.archGap shape the wheel-arch cut-outs in the underside.
 */
export function buildBodyShells(zRear, zFront, opts = {}) {
  const wheelZ = opts.wheelZ || [], wr = opts.wheelRadius || 0.335, gap = opts.archGap || 0.065;
  const stations = opts.stations || 64, ringPoints = opts.ringPoints || 24;
  const zAt = (s) => zRear + s * (zFront - zRear);
  const archR = wr + gap;
  const bottomAt = (s) => {
    let y = interp(PROFILE.lowerBottom, s);
    const z = zAt(s);
    wheelZ.forEach((zw) => {
      const dz = Math.abs(z - zw);
      if (dz < archR) y = Math.max(y, wr + Math.sqrt(archR * archR - dz * dz));
    });
    return y;
  };

  // The lower body is split in three so the cabin can be hollow (needed for the cockpit view):
  // a closed rear and front part, and an open "tub" in between (sides + floor, no top) with the glass on top.
  const SA = 0.17, SB = 0.7;                                     // cabin start / end (same as the glass)
  const sList = new Set([SA, SB]);
  for (let i = 0; i < stations; i++) sList.add(i / (stations - 1));
  const sorted = [...sList].sort((a, b) => a - b);
  const ringAt = (s, count, arc) => superRing(interp(PROFILE.lowerHalfWidth, s), bottomAt(s), interp(PROFILE.lowerTop, s), 4.2, count, zAt(s), arc);
  const rear = [], mid = [], front = [];
  sorted.forEach((s) => {
    if (s <= SA + 1e-9) rear.push(ringAt(s, ringPoints));
    if (s >= SA - 1e-9 && s <= SB + 1e-9) mid.push(ringAt(s, ringPoints - 4, [Math.PI * 0.7, Math.PI * 2.3]));
    if (s >= SB - 1e-9) front.push(ringAt(s, ringPoints));
  });

  const cabin = [], roof = [];
  const cabStations = 22;
  for (let i = 0; i < cabStations; i++) {
    const s = SA + (i / (cabStations - 1)) * (SB - SA);
    const hw = interp(PROFILE.cabinHalfWidth, s), top = interp(PROFILE.cabinTop, s);
    // Glass: open at the bottom (arc starts and ends on the door-top ledge) so the interior is visible.
    cabin.push(superRing(hw, PROFILE.cabinBottom, top, 3, ringPoints, zAt(s), [-Math.PI * 0.17, Math.PI * 1.17]));
    // Roof panel: only the upper arc of the cabin, raised a hair so it sits over the glass.
    if (s >= 0.27 && s <= 0.6) roof.push(superRing(hw * 1.004, PROFILE.cabinBottom, top + 0.006, 3, 13, zAt(s), [Math.PI * 0.2, Math.PI * 0.8]));
  }
  return {
    lowerRear: loft(rear),
    lowerMid: loft(mid, { closed: false, caps: false }),
    lowerFront: loft(front),
    cabin: loft(cabin, { closed: false, caps: false }),
    roof: loft(roof, { closed: false, caps: false })
  };
}
