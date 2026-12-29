import type { StaticBox } from './GrandmaHouse';
import type { PathPoint } from './Endless';
import type { Vec3 } from '../core/types';
import { TUNING } from '../config/tuning';

/**
 * ENDLESS MACHINES — foam hammers, conveyor belts and water cannons.
 *
 * Everything here is pure: a machine is a few numbers from the seeded generator, and where it is and what
 * it is doing at any moment follows from the shared hazard clock alone. So the host, every client, the
 * renderer, the bots and the tests all ask the same functions and always get the same answer; machines need
 * no network messages of their own. What they do to people is in src/sim/MachineForces.ts.
 */
const M = TUNING.machines;

export type MachineKind =
  | 'hammer' | 'hammer2' | 'hammerPair' | 'hammerSwing'
  | 'beltBack' | 'beltForward' | 'beltSide' | 'beltSplit' | 'beltReverse'
  | 'jet' | 'jetAlternate' | 'jetSweep' | 'jetBursts';
export type MachineFamily = 'hammer' | 'belt' | 'water';

export const MACHINES: Record<MachineKind, { family: MachineFamily; /** m into a run before it can appear */ from: number; weight: number; length: number }> = {
  hammer: { family: 'hammer', from: 100, weight: 1.2, length: 10.6 },
  beltBack: { family: 'belt', from: 100, weight: 1, length: 10.2 },
  beltForward: { family: 'belt', from: 100, weight: 0.8, length: 10.2 },
  beltSide: { family: 'belt', from: 250, weight: 1, length: 10.2 },
  jet: { family: 'water', from: 250, weight: 1.3, length: 7.8 },
  hammer2: { family: 'hammer', from: 500, weight: 1, length: 10.6 },
  hammerSwing: { family: 'hammer', from: 500, weight: 1, length: 8 },
  jetAlternate: { family: 'water', from: 500, weight: 1.1, length: 12.6 },
  hammerPair: { family: 'hammer', from: 750, weight: 1, length: 17.6 },
  beltSplit: { family: 'belt', from: 750, weight: 1, length: 10.2 },
  beltReverse: { family: 'belt', from: 750, weight: 1, length: 10.2 },
  jetSweep: { family: 'water', from: 750, weight: 1, length: 11.4 },
  jetBursts: { family: 'water', from: 750, weight: 1, length: 13.4 },
};
export const MACHINE_KINDS = Object.keys(MACHINES) as MachineKind[];
export const isMachine = (kind: string): kind is MachineKind => kind in MACHINES;

// ───────────────────────────── definitions ─────────────────────────────

export interface HammerDef {
  name: string;
  type: 'spin' | 'swing';
  x: number;
  z: number;
  heads: 1 | 2;
  omega: number; // rad/s on Normal; the sign is the direction
  phase: number;
}

export interface BeltDef {
  name: string;
  x0: number;
  x1: number;
  z0: number; // z0 > z1
  z1: number;
  vx: number; // m/s on Normal
  vz: number;
  /** turns round every half period, with a warning first */
  reverse?: { period: number; phase: number };
}

export interface CannonDef {
  name: string;
  x: number;
  z: number;
  dir: -1 | 1; // which way it sprays along X
  sweep: number; // rad either side of straight across (0 = fixed)
  spray: number; // s
  idle: number; // s
  phase: number; // s
}

/** The stretch of route a machine makes dangerous (chair centre), for the hints, bots and fairness checks. */
export interface MachineZone {
  name: string;
  kind: MachineKind;
  z0: number;
  z1: number;
  /** suggested x to cross at */
  x: number;
}

export interface MachineSet {
  hammers: HammerDef[];
  belts: BeltDef[];
  cannons: CannonDef[];
}

// ───────────────────────────── hammers ─────────────────────────────

