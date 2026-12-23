import type { CheckpointDef, MoverDef, StaticBox, ZoneDef } from './GrandmaHouse';
import type { Road } from './Neighborhood';
import { TUNING as T } from '../config/tuning';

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

export type TemplateKind = 'hurdle' | 'truck' | 'balls' | 'lamp' | 'milk' | 'doors' | 'ramp' | 'road' | 'slalom' | 'mainroad';

export type WaitRule =
  | { kind: 'sweep'; mover: string; min: number } // a sweeping hazard is far away and moving further
  | { kind: 'band'; mover: string; min: number; max: number } // hazard just left the centre band
  | { kind: 'doors'; mover: string; period: number; phase: number }
  | { kind: 'road'; road: string }
  | { kind: 'lane'; vehicles: string[]; zLo: number; zHi: number; need: number }; // no vehicle in that stretch of lane for `need` s

/** A point on the suggested line through the chunk (used by the autopilot and tests). */
export interface PathPoint {
  x: number;
  z: number;
  wait?: WaitRule;
  sprint?: number;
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
  mainRoads: MainRoad[];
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
  mainroad: 18.5,
};

const REGION_TOP = 5; // keep the first 5 m of a chunk clear for the checkpoint respawn
const REGION_LEN = CHUNK_LEN - REGION_TOP - 0.5;

interface Built {
  boxes: StaticBox[];
  movers: MoverDef[];
  hurdles: number[];
  slippery: ZoneDef[];
  roads: Road[];
  mainRoads: MainRoad[];
  path: PathPoint[];
  cookie: { x: number; z: number } | null;
}

