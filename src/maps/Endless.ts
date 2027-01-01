import { toyZone, type ToyZone } from './Toys';
import type { CheckpointDef, MoverDef, StaticBox, ZoneDef } from './GrandmaHouse';
import { CROSSWALK_HALF_WIDTH, type Road } from './Neighborhood';
import { DIFFICULTIES } from '../config/difficulty';
import { TUNING as T } from '../config/tuning';
import type { TutorialMarks } from '../sim/Tutorial';
import { PLATFORMS, PLATFORM_KINDS, buildPlatform, isPlatform, type PlatformDef, type PlatformKind, type PlatformZone, type Pond } from './Platforms';
import { MACHINES, MACHINE_KINDS, buildMachine, isMachine, type MachineKind, type MachineSet, type MachineZone } from './Machines';

/**
 * ENDLESS MODE — a procedurally generated route that never ends.
 *
 * The route is cut into 24 m chunks along -Z. `generateChunk(seed, index)` is a pure function,
 * so the host and every co-op client build the identical world from the same seed, and the
 * simulation only keeps a few chunks around the chair loaded at any time.
 *
 * Each chunk = ground + fences + a checkpoint at its start + 1–2 obstacle templates
 * picked from a pool that reuses the game's existing mechanics. Later chunks get more
 * (and faster) obstacles.
 */
export const CHUNK_LEN = 24;
export const ENDLESS_START_Z = 6; // chunk 0 begins here; the chair starts at z = 0
export const ENDLESS_HALF = 9; // half width of the walkable corridor
export const LOOK_AHEAD = 3; // chunks kept loaded in front of the chair
export const LOOK_BEHIND = 1;
export const ENDLESS_LIVES = 3; // drops allowed before the run is over

export type TemplateKind = 'hurdle' | 'truck' | 'balls' | 'lamp' | 'milk' | 'doors' | 'ramp' | 'road' | 'slalom' | MachineKind | PlatformKind;

export type WaitRule =
  | { kind: 'sweep'; mover: string; min: number } // a sweeping hazard is far away and moving further
  | { kind: 'band'; mover: string; min: number; max: number } // hazard just left the centre band
  | { kind: 'doors'; mover: string; period: number; phase: number }
  | { kind: 'road'; road: string }
  | { kind: 'toys'; zone: string } // toy truck and balls: the same promise
  | { kind: 'machine'; zone: string } // hammers and water cannons: the whole team would get through untouched
  | { kind: 'platform'; platform: string; until: 'tip' | 'board' | 'arrive' | 'bounce' }; // seesaws, trampolines and moving bridges

/** A point on the suggested line through the chunk (used by the autopilot and tests). */
export interface PathPoint {
  x: number;
  z: number;
  wait?: WaitRule;
  sprint?: number;
  /** no need to step on it exactly: beyond it counts */
  past?: boolean;
}

export interface ChunkDef {
  index: number;
  z0: number; // start (larger z)
  z1: number; // end
  theme: Theme;
  level: number; // 0..1 difficulty ramp
  templates: TemplateKind[];
  boxes: StaticBox[];
  movers: MoverDef[];
  cookies: { x: number; z: number; id: number }[];
  hurdles: number[];
  slippery: ZoneDef[];
  roads: Road[];
  machines: MachineSet & { zones: MachineZone[] };
  toys: ToyZone[];
  platforms: { defs: PlatformDef[]; ponds: Pond[]; zones: PlatformZone[] };
  checkpoint: CheckpointDef | null;
  path: PathPoint[];
  decor: { x: number; z: number; kind: 'tree' | 'bush' | 'lamp-post'; scale: number }[];
}

export interface Theme {
  name: string;
  ground: number;
  path: number;
  fence: number;
}

export const THEMES: Theme[] = [
  { name: 'Garden Lane', ground: 0x86b46f, path: 0xe4bd90, fence: 0xc49665 },
  { name: 'Maple Street', ground: 0x7fa66b, path: 0xd6c3a5, fence: 0xb07a4a },
  { name: 'Pocket Park', ground: 0x6fae6a, path: 0xe8c69d, fence: 0x9c6b45 },
  { name: 'Market Lane', ground: 0x9aa86f, path: 0xd9b69a, fence: 0x9a557e },
  { name: 'Seaside Walk', ground: 0xd9c48f, path: 0xf2e3c2, fence: 0x5f9fb3 },
];

