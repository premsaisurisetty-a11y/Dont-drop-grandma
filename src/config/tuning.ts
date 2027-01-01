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
    beltLag: 0.5, // s a bot needs to feel that it is on another belt than the leader
    toyDodge: 1.1, // …where a toy truck or a ball will be within this (s)
    hammerDodge: 0.9, // standing where a foam hammer comes round within this (s) while the leader waits: back off
    braceChance: 0.75, // …of bracing before a water jet hits
    gateGap: 0.35, // m bots stop short of a closed gate
    grabDelay: 0.35,
    jumpProbe: 0.85,
    mimicJumpLag: 0.08,
    releaseAfterAlone: 0.5,
    lookForWay: 0.6, // empty-handed, pushing and getting nowhere for this long (s): look for a way round
    regroup: 0.3, // both at the same end or side: change to the opposite corner after this long (s)
    stabiliseChance: 0.6,
  },

  knock: { speed: 5.5, up: 3.5, stun: 0.55, gripLoss: 0.45 },

  wig: { impactSpeed: 2.4, lifetime: 18, launch: 3.5, pickup: 0.9, rescueRage: -15, lostRage: 10 },

  /**
   * Endless machines (src/maps/Machines.ts): foam hammers, conveyor belts, water cannons. Sizes are shared
   * with the Blender models; speeds are on Normal and scaled by DIFFICULTIES.machines / .belts.
   */
  machines: {
    hammer: {
      reach: 3.4, // hub to the middle of the head
      headRadius: 0.5,
      headHalf: 0.8, // half length of the head, along its swing
      height: 1, // middle of the head above the ground
      handleRadius: 0.13,
      hubRadius: 0.62,
      hubX: 3.6, // hub this far from the middle of the path
      omega: 0.9, // rad/s, one head
      omegaDouble: 0.58,
      omegaPair: 0.9,
      swing: { pivotY: 4.3, length: 3.3, amp: 1.2, omega: 0.7 },
      levelGain: 0.12, // this much faster at full depth
      nearMiss: 0.8, // m
    },
    belt: {
      speed: 1.9,
      sideSpeed: 1.6,
      splitSpeed: 1.6,
      reversePeriod: 9, // s there and back
      reverseEase: 0.9, // s to turn round
      warn: 3, // s of warning before it turns: "3, 2, 1"
      blend: 7, // 1/s: how quickly feet pick the belt's speed up and lose it
      chairDrag: 6, // 1/s: a chair standing on the belt rides along…
      chairDragMax: 5, // …but is never pulled harder than this (m/s²)
      shear: 0.8, // carriers on belts this much apart (m/s) are being pulled apart
    },
    water: {
      idle: 1.5,
      pressure: 1.4,
      spray: 1.3,
      recovery: 0.6,
      sweepSpray: 2.1,
      burst: 0.8,
      sweepAngle: 0.45, // rad either side
      hydrantX: 4.3,
      height: 1.05,
      reach: 8.2,
      radius: 0.4,
      wetAccel: 3.6, // traction on wet ground (dry 10, spilled milk 1.3)
      wetFor: 2.4, // s after the jet stops
      wetHalf: 0.95, // half width of the wet strip (m)
    },
    /** the generator promises a gap for the whole team at this speed, starting from rest */
    crossing: { speed: 3.1, start: [0.1, 0.5], margin: 0.15, maxWait: 9 },
  },

  /**
   * How hard the Endless machines hit. Nothing here changes where a machine stands or when it moves, so the course and
   * its safe moments stay the same whatever these say. Evidence: docs/GAME_DESIGN.md ("Impact").
   * Other sets to compare with are in src/dev/ImpactPresets.ts (development only).
   */
  impact: {
    /** the show that goes with a hit: stars, splashes, stumbles, Grandma's jolt, the extra big words. 0 = none of the new ones */
    flair: 1,
    /** everything below that pushes, drains or tips is multiplied by this */
    scale: { easy: 0.7, normal: 1, hard: 1.25 },
    /** four people hold a chair far stiller than two: what reaches the chair grows by this for every carrier over two */
    crew: 0.9,
    /** degrees of tilt: up to `full` the chair feels all of a push, from `none` on nothing */
    edge: { full: 20, none: 44 },
    /** around a machine, the only bot changes corners when you grab a handle on its own side: two on one side can't be held level by anybody */
    regroup: true,
    /** after a hard hit or a save, and while she is slipping, machines only push this much, so one mishap can't become three */
    /** …and while no human has a hand on the poles because a machine knocked them off, the catch window runs at this speed */
    mercy: { seconds: 1.6, share: 0.4, clock: 0.35 },
    hammer: {
      /** a hit's strength, 0..1: how squarely it lands, and (this share of it) how fast it closes in on you */
      closing: 0.5,
      light: { speed: 1.4, gripLoss: 0.08, stumble: 0, jolt: 3, slide: 0.14 }, // a wobble
      medium: { from: 0.25, speed: 4.3, gripLoss: 0.24, stumble: 0.55, jolt: 10, slide: 0.52 }, // shoved aside, still holding on
      direct: { from: 0.54, speed: 6.2, up: 3.8, stun: 0.6, gripLoss: 0.42, stumble: 0.6, jolt: 10, slide: 0.62 }, // off their feet
      // (jolt: how hard the blow rocks the chair through the carrier's arms; slide: how far Grandma slips on her seat, 1 = about to fall)
      again: 2.4, // s before the same hammer counts against the same carrier again: one swing, one hit
      foam: { stiffness: 6500, maxForce: 1500 }, // what the chair feels: soft, and never more than this (N)
      chest: 0.6, // …and she gets it at least this far above the poles
      chairSlip: 0.58,
    },
    belt: {
      dip: 380, // N: a carrier whose feet are pulled back lets their end sag this much per m/s, compared with the others
      /** a belt also drags at the chair through the carriers' arms: it leans the belt's way and rocks (N·m per m/s) */
      lurch: 90,
      lurchSteady: 0.35, // share of it left while somebody steadies
      tear: 0.55, // carriers on belts that run against each other: Grandma slides this much per second for every m/s above belt.shear…
      digIn: 0.25, // in an emergency, whoever steadies digs their heels in: the belt carries them only this much
      tearSteady: 0.4, // …and this share of it while somebody steadies
    },
    water: {
      push: 26, // m/s² on a carrier
      pushMax: 4.8, // …up to this speed (m/s)
      gripDrain: 1.1, // per second
      brace: 0.38, // share of push and drain left while steadying
      braceChair: 0.3, // …and of the push on Grandma's chair when everybody steadies
      braceTogether: true, // …half the team steadying gives half of that
      chairForce: 1950, // N on Grandma and the chair
      chairHeight: 0.75, // above the poles: she gets it in the chest
      slip: 2.1, // Grandma slides this much per second on a wet seat (steadying more than halves it)
      stumble: 0.4, // s of stumbling when the jet catches somebody who wasn't steadying
    },
  },
  /**
   * The toy truck and the beach balls of Endless (src/sim/ToyForces.ts). Story has its own, which are not touched by this.
   * Evidence: docs/GAME_DESIGN.md ("Toy truck and beach balls"). The version before is in src/dev/ToyPresets.ts (development only).
   */
  toys: {
    /** hits are single thumps of a limited size; false = moving walls, as they were (development only) */
    bounded: true,
    /** lanes, arrows and tips */
    cues: true,
    /** bots step back from a toy that is coming, and change corners when they are on your side */
    helpfulBots: true,
    /** how fast they go. Endless is wider than the house, so at pace 1 they are twice as fast as in Story */
    // Chosen so that there is always a moment to walk past from the line on Easy and Normal, and to run past on Hard (tests/unit/toys.test.ts)
    pace: { truck: { easy: 0.72, normal: 0.85, hard: 1 }, ball: { easy: 0.6, normal: 0.7, hard: 0.88 } },
    /** everything a hit does is multiplied by this */
    scale: { easy: 0.7, normal: 1, hard: 1.2 },
    /** s after a proper hit in which toys only brush past */
    calm: { easy: 3.6, normal: 3.2, hard: 2.4 },
    calmShare: 0.4,
    leastGrip: 0.12, // a shove alone never opens a hand
    /** four people hold a chair stiller than two: a thump grows by this for every carrier over two (never over maxImpulse) */
    crew: 1.1,
    edge: { full: 20, none: 44 }, // degrees of tilt between which a thump fades to nothing
    height: 0.8, // m above the poles
    throughArms: 0.6, // share of a thump that reaches the chair through the arms of the carrier who was hit
    lineGap: 0.55, // the line to wait at, this far in front of the lane (m)
    // impulse in N·s: chair and Grandma weigh 45 kg, so 90 N·s is 2 m/s. slide: how far she slips on her seat, 1 = about to fall
    truck: {
      fullSpeed: 7, // m/s closing speed that counts as a full hit
      light: { speed: 1.3, up: 0, stun: 0, stumble: 0, gripLoss: 0.06, impulse: 30, slide: 0.12 }, // a wobble
      medium: { from: 0.32, speed: 3.6, up: 0, stun: 0, stumble: 0.55, gripLoss: 0.2, impulse: 100, slide: 0.45 }, // shoved aside, still holding on
      direct: { from: 0.66, speed: 5.4, up: 3.4, stun: 0.5, stumble: 0.6, gripLoss: 0.3, impulse: 175, slide: 0.8 }, // off their feet
      maxImpulse: 420,
    },
    ball: {
      fullSpeed: 9.5,
      light: { speed: 0.9, up: 0, stun: 0, stumble: 0, gripLoss: 0.04, impulse: 20, slide: 0.08 },
      medium: { from: 0.35, speed: 2.2, up: 0, stun: 0, stumble: 0.3, gripLoss: 0.12, impulse: 60, slide: 0.3 },
      direct: { from: 0.7, speed: 3, up: 0, stun: 0, stumble: 0.55, gripLoss: 0.18, impulse: 95, slide: 0.46 }, // light and bouncy: nobody is knocked over
      maxImpulse: 230,
    },
  },

  /**
   * Endless platforms (src/maps/Platforms.ts, src/sim/PlatformForces.ts): seesaws, trampolines, moving bridges. Sizes are shared
   * with the Blender models. Evidence: docs/GAME_DESIGN.md ("Platforms"). World gravity is the same everywhere.
   */
  platforms: {
    thick: 0.2, // of every slab people stand on (m)
    guard: 2.6, // m above rails and padding up to which the chair, and only the chair, is kept in: it can't end up astride them
    /** how much a platform unsettles the chair, by difficulty (never whether it can be crossed) */
    scale: { easy: 0.7, normal: 1, hard: 1.25 },
    crew: { seesaw: 0.7, tramp: 0.4, ferry: 1.5 }, // more arms hold her stiffer: what reaches the chair grows by this for every carrier over two
    edge: { full: 20, none: 42 }, // degrees of tilt between which the shaking fades out: a platform tips her, it does not throw her over
    /** …and by kind: the first one of each family is kinder, the last ones are not (1 for the rest) */
    wild: { seesaw: 0.6, tramp: 0.7, bridge: 0.6, trampBig: 1.5, trampAngled: 1.5, trampDouble: 1.4 },
    seesaw: {
      halfWidth: 2,
      kerb: 0.24, // m: soft edge along both sides
      lip: 0.02, // m between the low end and the ground at full tilt
      max: 0.16, // rad (9°): well under the 15° at which Grandma starts to slide
      maxLong: 0.125,
      maxShort: 0.165,
      rest: 0.88, // share of the full tilt it settles at with nobody on it, the near end down
      past: 0.8, // m past the middle: the best place to wait for it to tip
      push: 3.4, // rad/s² with the whole team's weight at one end
      share: 0.6, // of a carrier's weight that acts through the chair they hold
      damp: 2.4, // 1/s
      spring: 0.55, // 1/s²: back to rest, only felt when it is (nearly) empty
      maxSpeed: 0.5, // rad/s
      buffer: 0.03, // rad before the end of its travel in which it is braked
      /** she swings along when the plank tips: N·m on the chair for each rad/s (arms hold it ten times stiffer lengthways than she balances) */
      kick: 2700,
      kickSide: 1500,
      kickSteady: 0.45, // share of it left when everybody steadies
      side: { hx: 2.4, hz: 3.1, ramp: 3.3, height: 0.55, max: 0.17, push: 3.4, damp: 2.6, spring: 3.6, slide: 1.2 },
    },
    tramp: {
      height: 0.42,
      ramp: 2.1,
      rampShort: 2,
      half: 2.4,
      halfBig: 3,
      aside: 1.9, // the angled one throws you from this far on one side to this far on the other (m)
      pad: 0.14,
      sink: 0.32, // m the bed goes down when it is fully pressed
      settle: 0.2, // …this share of it under people who only stand there
      charge: 1.15, // s of warning before it throws
      chargeBig: 1,
      chargeAgain: 0.7,
      up: 9.6, // m/s
      upBig: 11.4,
      upShort: 8.8,
      maxAcross: 8.6, // m/s
      centre: 1.1, // m/s at most: the pressed bed rolls everybody to its middle
      walk: 0.35, // share of walking speed left while it is being pressed
      release: 0.14, // s for the bed to spring back
      steer: 0.8, // m/s the team can steer in the air
      wait: 5, // s it waits for a teammate who is not holding on
      again: 0.8, // s it has to be empty before it can throw again
      cushion: { end: 2.4, brake: 52, early: 0.12 }, // m/s when feet touch down, m/s² of braking before it
      /** turning the chair gets at take-off (rad/s), and how much of it for being off the middle; steadying cuts it */
      spin: 5,
      spinOff: 3.6,
      steady: 0.4,
      upright: 0.42, // in the air arms are less use: share of the self-levelling left…
      arms: 0.1, // …and of the grip that keeps the chair level with the hands
      slide: 0.5, // how far Grandma slides on a landing that is 25° askew
    },
    ferry: {
      hx: 2.2,
      hz: 2.5,
      top: 0.02,
      gap: 0.05,
      aside: 3.9,
      asideTwo: 2.6,
      lift: 1.2,
      slope: 0.2, // rad of the way down from the lift
      straight: 4.4, // s
      sideways: 5,
      sidewaysTwo: 4.8,
      up: 3.4,
      call: 20, // m before the bank at which it sets off to fetch you
      hurry: 1.4, // the empty deck comes this much faster than it carries
      settle: 0.45, // s everybody has to be aboard…
      bell: 1.1, // …before the bell, and the s from the bell to leaving
      pause: 0.8, // s at a stop half way
      wait: 6, // s it waits for a teammate who is not holding on
      inside: 0.3, // m from the edge that counts as aboard
      rail: 0.45, // half height of the rails
      gate: 0.45, // height of the gates
      /** N·m on the chair for each m/s² the deck speeds up or brakes, lengthways and sideways */
      lean: 320,
      leanSide: 85,
      leanSteady: 0.4,
    },
    pond: { bottom: -1.3, splash: -0.35, back: 0.9, lock: 0.8 }, // m, m, s until a wet carrier is back beside the chair, s before they can grab
  },

  /** stumbling: still on your feet and holding on, but the legs do half of what you ask */
  stumble: { speed: 0.55, accel: 0.5 },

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