export interface HammerHead {
  /** middle of the padded head */
  c: Vec3;
  /** unit vector the head is moving along (its axis): it strikes with the flat face */
  dir: Vec3;
  speed: number; // m/s along dir (>= 0)
  /** where the handle meets the hub */
  hub: Vec3;
}

/** Angle of a hammer: about +Y for a spinning one, from straight down for a swinging one. */
export function hammerAngle(d: HammerDef, t: number, scale: number): number {
  const a = d.phase + d.omega * scale * t;
  return d.type === 'spin' ? a : M.hammer.swing.amp * Math.sin(a);
}

export function hammerHeads(d: HammerDef, t: number, scale: number): HammerHead[] {
  const H = M.hammer;
  const a = hammerAngle(d, t, scale);
  if (d.type === 'swing') {
    const S = H.swing;
    const rate = S.amp * d.omega * scale * Math.cos(d.phase + d.omega * scale * t);
    const s = Math.sign(rate) || 1;
    return [{
      c: { x: d.x + Math.sin(a) * S.length, y: S.pivotY - Math.cos(a) * S.length, z: d.z },
      dir: { x: Math.cos(a) * s, y: Math.sin(a) * s, z: 0 },
      speed: Math.abs(rate) * S.length,
      hub: { x: d.x, y: S.pivotY, z: d.z },
    }];
  }
  const s = Math.sign(d.omega) || 1;
  const out: HammerHead[] = [];
  for (let i = 0; i < d.heads; i++) {
    const th = a + i * Math.PI;
    out.push({
      c: { x: d.x + Math.cos(th) * H.reach, y: H.height, z: d.z - Math.sin(th) * H.reach },
      dir: { x: -Math.sin(th) * s, y: 0, z: -Math.cos(th) * s },
      speed: Math.abs(d.omega) * scale * H.reach,
      hub: { x: d.x, y: H.height, z: d.z },
    });
  }
  return out;
}

/** The head as a rounded bar: half the length of its straight middle. */
export const HEAD_CORE = M.hammer.headHalf - M.hammer.headRadius;
/** Furthest any part of a spinning hammer gets from its hub (m): the painted circle. */
export const SWEEP_RADIUS = Math.hypot(M.hammer.reach, HEAD_CORE) + M.hammer.headRadius;

// ───────────────────────────── belts ─────────────────────────────

/** -1..1: which way a belt runs now (1 = as defined), and how far into the warning before it turns (0 = none, 1 = turning). */
export function beltState(d: BeltDef, t: number, scale: number): { k: number; warn: number } {
  if (!d.reverse) return { k: 1, warn: 0 };
  const B = M.belt;
  const half = d.reverse.period / 2;
  const u = ((t * scale + d.reverse.phase) % d.reverse.period + d.reverse.period) % d.reverse.period;
  const way = u < half ? 1 : -1;
  const into = u % half;
  const left = half - into;
  // slows to a stop at the very end of each half, and picks up again at the start of the next
  const e = B.reverseEase / 2;
  const ease = Math.min(1, into / e, left / e);
  return { k: way * ease * ease * (3 - 2 * ease), warn: left < B.warn + e ? Math.min(1, (B.warn + e - left) / B.warn) : 0 };
}

/** Beats (clock seconds, a little longer on Easy) until a belt turns round, while the warning is on: 3 … 0 (0 = not about to). */
export function beltTurnsIn(d: BeltDef, t: number, scale: number): number {
  if (!d.reverse || beltState(d, t, scale).warn <= 0) return 0;
  const half = d.reverse.period / 2;
  const u = ((t * scale + d.reverse.phase) % half + half) % half;
  return Math.max(0, half - u - M.belt.reverseEase / 2);
}

/** Speed of the belt surface now (m/s). `scale` = DIFFICULTIES.belts. */
export function beltVelocity(d: BeltDef, t: number, scale: number): { x: number; z: number } {
  const { k } = beltState(d, t, scale);
  return { x: d.vx * k * scale, z: d.vz * k * scale };
}