/** One obstacle template, laid out from `zt` (its top edge) downwards. */
function buildTemplate(kind: TemplateKind, zt: number, id: string, level: number, rng: () => number): Built {
  const out: Built = { boxes: [], movers: [], hurdles: [], slippery: [], roads: [], mainRoads: [], path: [], cookie: null };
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
      });
      out.path.push({ x: 0, z: zt - 0.2, wait: { kind: 'sweep', mover: `${id} truck`, min: 2.2 }, sprint: 2.2 }, { x: 0, z: zt - 9 });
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
        });
      out.path.push({ x: 0, z: zt - 0.2, wait: { kind: 'band', mover: `${id} ballA`, min: 1.6, max: 3.2 }, sprint: 1.8 }, { x: 0, z: zt - 9.5 });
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
      const phase = rng() * 46;
      const name = `${id} road`;
      out.roads.push({
        name,
        z,
        cars: ([1, -1] as const).map((direction, lane) => {
          const v = pickVehicle(rng, level);
          return {
            name: `${name} ${v.model} ${lane + 1}`,
            model: v.model,
            shape: { box: [v.length, v.height, v.width] as [number, number, number] },
            motion: { type: 'traffic' as const, z: z + direction * 1.58, y: v.height, length: 46, direction, speed: speed * v.pace, phase: phase + lane * 2.4 },
            knock: true,
            color: v.color,
          };
        }),
      });
      out.movers.push(...out.roads[0]!.cars);
      out.path.push({ x: 0, z: zt - 0.2, wait: { kind: 'road', road: name }, sprint: 2.4 }, { x: 0, z: zt - 11.5 });
      break;
    }
    case 'mainroad': {
      // Walk ALONG a two-lane road. Roadworks block the footpath, so the team has to step into
      // the near lane (oncoming traffic) in a gap. Vehicles come out of / go into underpasses.
      const zc = zt - 9.2; // roadworks centre
      const top = zt - 1.8; // underpass centres
      const bottom = zt - 16.7;
      const roadX = 5.2;
      const nearX = 2.6; // oncoming lane (+Z, towards the team)
      const farX = 6.6; // same direction as the team
      const zA = zt - 0.9;
      const zB = zt - 17.6;
      out.boxes.push(
        { name: `${id} footpath`, kind: 'paving', pos: [-4.1, 0.02, zt - 9.25], half: [5.3, 0.012, 9.25], color: 0xcfc6b5, collide: false },
        { name: `${id} asphalt`, kind: 'paving', pos: [roadX, 0.024, zt - 9.25], half: [4.0, 0.012, 9.25], color: 0x3c4049, collide: false },
        { name: `${id} kerb`, kind: 'decor', pos: [1.2, 0.06, zt - 9.25], half: [0.12, 0.06, 9.25], color: 0xe8e2d2, collide: false },
      );
      for (let z = zt - 4.4; z > zt - 15; z -= 3) {
        out.boxes.push({ name: `${id} dash ${z.toFixed(1)}`, kind: 'decor', pos: [4.6, 0.04, z], half: [0.08, 0.01, 0.7], color: 0xf4f1e6, collide: false });
      }
      for (const [tag, zp] of [['top', top], ['bottom', bottom]] as const) {
        out.boxes.push(
          { name: `${id} underpass ${tag} roof`, kind: 'decor', pos: [roadX, 3.0, zp], half: [4.2, 0.3, 1.6], color: 0x8b909a },
          { name: `${id} underpass ${tag} wall`, kind: 'decor', pos: [1.05, 1.5, zp], half: [0.2, 1.5, 1.6], color: 0x9da2ab },
          { name: `${id} underpass ${tag} mouth`, kind: 'decor', pos: [roadX, 0.04, zp], half: [3.9, 0.012, 1.5], color: 0x15171b, collide: false },
          { name: `${id} underpass ${tag} stripe`, kind: 'decor', pos: [roadX, 2.62, zp + (tag === 'top' ? -1.62 : 1.62)], half: [4.2, 0.1, 0.03], color: 0xffc52e, collide: false },
        );
      }
      // roadworks: a dug-up footpath behind barriers (one solid collider, drawn as barriers + mound)
      out.boxes.push(
        { name: `${id} roadworks`, kind: 'boundary', pos: [-4.4, 1, zc], half: [4.6, 1, 2.3], color: 0 },
        { name: `${id} pit`, kind: 'decor', pos: [-4.4, 0.035, zc], half: [4.4, 0.012, 2.1], color: 0x5b3d26, collide: false },
        { name: `${id} mound`, kind: 'decor', pos: [-5.6, 0.45, zc - 0.3], half: [1.9, 0.45, 1.2], color: 0x8a5a34, collide: false },
        { name: `${id} sign`, kind: 'decor', pos: [-0.1, 1.35, zc + 2.45], half: [0.55, 0.32, 0.04], color: 0xffcf2e, collide: false },
        { name: `${id} sign post`, kind: 'decor', pos: [-0.1, 0.55, zc + 2.45], half: [0.04, 0.55, 0.04], color: 0x50545c, collide: false },
      );
      for (const [y, color] of [[0.8, 0xff6d1a], [0.45, 0xf4f1e6]] as const) {
        for (const s of [-1, 1])
          out.boxes.push({ name: `${id} barrier ${y} ${s}`, kind: 'decor', pos: [-4.4, y, zc + s * 2.3], half: [4.6, 0.1, 0.05], color, collide: false });
        out.boxes.push({ name: `${id} barrier ${y} side`, kind: 'decor', pos: [0.2, y, zc], half: [0.05, 0.1, 2.3], color, collide: false });
      }
      // traffic
      const late = level;
      const gapS = T.mainRoad.gapSeconds + (T.mainRoad.gapSecondsLate - T.mainRoad.gapSeconds) * late;
      const lane = (x: number, from: number, to: number, n: number, k: number): MoverDef => {
        const v = pickVehicle(rng, level);
        const speed = (5.2 + 1.6 * level) * v.pace;
        const len = Math.abs(to - from);
        const loop = len + speed * gapS * (x === nearX ? 1 : 0.6);
        return {
          name: `${id} lane ${n} ${v.model} ${k}`,
          model: v.model,
          shape: { box: [v.width, v.height, v.length] as [number, number, number] }, // world-aligned: Z = length
          motion: { type: 'lane', x, y: v.height, zStart: from, zEnd: to, speed, loop, phase: rng() * loop + k * loop * 0.5, sink: 2.6 },
          knock: true,
          color: v.color,
        };
      };
      const near = [lane(nearX, zB, zA, 1, 0)];
      out.movers.push(...near, lane(farX, zA, zB, 2, 0), lane(farX, zA, zB, 2, 1));
      const rule: WaitRule = { kind: 'lane', vehicles: near.map((m) => m.name), zLo: zt - 13.4, zHi: zt - 5.4, need: T.mainRoad.passSeconds };
      out.mainRoads.push({ name: `${id} main road`, zTop: zt, zBottom: zt - 18.5, waitZ: zt - 4.2, rule });
      out.path.push(
        { x: -1.5, z: zt - 0.4 },
        { x: -1.5, z: zt - 4.2, wait: rule, sprint: 3.4 },
        { x: 2.0, z: zt - 6.4 },
        { x: 2.0, z: zt - 12.0 },
        { x: -1.5, z: zt - 14.2 },
        { x: -1.5, z: zt - 18.5 },
      );
      out.cookie = { x: 2.0, z: zc };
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
  { kind: 'road', from: 3, weight: 1.1 },
  { kind: 'doors', from: 5, weight: 0.8 },
  { kind: 'mainroad', from: 3, weight: 1.9 },
];

