import { NEIGHBORHOOD, NEIGHBORHOOD_BOXES, NEIGHBORHOOD_CHECKPOINTS, NEIGHBORHOOD_COOKIES, NEIGHBORHOOD_ROADS } from './Neighborhood';

/**
 * Grandma's house and the trip across the neighborhood to bingo.
 * The course runs along -Z. All box sizes are half-extents. Pure data:
 * the Simulation builds colliders from it, the Renderer builds placeholder meshes from it.
 */
export type BoxKind = 'floor' | 'wall' | 'sofa' | 'shelf' | 'hurdle' | 'decor' | 'rug' | 'ramp' | 'counter' | 'puddle'
  | 'grass' | 'paving' | 'fence' | 'boundary' | 'planter' | 'stall';

export interface StaticBox {
  name: string;
  kind: BoxKind;
  pos: [number, number, number];
  half: [number, number, number];
  color: number;
  collide?: boolean; // default true
  rotX?: number; // radians, for ramps
}

export interface CheckpointDef {
  z: number; // reached when the chair centre passes this line (moving -Z)
  spawn: { x: number; z: number };
  name: string;
}

/** Kinematic hazards. Their pose is a pure function of time (see maps/Movers.ts). */
export type MoverMotion =
  | { type: 'sweepX'; z: number; y: number; amp: number; omega: number; phase?: number }
  | { type: 'traffic'; z: number; y: number; length: number; speed: number; direction: -1 | 1; phase: number }
  | { type: 'door'; z: number; y: number; side: -1 | 1; closedX: number; openX: number; period: number; phase?: number }
  | { type: 'pendulum'; pivot: [number, number, number]; length: number; amp: number; omega: number }
  /** drives along the road (Z) from zStart to zEnd, then waits hidden underground; loop = visible + hidden metres */
  /** sink: metres at each end where it drives down into / up out of an underpass */
  | { type: 'lane'; x: number; y: number; zStart: number; zEnd: number; speed: number; loop: number; phase: number; sink: number };

export interface MoverDef {
  name: string;
  model: 'truck' | 'door' | 'lamp' | 'ball' | 'car' | 'lorry' | 'bike';
  shape: { box: [number, number, number] } | { ball: number };
  motion: MoverMotion;
  knock: boolean; // knocks players over on contact
  color: number;
}

export interface ZoneDef {
  x0: number;
  x1: number;
  z0: number; // z0 > z1
  z1: number;
}

export const ROOM = { halfWidth: 6, zStart: 4, zEnd: -74 };

const WALL = 0xf6d6e0;
const KITCHEN_WALL = 0xd9f0e6;
const HALL_WALL = 0xfff0c2;