export const onBelt = (d: BeltDef, x: number, z: number) => x > d.x0 && x < d.x1 && z < d.z0 && z > d.z1;

/** Distance (m) the surface has travelled by time t: moves the rubber and the painted arrows. */
export function beltTravel(d: BeltDef, t: number, scale: number): number {
  const v = Math.hypot(d.vx, d.vz) * scale;
  if (!d.reverse) return v * t;
  // forwards and back cancel out, so within one period is all that matters
  const { period, phase } = d.reverse;
  const half = period / 2;
  const u = ((t * scale + phase) % period + period) % period;
  const e = M.belt.reverseEase / 2;
  /** integral of the eased speed over the first `x` seconds of a half */
  const ease = (x: number) => { const y = Math.min(1, x / e); return e * (y ** 3 - y ** 4 / 2) + Math.max(0, x - e); };
  const run = (x: number) => (x <= half - e ? ease(x) : ease(half - e) + (e / 2 - ease(half - x)));
  return (v / scale) * (u < half ? run(u) : run(half) - run(u - half));
}

// ───────────────────────────── water cannons ─────────────────────────────

export type CannonPhase = 'idle' | 'pressure' | 'spray' | 'recovery';
export interface CannonState {
  phase: CannonPhase;
  /** 0..1 through this phase */
  k: number;
  /** 0..1 strength of the jet */
  power: number;
  /** where the nozzle points, rad from straight across the path */
  angle: number;
  /** s until water comes out (0 while spraying) */
  wait: number;
  /** 0..1 how wet the ground under the jet is */
  wet: number;
}

export const cannonPeriod = (d: CannonDef) => d.idle + M.water.pressure + d.spray + M.water.recovery;

export function cannonState(d: CannonDef, t: number, scale: number): CannonState {
  const W = M.water;
  const period = cannonPeriod(d);
  const u = ((t * scale + d.phase) % period + period) % period;
  const s1 = d.idle;
  const s2 = s1 + W.pressure;
  const s3 = s2 + d.spray;
  // a sweeping nozzle turns to one side while pressure builds, crosses while spraying, and goes back
  const at = (k: number) => d.sweep * k;
  const since = u >= s3 ? u - s3 : u + (period - s3); // since the last jet stopped (clock s)
  const dry = Math.max(0, 1 - since / (W.wetFor * scale));
  const wait = (u < s2 ? s2 - u : period - u + s2) / scale;
  if (u < s1) return { phase: 'idle', k: u / s1, power: 0, angle: at(-1), wait, wet: dry };
  if (u < s2) return { phase: 'pressure', k: (u - s1) / W.pressure, power: 0, angle: at(-1), wait, wet: dry };
  if (u < s3) {
    const k = (u - s2) / d.spray;
    return { phase: 'spray', k, power: Math.min(1, (u - s2) / 0.15), angle: at(-1 + 2 * k), wait: 0, wet: 1 };
  }
  const k = (u - s3) / W.recovery;
  return { phase: 'recovery', k, power: 0, angle: at(1 - 2 * k), wait, wet: dry };
}

/** The jet's straight line at this nozzle angle (horizontal). */
export function jetLine(d: CannonDef, angle: number): { from: Vec3; dir: Vec3 } {
  const dir = { x: d.dir * Math.cos(angle), y: 0, z: -Math.sin(angle) };
  return { from: { x: d.x + dir.x * 0.5, y: M.water.height, z: d.z + dir.z * 0.5 }, dir };
}

/** How far along the jet a point is, and how far from it sideways (ground plane). */
export function jetOffset(d: CannonDef, angle: number, x: number, z: number): { along: number; aside: number } {
  const { from, dir } = jetLine(d, angle);
  const dx = x - from.x;
  const dz = z - from.z;
  return { along: dx * dir.x + dz * dir.z, aside: Math.abs(dx * dir.z - dz * dir.x) };
}

