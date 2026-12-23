/**
 * Every gameplay number lives here so the feel can be tuned without touching logic.
 * Units: metres, seconds, kilograms, newtons. Values were tuned with the headless
 * simulation tests (tests/integration) — re-run them after changing anything here.
 */
export const TUNING = {
  fixedDt: 1 / 60,
  maxStepsPerFrame: 5,
  gravity: -20, // exaggerated for snappy cartoon jumps

  onboarding: { steadyHold: 0.3 },
  traffic: { crossingSeconds: 3.9, previewDistance: 7 },
  /** Endless "Main Road": walk along a road, step into the near lane past the roadworks */
  mainRoad: {
    passSeconds: 5.2, // clear stretch of near lane the team needs to get past the roadworks
    gapSeconds: 10, // time between near-lane vehicles at the start of a run (Normal)
    gapSecondsLate: 7.8, // …and once the run is at full difficulty
  },

  player: {
    radius: 0.32,
    halfHeight: 0.45, // capsule centre sits at radius + halfHeight = 0.77 m
    walkSpeed: 3.2,
    sprintSpeed: 5.0,
    accel: 10,
    slipperyAccel: 1.3, // spilled milk: hard to start, hard to stop
    airAccel: 3,
    jumpVelocity: 6.8,
    jumpCooldown: 0.35,
    handHeight: 0.15, // hand target above capsule centre
    reach: 0.4, // hand target towards the chair
    grabRange: 1.5,
    tetherGain: 3.5, // how hard a carrier is dragged towards their handle (1/s)
    tetherDeadzone: 0.18,
    breakDistance: 1.6, // stretched further than this = handle ripped out of hands
    regrabLockout: 0.7,
    mass: 70,
    standOffset: 0.42, // distance from handle tip to where a carrier stands
  },

  chair: {
    baseMass: 12,
    grandmaMass: 33,
    grandmaCom: { x: 0, y: 0.55, z: -0.08 }, // balances the backrest so the COM sits between the handles
    grandmaInertia: { x: 8, y: 6, z: 8 },
    restHeight: 0.39, // chair origin height when resting on its legs
    handles: [
      { id: 'FL', x: -0.55, z: -1.15 },
      { id: 'FR', x: 0.55, z: -1.15 },
      { id: 'RL', x: -0.55, z: 1.15 },
      { id: 'RR', x: 0.55, z: 1.15 },
    ],
  },

  carry: {
    kH: 1700, // horizontal spring per carrier (N/m) at 2 carriers
    cH: 150,
    kV: 2600,
    cV: 220,
    uprightK: 640, // self-levelling torque (N·m/rad) once anyone carries
    uprightC: 90,
    yawC: 25,
    stabiliseMul: 1.9,
    stabiliseDampMul: 2.2,
    rageWeaken: 0.7, // upright strength multiplier at max rage (Grandma squirms)
  },

  balance: {
    slipStartDeg: 15,
    slipRate: 1.1, // slip per second per 20° beyond slipStart
    slipDecay: 0.45,
    stabiliseSlipDecay: 0.9,
    emergencyWindow: 1.6,
    instantFallDeg: 60,
    recoverTiltDeg: 11,
    impactCooldown: 0.5,
  },

  grip: {
    drainStretchStart: 0.32,
    drainPerMeter: 1.7,
    sprintDrain: 0.07,
    spinDrain: 0.25,
    recover: 0.3,
    stabiliseRecover: 0.35,
    regrab: 0.6,
  },

  rage: {
    tiltStartDeg: 12,
    tiltPerSec: 9,
    impactBase: 6,
    impactPerSpeed: 3,
    drop: 25,
    emergency: 5,
    smoothDecay: 2.5,
    checkpoint: -15,
    restartRelief: -20,
  },

  ai: {
    reactionDelay: 0.22,
    grabDelay: 0.35,
    jumpProbe: 0.85,
    mimicJumpLag: 0.08,
    releaseAfterAlone: 0.5,
    stabiliseChance: 0.6,
  },

  knock: { speed: 5.5, up: 3.5, stun: 0.55, gripLoss: 0.45 },

  wig: { impactSpeed: 2.4, lifetime: 18, launch: 3.5, pickup: 0.9, rescueRage: -15, lostRage: 10 },

  /** Visual-only feedback thresholds (never read by the simulation) */
  feedback: { lowGrip: 0.3 },

  tantrum: { duration: 3.2, swingEvery: 0.45, impulse: 9, gripHit: 0.22, rageAfter: 60 },

  cookies: { chairRadius: 1.3, playerRadius: 0.8, rage: -8 },

  stars: { threeStarTime: 115 },
} as const;

export type HandleId = (typeof TUNING.chair.handles)[number]['id'];