export const GRANDMA_HOUSE = {
  name: 'Road to Bingo',
  start: { x: 0, z: 0 },
  livingRoom: {
    steadyStartZ: -2.2,
    truckApproachZ: -14,
    truckClearZ: -21,
    runner: [[0, 2], [0, -4], [3.4, -6.2], [3.4, -10], [-3.4, -11.5], [-3.4, -15.2], [0, -15.8]] as [number, number][],
  },
  checkpoints: [
    { z: -24, spawn: { x: 0, z: -25.2 }, name: 'Kitchen' },
    { z: -46, spawn: { x: 0, z: -47.5 }, name: 'Hallway' },
    ...NEIGHBORHOOD_CHECKPOINTS,
  ] as CheckpointDef[],
  roads: NEIGHBORHOOD_ROADS,
  finishZ: NEIGHBORHOOD.finishZ,
  hurdles: [-67] as number[],
  slippery: [{ x0: -3.2, x1: 3.2, z0: -31, z1: -35.5 }] as ZoneDef[],
  cookies: [
    { x: 3.4, z: -10.5 },
    { x: -3.4, z: -15.5 },
    { x: 0, z: -22 },
    { x: 0, z: -33.2 },
    { x: 2.5, z: -42.5 },
    { x: 0, z: -54.7 },
    { x: -2, z: -63.5 },
    { x: 0, z: -69.5 },
    ...NEIGHBORHOOD_COOKIES,
  ],
  movers: [
    {
      name: 'truck',
      model: 'truck',
      shape: { box: [0.9, 0.45, 0.6] },
      motion: { type: 'sweepX', z: -19, y: 0.45, amp: 4.2, omega: 0.9 },
      knock: true,
      color: 0xffcf3a,
    },
    {
      name: 'doorL',
      model: 'door',
      shape: { box: [0.85, 1.25, 0.08] },
      motion: { type: 'door', z: -28, y: 1.25, side: -1, closedX: -0.82, openX: -2.6, period: 5.5 },
      knock: false,
      color: 0x7fc8f8,
    },
    {
      name: 'doorR',
      model: 'door',
      shape: { box: [0.85, 1.25, 0.08] },
      motion: { type: 'door', z: -28, y: 1.25, side: 1, closedX: 0.82, openX: 2.6, period: 5.5 },
      knock: false,
      color: 0x7fc8f8,
    },
    {
      name: 'lamp',
      model: 'lamp',
      shape: { ball: 0.38 },
      motion: { type: 'pendulum', pivot: [0, 3.3, -40.5], length: 1.95, amp: 1.0, omega: 1.6 },
      knock: true,
      color: 0xffe28a,
    },
    {
      name: 'ballA',
      model: 'ball',
      shape: { ball: 0.45 },
      motion: { type: 'sweepX', z: -61.5, y: 0.45, amp: 4.8, omega: 1.3 },
      knock: true,
      color: 0xff6b6b,
    },
    {
      name: 'ballB',
      model: 'ball',
      shape: { ball: 0.45 },
      motion: { type: 'sweepX', z: -63, y: 0.45, amp: 4.8, omega: 1.3, phase: Math.PI },
      knock: true,
      color: 0x4dabf7,
    },
    ...NEIGHBORHOOD_ROADS.flatMap((road) => road.cars),
  ] as MoverDef[],
  boxes: [
    { name: 'floor', kind: 'floor', pos: [0, -0.5, -35], half: [7, 0.5, 39], color: 0xe9c89b },
    // outer walls (three colour bands = three rooms)
    { name: 'wallL1', kind: 'wall', pos: [-6.25, 1.5, -12], half: [0.25, 1.5, 16.5], color: WALL },
    { name: 'wallR1', kind: 'wall', pos: [6.25, 1.5, -12], half: [0.25, 1.5, 16.5], color: WALL },
    { name: 'wallL2', kind: 'wall', pos: [-6.25, 1.5, -38], half: [0.25, 1.5, 9.5], color: KITCHEN_WALL },
    { name: 'wallR2', kind: 'wall', pos: [6.25, 1.5, -38], half: [0.25, 1.5, 9.5], color: KITCHEN_WALL },
    { name: 'wallL3', kind: 'wall', pos: [-6.25, 1.5, -61], half: [0.25, 1.5, 13.5], color: HALL_WALL },
    { name: 'wallR3', kind: 'wall', pos: [6.25, 1.5, -61], half: [0.25, 1.5, 13.5], color: HALL_WALL },
    { name: 'wallBack', kind: 'wall', pos: [0, 1.5, 4.25], half: [6.5, 1.5, 0.25], color: WALL },
    { name: 'porch wall left', kind: 'wall', pos: [-4.4, 1.5, -74], half: [1.6, 1.5, 0.23], color: HALL_WALL },
    { name: 'porch wall right', kind: 'wall', pos: [4.4, 1.5, -74], half: [1.6, 1.5, 0.23], color: HALL_WALL },

    // ── Living room ──
    { name: 'sofa', kind: 'sofa', pos: [-2.7, 0.45, -8], half: [3.3, 0.45, 0.6], color: 0x6bbf9a },
    { name: 'shelf', kind: 'shelf', pos: [2.7, 0.7, -13.5], half: [3.3, 0.7, 0.4], color: 0x9c6b45 },

    // ── Kitchen: partition wall with automatic sliding doors ──
    { name: 'partL', kind: 'wall', pos: [-3.8, 1.5, -28], half: [2.2, 1.5, 0.15], color: KITCHEN_WALL },
    { name: 'partR', kind: 'wall', pos: [3.8, 1.5, -28], half: [2.2, 1.5, 0.15], color: KITCHEN_WALL },
    { name: 'counterL', kind: 'counter', pos: [-5.2, 0.5, -38], half: [0.8, 0.5, 4], color: 0xf2f2f2 },
    { name: 'counterR', kind: 'counter', pos: [5.2, 0.5, -42], half: [0.8, 0.5, 3], color: 0xf2f2f2 },
    { name: 'milk', kind: 'puddle', pos: [0, 0.006, -33.25], half: [3.2, 0.006, 2.25], color: 0xffffff, collide: false },

    // ── Hallway: doorstep landing (ramp up, platform, ramp down) and basket hurdle ──
    { name: 'partHall', kind: 'wall', pos: [-4.6, 1.5, -48.5], half: [1.4, 1.5, 0.15], color: HALL_WALL },
    { name: 'partHall2', kind: 'wall', pos: [4.6, 1.5, -48.5], half: [1.4, 1.5, 0.15], color: HALL_WALL },
    { name: 'rampUp', kind: 'ramp', pos: [0, -0.02, -52.25], half: [3.5, 0.2, 1.3], color: 0xb07a4a, rotX: 0.14 },
    { name: 'landing', kind: 'ramp', pos: [0, 0.16, -54.75], half: [3.5, 0.2, 1.3], color: 0xc48b55 },
    { name: 'rampDown', kind: 'ramp', pos: [0, -0.02, -57.25], half: [3.5, 0.2, 1.3], color: 0xb07a4a, rotX: -0.14 },
    { name: 'baskets', kind: 'hurdle', pos: [0, 0.2, -67], half: [6, 0.2, 0.25], color: 0xd98c3a },

    // decorative, non-colliding
    { name: 'rug2', kind: 'rug', pos: [0, 0.005, -45], half: [3, 0.005, 1.6], color: 0x4a74c4, collide: false },
    { name: 'rug3', kind: 'rug', pos: [0, 0.005, -72], half: [3, 0.005, 1.8], color: 0x5fb35f, collide: false },
    ...NEIGHBORHOOD_BOXES,
  ] as StaticBox[],
};

export type LevelDef = typeof GRANDMA_HOUSE;