export interface MainRoad {
  name: string;
  zTop: number;
  zBottom: number;
  waitZ: number; // wait here (chair centre) for a gap
  rule: Extract<WaitRule, { kind: 'lane' }>;
}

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

function pick(rng: () => number, index: number, maxLen: number, avoid: TemplateKind | null): TemplateKind | null {
  const options = POOL.filter((p) => p.from <= index && TEMPLATE_LEN[p.kind] <= maxLen && p.kind !== avoid);
  if (!options.length) return null;
  let r = rng() * options.reduce((a, o) => a + o.weight, 0);
  for (const o of options) if ((r -= o.weight) <= 0) return o.kind;
  return options[options.length - 1]!.kind;
}

/** Pure: the full content of chunk `index` for a given run seed. */
export function generateChunk(seed: number, index: number): ChunkDef {
  const rng = chunkRng(seed, index);
  const z0 = chunkStart(index);
  const z1 = z0 - CHUNK_LEN;
  const theme = THEMES[Math.floor(index / 4) % THEMES.length]!;
  const level = Math.min(1, Math.max(0, (index - 1) / 24));
  const chunk: ChunkDef = {
    index, z0, z1, theme, level, templates: [],
    boxes: [], movers: [], cookies: [], hurdles: [], slippery: [], roads: [], mainRoads: [], checkpoint: null, path: [], decor: [],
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
  // scenery outside the fences
  for (let i = 0; i < 6; i++) {
    const s = i % 2 === 0 ? -1 : 1;
    chunk.decor.push({
      x: s * (ENDLESS_HALF + 2 + rng() * 6),
      z: z0 - 2 - rng() * (CHUNK_LEN - 4),
      kind: rng() < 0.6 ? 'tree' : rng() < 0.7 ? 'bush' : 'lamp-post',
      scale: 0.8 + rng() * 0.5,
    });
  }

  if (index === 0) {
    chunk.boxes.push({ name: 'endless start wall', kind: 'wall', pos: [0, 1.5, z0 + 1.2], half: [ENDLESS_HALF + 0.4, 1.5, 0.2], color: 0xf6d6e0 });
    chunk.path.push({ x: 0, z: -2 }, { x: 0, z: z1 - 1 });
    chunk.cookies.push({ x: 0, z: -10, id: 0 });
    return chunk;
  }

  const dist = Math.round(distanceAt(z0));
  chunk.checkpoint = { z: z0 - 0.5, spawn: { x: 0, z: z0 - 2.4 }, name: `${theme.name} · ${dist} m` };
  chunk.path.push({ x: 0, z: z0 - 2.4 });

  // 1 or 2 obstacles, more often 2 as the run goes on
  const kinds: TemplateKind[] = [];
  const first = pick(rng, index, REGION_LEN, null)!;
  kinds.push(first);
  const remaining = REGION_LEN - TEMPLATE_LEN[first] - 0.5;
  if (level > 0.15 && rng() < 0.25 + 0.75 * level) {
    const second = pick(rng, index, remaining, first);
    if (second) kinds.push(second);
  }
  const used = kinds.reduce((a, k) => a + TEMPLATE_LEN[k], 0) + (kinds.length - 1) * 0.5;
  let zt = z0 - REGION_TOP - (REGION_LEN - used) / 2;
  let cookieN = 0;
  kinds.forEach((kind, n) => {
    const b = buildTemplate(kind, zt, `c${index}t${n}`, level, rng);
    chunk.boxes.push(...b.boxes);
    chunk.movers.push(...b.movers.filter((m) => !b.roads.some((r) => r.cars.includes(m))));
    chunk.roads.push(...b.roads);
    chunk.mainRoads.push(...b.mainRoads);
    for (const r of b.roads) chunk.movers.push(...r.cars);
    chunk.hurdles.push(...b.hurdles);
    chunk.slippery.push(...b.slippery);
    chunk.path.push(...b.path);
    if (b.cookie) chunk.cookies.push({ ...b.cookie, id: index * 4 + cookieN++ });
    zt -= TEMPLATE_LEN[kind] + 0.5;
  });
  chunk.templates = kinds;
  chunk.path.push({ x: 0, z: z1 - 1 });
  return chunk;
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
