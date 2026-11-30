// Central tuning values for Driving Simulator 0.1. Units are metres unless noted.
export const CONFIG = {
  render: {
    baseWidth: 1280,          // render width cap (720p mode) for weak integrated GPUs
    fpsInterval: 500          // ms between FPS indicator updates
  },
  world: {
    groundSize: 9000,
    groundY: -0.5,            // grass sits well below the road so surfaces never z-fight
    farClip: 6000,
    fogStart: 500,
    fogEnd: 4000,
    skyRadius: 500,
    skyTop: '#2c7bd0',
    skyHorizon: '#cfe4f3',    // also used as fog colour so the horizon blends smoothly
    sunDirection: [-0.6, -0.55, -0.35]
  },
  road: {
    length: 5000,             // runs along the Z axis, centred on the origin
    laneWidth: 4,             // two lanes
    shoulderWidth: 2.5,
    tileLength: 12,           // metres of road covered by one texture tile (one centre dash cycle)
    postSpacing: 25,
    treeCount: 400
  },
  camera: {
    start: { x: 0, y: 3.2, z: -120 },
    startPitch: 0.07,         // radians, positive looks down
    fov: 0.9, minFov: 0.35, maxFov: 1.35, zoomStep: 0.07, zoomSmoothing: 10,
    near: 0.5,
    moveSpeed: 14, fastMultiplier: 5, moveSmoothing: 8,
    rotationSpeed: 0.0022,    // radians per mouse pixel at sensitivity 1
    lookSmoothing: 22,
    pitchLimit: 1.45,
    minHeight: 1.0, maxHeight: 200, bounds: 2400,
    sensitivity: { min: 0.3, max: 3, value: 1 }
  },

  // ---------------------------------------------------------------------------------------------
  // Stage 2: the car, driving physics, drive cameras and sound.
  // ---------------------------------------------------------------------------------------------
  car: {
    start: { x: 2, z: -100, heading: 0 },   // right-hand lane, facing down the road (+Z)
    // Dimensions of the C218 CLS 63 AMG (metres). The car's origin is the middle of the wheelbase.
    wheelbase: 2.95, trackWidth: 1.62, wheelRadius: 0.335, wheelWidth: 0.26,
    bodyRear: -2.585, bodyFront: 2.355,      // body spans these Z values (front overhang 0.88, rear 1.11)
    mass: 1960,

    road: {
      asphaltHalf: 4,                        // laneWidth * 2 / 2 : beyond this is the gravel shoulder
      railLimit: 6.4,                        // car centre may not go further than this (guard rail)
      wrapLength: 4900                       // the road is 5000 m: the car loops back after this
    },
    grip: { asphalt: 1.0, gravel: 0.68 },
    rollingResistance: 0.015, gravelResistance: 0.055,
    air: { rho: 1.2, cdA: 0.69 },            // Cd 0.30 * 2.3 m2
    brakeGrip: 1.08,                         // brake force as a share of grip * weight
    driveGripShare: 0.82,                    // 4MATIC: most of the weight can be used for traction
    maxSpeedKmh: 250,                        // electronic limiter
    maxReverseKmh: 32,

    engine: {                                // 5.5 l V8 biturbo
      idle: 850, limiter: 6500, launchRpm: 3000,
      torque: [[800, 360], [1500, 720], [2250, 900], [3750, 900], [5500, 790], [6300, 650], [6700, 0]], // rpm, Nm
      ratios: [4.38, 2.86, 1.92, 1.37, 1.0, 0.82, 0.73],  // 7G-MCT
      reverseRatio: 3.42, finalDrive: 3.07, efficiency: 0.9,
      upshiftBase: 2800, upshiftThrottle: 3000, downshiftBase: 1500, downshiftThrottle: 2000,
      shiftTime: 0.22
    },

    steer: {
      maxAngle: 0.5,                         // rad at the front wheels
      rate: 3.2, returnRate: 5.5,            // keyboard steering ramp (1/s)
      speedFade: 22,                         // m/s: steering gets slower the faster you go
      limitFactor: 0.95,                     // share of the grip the steering may use at low speed
      highSpeedFade: 42                      // m/s: at this speed full lock only asks for ~half the grip
    },
    handbrake: { latGrip: 0.45, yawBoost: 1.5, decel: 0.28 },
    latStiffness: 14,                        // 1/s : how quickly sideways slip is removed by the tyres

    attitude: { pitchPerAccel: 0.0034, rollPerAccel: 0.0042, maxPitch: 0.04, maxRoll: 0.045, response: 9 }
  },

  drive: {
    modes: ['chase', 'cockpit'],            // C toggles these; F is the Stage 1 free camera
    chase: { distance: 6.4, distanceSpeed: 0.022, maxExtra: 2.2, height: 1.95, lookAhead: 3.0, lookHeight: 1.15, yawFollow: 4.2, velocityBlend: 0.45 },
    hood: { eye: [0, 1.13, 1.3], look: [0, 1.0, 40] },
    cockpit: { eye: [-0.37, 1.2, -0.1], look: [-0.37, 1.06, 40], near: 0.06 },
    fov: { base: 0.9, cockpit: 1.05, speedGain: 0.26, smoothing: 4 },
    orbitReturn: 3.0
  },

  audio: { volume: 0.7, wind: 0.5, tyre: 0.6 }
};
