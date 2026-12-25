/**
 * Every gameplay number lives here so the feel can be tuned without touching logic.
 * Units: metres, seconds, kilograms, newtons. Values were tuned with the headless
 * simulation tests (tests/integration) — re-run them after changing anything here.
 */
export const TUNING = {
  fixedDt: 1 / 60,
  maxStepsPerFrame: 5,
  gravity: -20, // exaggerated for snappy cartoon jumps

  onboarding: {
    approachRange: 1.25, // this close to a free handle = "you're there"
    spawnBehind: 1.4, // the tutorial starts you this far behind your handle
    teamDistance: 2.4,
    steerDistance: 1.4, // sideways travel that counts as having steered the chair
    steadyHold: 0.6,
    calmBeforeSlip: 0.9,
    practiceWindow: 6, // generous catch window for the practice slip (s)
    practiceTilt: 34, // torque impulse that tips the chair for the practice slip
    maxPracticeMisses: 3,
  },
  traffic: { crossingSeconds: 3.9, previewDistance: 7, gapMargin: 0.7 }, // Endless guarantees crossingSeconds + gapMargin, even on Hard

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
    jumpBuffer: 0.1, // s a tap on JUMP is remembered, so slow frames can't swallow it (must stay below jumpCooldown)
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
    /** carriers steady the load with their arms: sideways pull acts this far above the poles (m) */
    armLift: 0.16,
    kH: 1700, // horizontal spring per carrier (N/m) at 2 carriers
    cH: 150,
    kV: 2600,
    cV: 220,
    uprightK: 640, // self-levelling torque (N·m/rad) once anyone carries
    uprightC: 90,
    yawC: 25,
    stabiliseMul: 1.9,
    stabiliseDampMul: 2.2,
    aloneSpeed: 0.12, // holding one end while the other is still on the floor: you can only shuffle
    liftOff: 0.45, // …and once both ends are held the team is up to full speed after this long (s)
    rageWeaken: 0.7, // upright strength multiplier at max rage (Grandma squirms)
  },

  balance: {
    slipStartDeg: 15,
    slipRate: 1.1, // slip per second per 20° beyond slipStart
    slipDecay: 0.45,
    stabiliseSlipDecay: 0.9,
    emergencyWindow: 1.6,
    recoverTiltDeg: 11,
    impactCooldown: 0.5,
    fallTime: 1.5, // from the fall to the retry screen (s); R retries sooner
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
    brakeDelay: 0.1, // stopping and turning back: you can feel that through the poles
    dreamEvery: 9, // now and then a bot daydreams…
    dreamDelay: 0.14, // …and is this much later for a moment
    dreamFor: 1.1,
    formationGain: 1.6, // drift back into place around the chair (1/s)…
    formationMax: 0.9, // …but never harder than this (m/s), so the player stays in charge
    leaderStuck: 0.25, // leader pushing against something for this long: stop pushing too
    holdForLeader: 3, // leader knocked off a handle: hold on and wait this long
    emergencyReact: [0.25, 0.6], // s before a bot starts steadying in an emergency
    laneDodge: 1.3, // standing in a lane while the leader waits: back off if a vehicle is this close (s)
    grabDelay: 0.35,
    jumpProbe: 0.85,
    mimicJumpLag: 0.08,
    releaseAfterAlone: 0.5,
    stabiliseChance: 0.6,
  },

  knock: { speed: 5.5, up: 3.5, stun: 0.55, gripLoss: 0.45 },

  wig: { impactSpeed: 2.4, lifetime: 18, launch: 3.5, pickup: 0.9, rescueRage: -15, lostRage: 10 },

  /** Visual-only feedback thresholds (never read by the simulation) */
  feedback: {
    lowGrip: 0.3,
    gripGauge: 0.7, // the ring round a held handle appears below this
    leanStart: 9, // floor arrow showing which way Grandma is sliding (deg)
    trafficWarn: 2.6, // vehicle arrow when one reaches the crossing within this (s)
  },
  /** Moments worth a cheer (events only; no effect on physics) */
  moments: { lastSecond: 0.3, nearMiss: 0.85, nearMissCooldown: 6, recklessSprint: 2.6 },

  tantrum: { duration: 3.2, swingEvery: 0.45, impulse: 9, gripHit: 0.22, rageAfter: 60 },

  cookies: { chairRadius: 1.3, playerRadius: 0.8, rage: -8 },

  stars: { threeStarTime: 115 },
} as const;

export type HandleId = (typeof TUNING.chair.handles)[number]['id'];