/** Seeded PRNG (mulberry32), one stream per (seed, chunk). */
export function chunkRng(seed: number, index: number): () => number {
  let a = (seed ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const chunkStart = (index: number) => ENDLESS_START_Z - index * CHUNK_LEN;
export const chunkAt = (z: number) => Math.max(0, Math.floor((ENDLESS_START_Z - z) / CHUNK_LEN));
export const distanceAt = (z: number) => Math.max(0, -z);

/** Distances (m) worth celebrating: 100, 250, 500, 750, 1000, then every 500. */
const MILESTONES = [100, 250, 500, 750, 1000];
export function nextMilestone(distance: number): number {
  return MILESTONES.find((m) => m > distance) ?? (Math.floor(distance / 500) + 1) * 500;
}

/** A spill straight before a timed hazard leaves the rear carriers with no grip on the ground exactly
 * when they must start or stop, so these never follow one another inside a chunk. */
const NEVER_AFTER: Partial<Record<TemplateKind, TemplateKind[]>> = { milk: ['truck', 'balls', 'doors', 'road'] };

/**
 * Traffic timing for one road (seconds on the Normal clock). Both lanes share one period, so the
 * pattern repeats and a gap long enough to cross comes round every period, on every difficulty.
 */
export function roadTiming(cars: { speed: number; half: number }[], offset: number): { period: number; blocked: number } {
  const w = cars.map((c) => (2 * (CROSSWALK_HALF_WIDTH + c.half)) / c.speed);
  const blocked = Math.max(w[0]!, offset + w[1]!);
  const hard = DIFFICULTIES.hard.traffic;
  const need = hard * (T.traffic.crossingSeconds + T.traffic.gapMargin) + blocked;
  return { period: Math.max(need, ...cars.map((c) => MIN_LANE_LENGTH / c.speed)), blocked };
}
/** vehicles wrap round out of sight, so a lane is never shorter than this (m) */
const MIN_LANE_LENGTH = 46;

/** Length (m, along the route) each template needs, approach space included. */
export const TEMPLATE_LEN: Record<TemplateKind, number> = {
  hurdle: 5,
  truck: 9,
  balls: 9.5,
  lamp: 7,
  milk: 7,
  doors: 9.5,
  ramp: 9,
  road: 11.5,
  slalom: 12,
  ...(Object.fromEntries(MACHINE_KINDS.map((k) => [k, MACHINES[k].length])) as Record<MachineKind, number>),
  ...(Object.fromEntries(PLATFORM_KINDS.map((k) => [k, PLATFORMS[k].length])) as Record<PlatformKind, number>),
};

const REGION_TOP = 5; // keep the first 5 m of a chunk clear for the checkpoint respawn
const REGION_LEN = CHUNK_LEN - REGION_TOP - 0.5;

interface Built {
  boxes: StaticBox[];
  movers: MoverDef[];
  hurdles: number[];
  slippery: ZoneDef[];
  roads: Road[];
  path: PathPoint[];
  cookie: { x: number; z: number } | null;
  machine?: MachineSet & { zone: MachineZone };
  toys?: ToyZone | null;
  platform?: { defs: PlatformDef[]; ponds: Pond[]; zone: PlatformZone };
}

/** One obstacle template, laid out from `zt` (its top edge) downwards. */
function buildTemplate(kind: TemplateKind, zt: number, id: string, level: number, rng: () => number): Built {
  if (isMachine(kind)) {
    const m = buildMachine(kind, zt, id, level, rng);
    return { boxes: m.boxes, movers: [], hurdles: [], slippery: [], roads: [], path: m.path, cookie: m.cookie, machine: m };
  }
  if (isPlatform(kind)) {
    const p = buildPlatform(kind, zt, id, rng);
    return { boxes: p.boxes, movers: [], hurdles: [], slippery: [], roads: [], path: p.path, cookie: p.cookie, platform: p };
  }
  const out: Built = { boxes: [], movers: [], hurdles: [], slippery: [], roads: [], path: [], cookie: null };
  const side = rng() < 0.5 ? -1 : 1;
  switch (kind) {
    case 'hurdle': {
      const z = zt - 2.5;
      out.boxes.push({ name: `${id} baskets`, kind: 'hurdle', pos: [0, 0.2, z], half: [ENDLESS_HALF, 0.2, 0.25], color: 0xd98c3a });
      out.hurdles.push(z);
      out.path.push({ x: 0, z: zt - 0.3 }, { x: 0, z: zt - 5 });
      out.cookie = { x: side * 2.5, z: zt - 4.6 };
      break;
    }
    case 'truck': {
      const z = zt - 4.5;
      out.movers.push({
        name: `${id} truck`,
        model: 'truck',
        shape: { box: [0.9, 0.45, 0.6] },
        motion: { type: 'sweepX', z, y: 0.45, amp: 7.2, omega: 0.9 * (1 + 0.3 * level), phase: rng() * Math.PI * 2 },
        knock: true,
        color: 0xffcf3a,
        toy: 'truck',
      });
      out.toys = toyZone(id, out.movers);
      out.path.push({ x: 0, z: out.toys!.wait, wait: { kind: 'toys', zone: id }, sprint: 2.2 }, { x: 0, z: zt - 9 });
      break;
    }
    case 'balls': {
      const omega = 1.3 * (1 + 0.15 * level);
      const phase = rng() * Math.PI * 2;
      for (const [n, dz, ph, color] of [
        ['A', -3.75, 0, 0xff6b6b],
        ['B', -5.25, Math.PI, 0x4dabf7],
      ] as const)
        out.movers.push({
          name: `${id} ball${n}`,
          model: 'ball',
          shape: { ball: 0.45 },
          motion: { type: 'sweepX', z: zt + dz, y: 0.45, amp: 7.8, omega, phase: phase + ph },
          knock: true,
          color,
          toy: 'ball',
        });
      out.toys = toyZone(id, out.movers);
      out.path.push({ x: 0, z: out.toys!.wait, wait: { kind: 'toys', zone: id }, sprint: 1.8 }, { x: 0, z: zt - 9.5 });
      break;
    }
    case 'lamp': {
      const z = zt - 3.5;
      out.movers.push({
        name: `${id} lamp`,
        model: 'lamp',
        shape: { ball: 0.38 },
        motion: { type: 'pendulum', pivot: [0, 3.3, z], length: 1.95, amp: 1.0, omega: 1.6 * (1 + 0.25 * level) },
        knock: true,
        color: 0xffe28a,
      });
      // a frame to hang it from
      for (const s of [-1, 1]) out.boxes.push({ name: `${id} lamp post ${s}`, kind: 'decor', pos: [s * 4.6, 1.75, z], half: [0.08, 1.75, 0.08], color: 0x5a4a3a, collide: false });
      out.boxes.push({ name: `${id} lamp beam`, kind: 'decor', pos: [0, 3.45, z], half: [4.7, 0.07, 0.07], color: 0x5a4a3a, collide: false });
      out.path.push({ x: side * 3.5, z: zt - 0.2 }, { x: side * 3.5, z: zt - 7 });
      out.cookie = { x: -side * 3.5, z };
      break;
    }
    case 'milk': {
      const half = 3 + level * 2;
      out.slippery.push({ x0: -half, x1: half, z0: zt - 0.5, z1: zt - 6.5 });
      out.boxes.push({ name: `${id} milk`, kind: 'puddle', pos: [0, 0.006, zt - 3.5], half: [half, 0.006, 3], color: 0xffffff, collide: false });
      out.path.push({ x: 0, z: zt - 0.2 }, { x: 0, z: zt - 7 });
      out.cookie = { x: 0, z: zt - 3.5 };
      break;
    }
    case 'doors': {
      const z = zt - 4.5;
      const period = 5.5;
      const phase = rng() * period;
      for (const s of [-1, 1] as const) {
        out.boxes.push({ name: `${id} gate wall ${s}`, kind: 'wall', pos: [s * 5.3, 1.25, z], half: [3.7, 1.25, 0.15], color: 0xd9f0e6 });
        out.movers.push({
          name: `${id} door${s < 0 ? 'L' : 'R'}`,
          model: 'door',
          shape: { box: [0.85, 1.25, 0.08] },
          motion: { type: 'door', z, y: 1.25, side: s, closedX: s * 0.82, openX: s * 2.6, period, phase },
          knock: false,
          color: 0x7fc8f8,
        });
      }
      out.path.push({ x: 0, z: zt - 0.2, wait: { kind: 'doors', mover: `${id} doorR`, period, phase }, sprint: 1.6 }, { x: 0, z: zt - 9.5 });
      break;
    }
    case 'ramp': {
      out.boxes.push(
        { name: `${id} ramp up`, kind: 'ramp', pos: [0, -0.02, zt - 2], half: [ENDLESS_HALF, 0.2, 1.3], color: 0xb07a4a, rotX: 0.14 },
        { name: `${id} landing`, kind: 'ramp', pos: [0, 0.16, zt - 4.5], half: [ENDLESS_HALF, 0.2, 1.3], color: 0xc48b55 },
        { name: `${id} ramp down`, kind: 'ramp', pos: [0, -0.02, zt - 7], half: [ENDLESS_HALF, 0.2, 1.3], color: 0xb07a4a, rotX: -0.14 },
      );
      out.path.push({ x: 0, z: zt - 0.2 }, { x: 0, z: zt - 9 });
      out.cookie = { x: side * 2.5, z: zt - 4.5 };
      break;
    }
    case 'road': {
      const z = zt - 5.75;
      const speed = 3.8 + 2 * level;
      const at = rng(); // where in the pattern the clock starts
      const name = `${id} road`;
      const lanes = ([1, -1] as const).map((direction) => {
        const v = pickVehicle(rng, level);
        return { ...v, direction, speed: speed * v.pace, half: v.length };
      });
      const offset = 0.2 + 0.6 * ((at * 7) % 1); // the second lane's vehicle follows the first by this (s)
      const { period } = roadTiming(lanes, offset);
      out.roads.push({
        name,
        z,
        cars: lanes.map((v, lane) => {
          const { direction } = v;
          const length = v.speed * period;
          const enter = length / 2 - (CROSSWALK_HALF_WIDTH + v.length); // travel at which it reaches the crossing
          const phase = (((enter - v.speed * (at * period + lane * offset)) % length) + length) % length;
          return {
            name: `${name} ${v.model} ${lane + 1}`,
            model: v.model,
            shape: { box: [v.length, v.height, v.width] as [number, number, number] },
            motion: { type: 'traffic' as const, z: z + direction * 1.58, y: v.height, length, direction, speed: v.speed, phase },
            knock: true,
            color: v.color,
          };
        }),
      });
      out.movers.push(...out.roads[0]!.cars);
      out.path.push({ x: 0, z: zt - 0.2, wait: { kind: 'road', road: name }, sprint: 2.4 }, { x: 0, z: zt - 11.5 });
      break;
    }
    case 'slalom': {
      // a stall from one side, a planter from the other: weave through
      out.boxes.push(
        { name: `${id} stall`, kind: 'stall', pos: [side * 4.2, 0.58, zt - 3], half: [4.8, 0.58, 0.6], color: 0x9a557e },
        { name: `${id} planter`, kind: 'planter', pos: [-side * 4.2, 0.4, zt - 8.5], half: [4.8, 0.4, 0.4], color: 0xc27855 },
      );
      out.path.push(
        { x: -side * 3.4, z: zt - 0.6 },
        { x: -side * 3.4, z: zt - 4.75 },
        { x: side * 3.4, z: zt - 6.25 },
        { x: side * 3.4, z: zt - 10.3 },
        { x: 0, z: zt - 12 },
      );
      out.cookie = { x: -side * 3.4, z: zt - 2.2 };
      break;
    }
  }
  return out;
}

const POOL: { kind: TemplateKind; from: number; weight: number }[] = [
  { kind: 'hurdle', from: 1, weight: 1 },
  { kind: 'slalom', from: 1, weight: 1.2 },
  { kind: 'truck', from: 2, weight: 1 },
  { kind: 'milk', from: 2, weight: 0.8 },
  { kind: 'ramp', from: 2, weight: 0.7 },
  { kind: 'lamp', from: 3, weight: 0.9 },
  { kind: 'balls', from: 4, weight: 0.9 },
  // Machines and platforms have three of every five sections to themselves; roads only come up in the rest. Traffic B: 3.5 per km
  // over 1,000 routes (docs/GAME_DESIGN.md, "Traffic"). Any change here changes every route: raise PROTOCOL_VERSION.
  { kind: 'road', from: 3, weight: 1.9 },
  { kind: 'doors', from: 5, weight: 0.8 },
];

/** Vehicle sizes are half extents (m): length along travel, height, width. */
const VEHICLES = [
  { model: 'car' as const, length: 1.72, height: 0.63, width: 0.85, pace: 1, colors: [0xb94c3e, 0x348b83, 0xe3a33b, 0x526ab5, 0x8e5bb5] },
  { model: 'lorry' as const, length: 2.6, height: 1.15, width: 1.05, pace: 0.78, colors: [0x2f6fb5, 0xd0453a, 0x3f8f4e, 0xe0a23a] },
  { model: 'bike' as const, length: 0.95, height: 0.6, width: 0.35, pace: 1.35, colors: [0xd23b3b, 0x222222, 0x2c66c9, 0xffffff] },
];

/** Cars most of the time, lorries and bikes more often as the run goes on. */
function pickVehicle(rng: () => number, level: number) {
  const r = rng();
  const v = r < 0.22 + 0.1 * level ? VEHICLES[1]! : r < 0.5 + 0.1 * level ? VEHICLES[2]! : VEHICLES[0]!;
  return { ...v, color: v.colors[Math.floor(rng() * v.colors.length)]! };
}

function pick(rng: () => number, index: number, maxLen: number, after: TemplateKind | null, alsoNever: TemplateKind[] = []): TemplateKind | null {
  const never = after ? [after, ...(NEVER_AFTER[after] ?? []), ...alsoNever] : alsoNever;
  const options = POOL.filter((p) => p.from <= index && TEMPLATE_LEN[p.kind] <= maxLen && !never.includes(p.kind));
  if (!options.length) return null;
  let r = rng() * options.reduce((a, o) => a + o.weight, 0);
  for (const o of options) if ((r -= o.weight) <= 0) return o.kind;
  return options[options.length - 1]!.kind;
}

/**
 * Where machines go. From chunk 5 (about 100 m) the route is planned in blocks of six chunks with two or three
 * machine chunks in each, never side by side, so there is always an ordinary stretch to recover on. They have
 * their own random stream: the rest of the route is the same as it was without them.
 */
const FIRST_MACHINE_CHUNK = 5;
const BLOCK = 6;
const MACHINE_SALT = 0x6d616368;
const PATTERNS = [[0, 2, 4], [1, 3], [0, 3], [1, 4], [2, 4], [0, 2, 4]];
/** Beyond this many metres a machine may share its chunk with something else, in one of these tested orders. */
const COMBOS_FROM = 1000;
export const COMBOS: [TemplateKind, TemplateKind][] = [
  ['hammerSwing', 'hurdle'], ['hurdle', 'hammerSwing'], ['hammerSwing', 'jet'], ['jet', 'hurdle'],
  ['beltBack', 'hurdle'], ['jet', 'beltBack'], ['hammer2', 'hurdle'], ['hammer', 'milk'], ['jet', 'ramp'],
];

function machinePlan(seed: number, index: number): TemplateKind[] | null {
  if (index < FIRST_MACHINE_CHUNK) return null;
  const block = Math.floor((index - FIRST_MACHINE_CHUNK) / BLOCK);
  const rng = chunkRng(seed ^ MACHINE_SALT, block);
  // the first two blocks introduce one family after the other
  const pattern = block < 2 ? PATTERNS[0]! : PATTERNS[Math.floor(rng() * PATTERNS.length)]!;
  const slot = pattern.indexOf((index - FIRST_MACHINE_CHUNK) % BLOCK);
  if (slot < 0) return null;
  let kind: MachineKind | null = null;
  for (let i = 0; i <= slot; i++) {
    const at = distanceAt(chunkStart(FIRST_MACHINE_CHUNK + block * BLOCK + pattern[i]!));
    const newest = Math.max(...MACHINE_KINDS.map((k) => MACHINES[k].from).filter((m) => m <= at));
    const options = MACHINE_KINDS.filter((k) => MACHINES[k].from <= at && k !== kind)
      .map((k) => ({ k, w: MACHINES[k].weight * (MACHINES[k].from === newest ? 1.6 : 1) }));
    let r = rng() * options.reduce((a, o) => a + o.w, 0);
    kind = (options.find((o) => (r -= o.w) <= 0) ?? options[options.length - 1]!).k;
    if (block === 0 && i < 2) kind = i === 0 ? 'hammer' : 'beltBack';
    if (block === 1 && i < 2) kind = i === 0 ? 'jet' : 'beltSide';
  }
  if (distanceAt(chunkStart(index)) >= COMBOS_FROM && rng() < 0.4) return [...COMBOS[Math.floor(rng() * COMBOS.length)]!];
  return [kind!];
}

/**
 * Where platforms go: one section in every block of six chunks from 150 m on (up to two from 600 m), always in a chunk the machine
 * plan leaves alone and with their own random stream, so machines and everything else stay where they were.
 * They come one family at a time: the seesaw, then the trampoline, then the bridge, then their harder versions.
 */
const PLATFORM_SALT = 0x706c6174;
const PLATFORM_FROM = [150, 300, 450];
const FAMILIES = ['seesaw', 'trampoline', 'bridge'] as const;
/** Beyond this many metres two of them may follow one another directly (a checkpoint in between), in one of these orders. */
export const SEQUENCES: [PlatformKind, PlatformKind][] = [
  ['seesaw', 'trampBig'], ['bridge', 'seesawDouble'], ['trampAngled', 'bridgeSide'], ['seesawSide', 'trampDouble'],
  ['bridgeLift', 'seesawLong'], ['trampBig', 'bridgeTwo'], ['bridgeSide', 'seesawSide'], ['trampDouble', 'bridge'],
];
/** The metres in which only the newest thing is on offer. */
const DOUBLES = { from: 850, to: 1000 };

export function platformPlan(seed: number, index: number): PlatformKind | null {
  const start = index - FIRST_MACHINE_CHUNK;
  if (start < 0) return null;
  const block = Math.floor(start / BLOCK);
  const at = (slot: number) => FIRST_MACHINE_CHUNK + block * BLOCK + slot;
  const metres = (slot: number) => distanceAt(chunkStart(at(slot)));
  const rng = chunkRng(seed ^ PLATFORM_SALT, block);
  // from 600 m on the last place stays free, so that two sections only follow one another where that is meant (SEQUENCES)
  const free = [0, 1, 2, 3, 4, 5].filter((s) => (block < 3 || s < 5) && metres(s) >= (PLATFORM_FROM[block] ?? 600) && !machinePlan(seed, at(s)));
  if (!free.length) return null;
  const pickOf = <X>(list: X[]): X => list[Math.floor(rng() * list.length)]!;
  if (block < 3) return at(pickOf(free)) === index ? (['seesaw', 'tramp', 'bridge'] as const)[block]! : null;
  if (metres(0) >= DOUBLES.to) {
    const pairs = free.filter((s) => free.includes(s + 1));
    if (pairs.length && rng() < 0.5) {
      const s = pickOf(pairs);
      const both = pickOf(SEQUENCES);
      return at(s) === index ? both[0] : at(s + 1) === index ? both[1] : null;
    }
  }
  // up to two sections as far apart as the block allows, of two different families that take turns
  const [first, last] = [free[0]!, free[free.length - 1]!];
  // three machines in this block already: then one is enough, and otherwise two are the exception: ordinary stretches are where people recover
  const machines = [0, 1, 2, 3, 4, 5].filter((s) => machinePlan(seed, at(s))).length;
  const slots = machines < 3 && last - first > 1 && rng() < (metres(0) >= DOUBLES.to - 30 ? 0.5 : 0.2) ? [first, last] : [pickOf(free)];
  let answer: PlatformKind | null = null;
  slots.forEach((s, i) => {
    const m = metres(s);
    const doubles = m >= DOUBLES.from && m < DOUBLES.to;
    const family = FAMILIES[(block + i) % 3]!;
    const kind = doubles ? i % 2 ? 'trampDouble' : 'seesawDouble' : pickOf(PLATFORM_KINDS.filter((k) => PLATFORMS[k].family === family && PLATFORMS[k].from <= m && PLATFORMS[k].from >= Math.min(600, m)));
    if (at(s) === index) answer = kind;
  });
  return answer;
}

const levelAt = (index: number) => Math.min(1, Math.max(0, (index - 1) / 24));

/** Trees, bushes and lamp posts outside the fences: the first thing drawn from a chunk's random stream. */
function scenery(rng: () => number, z0: number): ChunkDef['decor'] {
  return Array.from({ length: 6 }, (_, i) => ({
    x: (i % 2 === 0 ? -1 : 1) * (ENDLESS_HALF + 2 + rng() * 6),
    z: z0 - 2 - rng() * (CHUNK_LEN - 4),
    kind: rng() < 0.6 ? ('tree' as const) : rng() < 0.7 ? ('bush' as const) : ('lamp-post' as const),
    scale: 0.8 + rng() * 0.5,
  }));
}

/** One or two ordinary obstacles, more often two as the run goes on. */
function ordinary(seed: number, index: number, level: number, rng: () => number, never: TemplateKind[]): TemplateKind[] {
  const kinds = [pick(rng, index, REGION_LEN, null, never)!];
  const remaining = REGION_LEN - TEMPLATE_LEN[kinds[0]!] - 0.5;
  if (level > 0.15 && rng() < 0.25 + 0.75 * level) {
    const second = pick(rng, index, remaining, kinds[0]!, never);
    if (second && (machinePlan(seed, index - 1)?.length ?? 0) <= 1) kinds.push(second); // breathe after a combination
  }
  return kinds;
}

/** Does the chunk have a road, going by the odds alone? (It may still have lost it to the rule this is for.) */
function roadDrawn(seed: number, index: number): boolean {
  if (index < 1 || machinePlan(seed, index) || platformPlan(seed, index)) return false;
  const rng = chunkRng(seed, index);
  scenery(rng, 0);
  return ordinary(seed, index, levelAt(index), rng, []).includes('road');
}

/** Pure: the full content of chunk `index` for a given run seed. `only` replaces its obstacles and `depth` its level (obstacle lab, tests). */
export function generateChunk(seed: number, index: number, only?: TemplateKind[], depth?: number): ChunkDef {
  const rng = chunkRng(seed, index);
  const z0 = chunkStart(index);
  const z1 = z0 - CHUNK_LEN;
  const theme = THEMES[Math.floor(index / 4) % THEMES.length]!;
  const level = depth ?? levelAt(index);
  const chunk: ChunkDef = {
    index, z0, z1, theme, level, templates: [],
    boxes: [], movers: [], cookies: [], hurdles: [], slippery: [], roads: [], checkpoint: null, path: [], decor: [],
    machines: { hammers: [], belts: [], cannons: [], zones: [] },
    toys: [],
    platforms: { defs: [], ponds: [], zones: [] },
  };
  // ground, path and fences (chunk 0 also covers the area behind the start)
  const top = index === 0 ? z0 + 1 : z0;
  const len = top - z1;
  chunk.boxes.push(
    { name: `c${index} ground`, kind: 'grass', pos: [0, -0.5, (top + z1) / 2], half: [ENDLESS_HALF + 14, 0.5, len / 2], color: theme.ground },
    { name: `c${index} path`, kind: 'paving', pos: [0, 0.008, (top + z1) / 2], half: [4.5, 0.009, len / 2], color: theme.path, collide: false },
  );
  for (const s of [-1, 1]) {
    chunk.boxes.push(
      { name: `c${index} boundary ${s}`, kind: 'boundary', pos: [s * (ENDLESS_HALF + 0.2), 1, (top + z1) / 2], half: [0.2, 1, len / 2], color: theme.fence },
      { name: `c${index} fence ${s}`, kind: 'fence', pos: [s * (ENDLESS_HALF + 0.2), 0.5, (top + z1) / 2], half: [0.16, 0.5, len / 2], color: theme.fence, collide: false },
    );
  }
  chunk.decor = scenery(rng, z0);

  if (index === 0) {
    chunk.boxes.push({ name: 'endless start wall', kind: 'wall', pos: [0, 1.5, z0 + 1.2], half: [ENDLESS_HALF + 0.4, 1.5, 0.2], color: 0xf6d6e0 });
    chunk.path.push({ x: 0, z: -2 }, { x: 0, z: z1 - 1 });
    chunk.cookies.push({ x: 0, z: -10, id: 0 });
    return chunk;
  }

  const dist = Math.round(distanceAt(z0));
  chunk.checkpoint = { z: z0 - 0.5, spawn: { x: 0, z: z0 - 2.4 }, name: `${theme.name} · ${dist} m` };
  chunk.path.push({ x: 0, z: z0 - 2.4 });

  // never a road straight after a section with a road: something else in between, and room to recover
  const kinds = ordinary(seed, index, level, rng, !only && roadDrawn(seed, index - 1) ? ['road'] : []);
  const platform = only ? null : platformPlan(seed, index);
  const plan = only ?? (platform ? [platform] : machinePlan(seed, index));
  if (plan) kinds.splice(0, kinds.length, ...plan);
  const used = kinds.reduce((a, k) => a + TEMPLATE_LEN[k], 0) + (kinds.length - 1) * 0.5;
  let zt = z0 - REGION_TOP - (REGION_LEN - used) / 2;
  let cookieN = 0;
  kinds.forEach((kind, n) => {
    const b = buildTemplate(kind, zt, `c${index}t${n}`, level, rng);
    chunk.boxes.push(...b.boxes);
    chunk.movers.push(...b.movers.filter((m) => !b.roads.some((r) => r.cars.includes(m))));
    chunk.roads.push(...b.roads);
    for (const r of b.roads) chunk.movers.push(...r.cars);
    chunk.hurdles.push(...b.hurdles);
    chunk.slippery.push(...b.slippery);
    chunk.path.push(...b.path);
    if (b.machine) {
      chunk.machines.hammers.push(...b.machine.hammers);
      chunk.machines.belts.push(...b.machine.belts);
      chunk.machines.cannons.push(...b.machine.cannons);
      chunk.machines.zones.push(b.machine.zone);
    }
    if (b.platform) {
      chunk.platforms.defs.push(...b.platform.defs);
      chunk.platforms.ponds.push(...b.platform.ponds);
      chunk.platforms.zones.push(b.platform.zone);
    }
    if (b.toys) chunk.toys.push(b.toys);
    if (b.cookie) chunk.cookies.push({ ...b.cookie, id: index * 4 + cookieN++ });
    zt -= TEMPLATE_LEN[kind] + 0.5;
  });
  chunk.templates = kinds;
  digPonds(chunk);
  chunk.path.push({ x: 0, z: z1 - 1 });
  return chunk;
}

/** Cut the ground and the path open where there is water, between the fences; the bottom keeps anything from falling for ever. */
function digPonds(c: ChunkDef): void {
  for (const pond of c.platforms.ponds) {
    const [mid, half] = [(pond.z0 + pond.z1) / 2, (pond.z0 - pond.z1) / 2];
    const cut: StaticBox[] = [];
    for (const b of c.boxes) {
      const [near, far] = [b.pos[2] + b.half[2], b.pos[2] - b.half[2]];
      if ((b.kind !== 'grass' && b.kind !== 'paving') || near <= pond.z0 || far >= pond.z1) {
        cut.push(b);
        continue;
      }
      const piece = (name: string, x: number, hx: number, z0: number, z1: number): StaticBox => ({ ...b, name: `${b.name}${name}`, pos: [x, b.pos[1], (z0 + z1) / 2], half: [hx, b.half[1], (z0 - z1) / 2] });
      cut.push(piece('', b.pos[0], b.half[0], near, pond.z0), piece(' beyond', b.pos[0], b.half[0], pond.z1, far));
      if (b.kind === 'grass') {
        const w = (b.half[0] - ENDLESS_HALF) / 2;
        for (const s of [-1, 1]) cut.push(piece(` bank ${s}`, s * (ENDLESS_HALF + w), w, pond.z0, pond.z1));
      }
    }
    cut.push({ name: `c${c.index} pond bed`, kind: 'machine', floor: true, pos: [0, T.platforms.pond.bottom - 0.25, mid], half: [ENDLESS_HALF, 0.25, half], color: 0x3d6f94 });
    c.boxes = cut;
  }
}

/**
 * First run only (solo): chunks 0 and 1 are laid out by hand so each lesson has room, then the normal
 * seeded chunks take over. Multiplayer never uses these, so clients still only need the seed.
 */
export const TUTORIAL_CHUNKS = 2;
export const ENDLESS_TUTORIAL: TutorialMarks = { turnZ: -9.4, obstacleZ: -24, clearZ: -31 };
export function tutorialChunk(seed: number, index: number): ChunkDef {
  const c = generateChunk(seed, 0);
  if (index === 0) {
    // one planter to steer round, a cookie marking the gap
    c.boxes.push({ name: 'c0t0 planter', kind: 'planter', pos: [-3.6, 0.4, -7.4], half: [5, 0.4, 0.4], color: 0xc27855 });
    c.cookies = [{ x: 3.6, z: -7.4, id: 0 }];
    c.path = [{ x: 0, z: -1.5 }, { x: 3.6, z: -4.6 }, { x: 3.6, z: -10 }, { x: 0, z: -13.5 }, { x: 0, z: c.z1 - 1 }];
    return c;
  }
  const plain = generateChunk(seed, index);
  const id = `c${index}t0`;
  const b = buildTemplate('truck', -23, id, 0, () => 0.25);
  return {
    ...plain,
    templates: ['truck'],
    boxes: plain.boxes.filter((x) => x.name.startsWith(`c${index} `)), // ground, path, fences
    movers: b.movers,
    toys: b.toys ? [b.toys] : [],
    cookies: [{ x: 0, z: -34, id: index * 4 }],
    hurdles: [], slippery: [], roads: [],
    path: [{ x: 0, z: plain.z0 - 2.4 }, ...b.path, { x: 0, z: plain.z1 - 1 }],
  };
}

/** Base level for endless mode: everything else streams in as chunks. */
export const ENDLESS_LEVEL = {
  name: 'Endless',
  start: { x: 0, z: 0 },
  // the first 20 m are obstacle-free, so the grab → carry → steady lessons run there too (no truck lesson)
  livingRoom: { steadyStartZ: -2.2, truckApproachZ: -14, truckClearZ: -14, runner: [] as [number, number][] },
  checkpoints: [] as CheckpointDef[],
  roads: [] as Road[],
  finishZ: -1e9,
  hurdles: [] as number[],
  slippery: [] as ZoneDef[],
  cookies: [] as { x: number; z: number }[],
  movers: [] as MoverDef[],
  boxes: [] as StaticBox[],
};