/** 0..1 how wet the ground is at a point. */
export function wetness(d: CannonDef, t: number, scale: number, x: number, z: number): number {
  const W = M.water;
  const along = (x - d.x) * d.dir;
  if (along < 0.4 || along > W.reach + 0.4) return 0;
  const half = W.wetHalf + along * Math.tan(d.sweep); // a sweeping one leaves a fan
  return Math.abs(z - d.z) < half ? cannonState(d, t, scale).wet : 0;
}

// ───────────────────────────── is it safe to go? ─────────────────────────────

/** The space the whole team takes up while walking straight (half width, half length, m). */
export const TEAM_FOOTPRINT = {
  hw: Math.max(...TUNING.chair.handles.map((h) => Math.abs(h.x))) + TUNING.player.radius,
  hl: Math.max(...TUNING.chair.handles.map((h) => Math.abs(h.z))) + TUNING.player.standOffset + TUNING.player.radius,
};

/** Shortest distance on the ground from a straight bar to a rectangle around (x, z); 0 when they touch. */
function barToTeam(ax: number, az: number, bx: number, bz: number, x: number, z: number, hw: number, hl: number): number {
  let best = Infinity;
  for (let i = 0; i <= 8; i++) {
    const px = ax + ((bx - ax) * i) / 8;
    const pz = az + ((bz - az) * i) / 8;
    best = Math.min(best, Math.hypot(Math.max(0, Math.abs(px - x) - hw), Math.max(0, Math.abs(pz - z) - hl)));
  }
  return best;
}

/** Would a hammer or a jet touch the team standing here at this moment? `spare` = extra room on every side. */
export function teamHit(set: MachineSet, t: number, scale: number, x: number, z: number, spare = 0): boolean {
  const H = M.hammer;
  const { hw, hl } = TEAM_FOOTPRINT;
  const [w, l] = [hw + spare, hl + spare];
  for (const d of set.hammers) {
    if (Math.abs(d.z - z) > SWEEP_RADIUS + l) continue;
    for (const h of hammerHeads(d, t, scale)) {
      const kx = h.dir.x * HEAD_CORE;
      const kz = h.dir.z * HEAD_CORE;
      if (barToTeam(h.c.x - kx, h.c.z - kz, h.c.x + kx, h.c.z + kz, x, z, w, l) < H.headRadius) return true;
      if (d.type === 'spin' && barToTeam(h.hub.x, h.hub.z, h.c.x, h.c.z, x, z, w, l) < H.handleRadius) return true;
    }
  }
  for (const d of set.cannons) {
    const s = cannonState(d, t, scale);
    if (s.power <= 0) continue;
    const { from, dir } = jetLine(d, s.angle);
    if (barToTeam(from.x, from.z, from.x + dir.x * M.water.reach, from.z + dir.z * M.water.reach, x, z, w, l) < M.water.radius) return true;
  }
  return false;
}

/**
 * If the whole team set off now from `fromZ`, straight along x, would nothing touch them before they are out
 * at `toZ`? Looks ahead with the same clock the machines run on. Belts don't hit anybody, so they don't count.
 */
export function clearToCross(set: MachineSet, now: number, scale: number, x: number, fromZ: number, toZ: number, speed: number = M.crossing.speed): boolean {
  // quick off the mark or a beat late: it has to work out either way
  for (const start of M.crossing.start) {
    const need = start + (fromZ - toZ) / speed;
    for (let t = 0; t <= need; t += 0.05) if (teamHit(set, now + t, scale, x, fromZ - speed * Math.max(0, t - start), M.crossing.margin)) return false;
  }
  return true;
}

// ───────────────────────────── layouts ─────────────────────────────

export interface BuiltMachine extends MachineSet {
  boxes: StaticBox[];
  path: PathPoint[];
  cookie: { x: number; z: number } | null;
  zone: MachineZone;
}

const HALF = 9; // = ENDLESS_HALF (a value import would be circular)
const YELLOW = 0xffc93c;

/** A padded barrier from x = a out to the fence, so the way through is past the machine. */
function barrier(id: string, z: number, side: number, a: number): StaticBox {
  const half = (HALF - a) / 2;
  return { name: `${id} barrier ${side}`, kind: 'barrier', pos: [side * (a + half), 0.55, z], half: [half, 0.55, 0.22], color: YELLOW };
}

/** One machine, laid out from `zt` (its top edge) downwards, like the other Endless templates. */
export function buildMachine(kind: MachineKind, zt: number, id: string, level: number, rng: () => number): BuiltMachine {
  const H = M.hammer;
  const B = M.belt;
  const W = M.water;
  const len = MACHINES[kind].length;
  const out: BuiltMachine = {
    boxes: [], hammers: [], belts: [], cannons: [], path: [], cookie: null,
    zone: { name: id, kind, z0: zt - 0.3, z1: zt - len + 0.2, x: 0 },
  };
  const side = rng() < 0.5 ? -1 : 1;
  const turn = rng() < 0.5 ? -1 : 1;
  const start = rng();
  const faster = 1 + H.levelGain * level;

  const spinner = (z: number, s: number, heads: 1 | 2, omega: number, phase: number, n = '') => {
    out.hammers.push({ name: `${id} hammer${n}`, type: 'spin', x: s * H.hubX, z, heads, omega, phase });
    out.boxes.push(
      { name: `${id} hammer base${n}`, kind: 'machine', pos: [s * H.hubX, 0.5, z], half: [H.hubRadius * 0.85, 0.5, H.hubRadius * 0.85], color: YELLOW },
      barrier(`${id}${n}`, z, -s, 1.8),
    );
  };
  const cross = (x: number) => {
    out.zone.x = x;
    out.path.push({ x, z: out.zone.z0, wait: { kind: 'machine', zone: id } }, { x, z: out.zone.z1 });
  };

  switch (kind) {
    case 'hammer':
    case 'hammer2':
      // two heads leave no gap for a team walking against them, so those always sweep along with it
      spinner(zt - 5.3, side, kind === 'hammer' ? 1 : 2, kind === 'hammer' ? turn * faster * H.omega : -side * faster * H.omegaDouble, start * Math.PI * 2);
      cross(-side * 0.45);
      out.cookie = { x: -side * 0.6, z: zt - 9.6 };
      break;
    case 'hammerPair': {
      // one from each side; the second comes round PAIR_LAG after the first, so one good start clears both
      const omega = H.omegaPair * faster;
      const z1 = zt - 5.3;
      const z2 = z1 - 7;
      const a = start * Math.PI * 2;
      const facing = (s: number) => (s > 0 ? Math.PI : 0); // angle at which the head is over the path
      spinner(z1, side, 1, -side * omega, facing(side) - side * a, ' A');
      spinner(z2, -side, 1, side * omega, facing(-side) + side * (a - PAIR_LAG), ' B');
      cross(0);
      out.cookie = { x: 0, z: (z1 + z2) / 2 };
      break;
    }
    case 'hammerSwing': {
      const z = zt - 4;
      out.hammers.push({ name: `${id} hammer`, type: 'swing', x: 0, z, heads: 1, omega: H.swing.omega * faster, phase: start * Math.PI * 2 });
      for (const s of [-1, 1]) {
        out.boxes.push({ name: `${id} hammer post ${s}`, kind: 'machine', pos: [s * 3.75, 1, z], half: [0.3, 1, 0.45], color: YELLOW }, barrier(id, z, s, 4.05));
      }
      cross(0);
      out.cookie = { x: side * 1.2, z: zt - 7.4 };
      break;
    }
    case 'beltBack':
    case 'beltForward':
    case 'beltSide':
    case 'beltReverse':
    case 'beltSplit': {
      const [z0, z1] = [zt - 2.4, zt - 9];
      const X = 3.2;
      const belt = (n: string, x0: number, x1: number, vx: number, vz: number, reverse?: BeltDef['reverse']) =>
        out.belts.push({ name: `${id} belt${n}`, x0, x1, z0, z1, vx, vz, ...(reverse ? { reverse } : {}) });
      if (kind === 'beltBack') belt('', -X, X, 0, B.speed);
      else if (kind === 'beltForward') belt('', -X, X, 0, -B.speed);
      else if (kind === 'beltSide') belt('', -X, X, side * B.sideSpeed, 0);
      else if (kind === 'beltReverse') belt('', -X, X, 0, B.speed, { period: B.reversePeriod, phase: start * B.reversePeriod });
      else {
        belt(' A', -X, 0, 0, side * B.splitSpeed);
        belt(' B', 0, X, 0, -side * B.splitSpeed);
      }
      for (const s of [-1, 1])
        out.boxes.push({ name: `${id} belt rail ${s}`, kind: 'machine', pos: [s * (X + 0.15), 0.5, (z0 + z1) / 2], half: [0.15, 0.5, (z0 - z1) / 2 + 0.25], color: 0x8e939c }, barrier(id, z0 - 0.1, s, X + 0.3));
      const x = kind === 'beltSplit' ? side * 1.6 : 0; // of two belts, the one going your way
      out.zone.x = x;
      out.path.push({ x, z: zt - 0.4 }, { x, z: zt - len + 0.2 });
      out.cookie = { x: kind === 'beltSplit' ? -side * 1.6 : side * 1.9, z: (z0 + z1) / 2 };
      break;
    }
    case 'jet':
    case 'jetAlternate':
    case 'jetSweep':
    case 'jetBursts': {
      const cannon = (n: string, z: number, s: number, phase: number, o: Partial<CannonDef> = {}) => {
        out.cannons.push({ name: `${id} cannon${n}`, x: s * W.hydrantX, z, dir: s > 0 ? -1 : 1, sweep: 0, spray: W.spray, idle: W.idle, phase, ...o });
        out.boxes.push({ name: `${id} hydrant${n}`, kind: 'machine', pos: [s * W.hydrantX, 0.6, z], half: [0.36, 0.6, 0.36], color: 0xd23b3b }, barrier(`${id}${n}`, z, s, W.hydrantX + 0.45));
      };
      if (kind === 'jet') {
        cannon('', zt - 4, side, start * 10);
        out.boxes.push(barrier(id, zt - 4, -side, W.hydrantX + 0.45));
      } else if (kind === 'jetAlternate') {
        const at = start * 10;
        cannon(' A', zt - 4, side, at);
        cannon(' B', zt - 8.6, -side, at - JET_LAG.alternate);
      } else if (kind === 'jetSweep') {
        // always sweeps ahead of the team: against it there would be no gap left on Hard
        cannon('', zt - 5.7, side, start * 10, { sweep: W.sweepAngle, spray: W.sweepSpray, idle: W.idle + 0.6 });
        out.boxes.push(barrier(id, zt - 5.7, -side, W.hydrantX + 0.45));
      } else {
        const at = start * 10;
        for (let i = 0; i < 3; i++) cannon(` ${'ABC'[i]}`, zt - 4 - i * 2.7, i % 2 ? -side : side, at - i * JET_LAG.bursts, { spray: W.burst, idle: W.idle + 0.5 });
      }
      cross(0);
      out.cookie = { x: -side * 2.4, z: zt - len + 1 };
      break;
    }
  }
  return out;
}

/** The second hammer of a pair is this far (rad) behind the first, and later jets this far (s) behind earlier ones: about the time it takes to walk over. */
const PAIR_LAG = 1.75;
const JET_LAG = { alternate: 1.5, bursts: 0.85 };
