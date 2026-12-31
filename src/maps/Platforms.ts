import type { StaticBox } from './GrandmaHouse';
import type { PathPoint } from './Endless';
import type { Quat, Vec3 } from '../core/types';
import { TUNING } from '../config/tuning';

/**
 * ENDLESS PLATFORMS — seesaws, trampolines and moving bridges.
 *
 * This file is pure: what stands where (from the seeded generator) and the geometry of a platform in a given state.
 * Unlike the machines, what a platform is doing depends on who stands on it, so its state cannot follow from the clock:
 * the host works it out (src/sim/PlatformForces.ts) and sends it in the snapshots, a few numbers per platform.
 */
const P: Omit<typeof TUNING.platforms, 'wild'> & { wild: Partial<Record<PlatformKind, number>> } = TUNING.platforms;

export type PlatformKind =
  | 'seesaw' | 'seesawLong' | 'seesawDouble' | 'seesawSide'
  | 'tramp' | 'trampBig' | 'trampDouble' | 'trampAngled'
  | 'bridge' | 'bridgeSide' | 'bridgeLift' | 'bridgeTwo';
export type PlatformFamily = 'seesaw' | 'trampoline' | 'bridge';

export const PLATFORMS: Record<PlatformKind, { family: PlatformFamily; /** m into a run before it can appear */ from: number; length: number }> = {
  seesaw: { family: 'seesaw', from: 150, length: 9.6 },
  tramp: { family: 'trampoline', from: 300, length: 14.8 },
  bridge: { family: 'bridge', from: 450, length: 12 },
  seesawLong: { family: 'seesaw', from: 600, length: 12.4 },
  seesawSide: { family: 'seesaw', from: 600, length: 13.6 },
  trampBig: { family: 'trampoline', from: 600, length: 17.4 },
  trampAngled: { family: 'trampoline', from: 600, length: 14.8 },
  bridgeSide: { family: 'bridge', from: 600, length: 6.2 },
  bridgeLift: { family: 'bridge', from: 600, length: 14.6 },
  bridgeTwo: { family: 'bridge', from: 600, length: 12 },
  seesawDouble: { family: 'seesaw', from: 850, length: 16.2 },
  trampDouble: { family: 'trampoline', from: 850, length: 18.4 },
};
export const PLATFORM_KINDS = Object.keys(PLATFORMS) as PlatformKind[];
export const isPlatform = (kind: string): kind is PlatformKind => kind in PLATFORMS;

// ───────────────────────────── definitions ─────────────────────────────

export interface SeesawDef {
  type: 'seesaw';
  name: string;
  zone: string;
  /** 'pitch' tips along the route, 'roll' tips sideways */
  axis: 'pitch' | 'roll';
  x: number;
  z: number;
  hx: number;
  hz: number;
  /** top of the plank at the pivot */
  height: number;
  max: number; // rad either way
  rest: number; // rad with nobody on it; pitch: + = the end you arrive at is down
  wild: number; // as for trampolines
}

export interface TrampDef {
  type: 'tramp';
  name: string;
  zone: string;
  x: number;
  z: number;
  hx: number;
  hz: number;
  height: number;
  /** where the chair comes down, and on what */
  to: { x: number; z: number; y: number; next: boolean };
  up: number; // m/s
  charge: number; // s of warning
  /** share of the usual shaking: the first one of a kind that people meet is kinder */
  wild: number;
}

export interface FerryDef {
  type: 'ferry';
  name: string;
  zone: string;
  hx: number;
  hz: number;
  /** middle of the deck (y = its top) at every stop; first = where you board, last = where you get off */
  stops: Vec3[];
  legs: number[]; // s for each leg
  wild: number; // as for trampolines
}

export type PlatformDef = SeesawDef | TrampDef | FerryDef;

/** Water between two banks. The ground really has a hole here. */
export interface Pond {
  z0: number; // near bank
  z1: number; // far bank
}

/** The stretch of route a platform takes up (chair centre). */
export interface PlatformZone {
  name: string;
  kind: PlatformKind;
  z0: number;
  z1: number;
}

export interface BuiltPlatform {
  boxes: StaticBox[];
  defs: PlatformDef[];
  ponds: Pond[];
  zone: PlatformZone;
  path: PathPoint[];
  cookie: { x: number; z: number } | null;
}

/** What a ferry is doing. The numbers go over the network. */
export const FERRY = { away: 0, coming: 1, boarding: 2, leaving: 3, riding: 4, arrived: 5 } as const;
/** …and a trampoline. */
export const TRAMP = { idle: 0, charging: 1, spent: 2 } as const;

/** Everything that changes about a platform. `a`: seesaw = angle (rad), trampoline = how far it is pressed (0..1), ferry = place along its stops (0, 1, …). */
export interface PlatformState {
  a: number;
  phase: number;
  t: number;
}

export function restState(d: PlatformDef): PlatformState {
  return { a: d.type === 'seesaw' ? d.rest : d.type === 'tramp' ? 0 : d.stops.length - 1, phase: 0, t: 0 };
}

// ───────────────────────────── geometry ─────────────────────────────

const smooth = (u: number) => u * u * (3 - 2 * u);
/** Place on a leg after `t` of its `T` seconds: gentle start, gentle stop. */
export const ease = (t: number, T: number) => smooth(Math.max(0, Math.min(1, t / T)));

/** Middle of the deck (its top) for a place along the stops. */
export function ferryAt(d: FerryDef, a: number): Vec3 {
  const i = Math.max(0, Math.min(d.stops.length - 2, Math.floor(a)));
  const [p, q] = [d.stops[i]!, d.stops[i + 1]!];
  const u = Math.max(0, Math.min(1, a - i));
  return { x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u, z: p.z + (q.z - p.z) * u };
}

/** Pose of the moving body: middle of a slab `P.thick` deep. */
export function platformPose(d: PlatformDef, a: number): { p: Vec3; q: Quat } {
  const h = P.thick / 2;
  if (d.type === 'seesaw') {
    const [s, c] = [Math.sin(a / 2), Math.cos(a / 2)];
    const [sin, cos] = [Math.sin(a), Math.cos(a)];
    return d.axis === 'pitch'
      ? { p: { x: d.x, y: d.height - h * cos, z: d.z - h * sin }, q: { x: s, y: 0, z: 0, w: c } }
      : { p: { x: d.x + h * sin, y: d.height - h * cos, z: d.z }, q: { x: 0, y: 0, z: s, w: c } };
  }
  const q = { x: 0, y: 0, z: 0, w: 1 };
  if (d.type === 'tramp') return { p: { x: d.x, y: d.height - P.tramp.sink * a - h, z: d.z }, q };
  const at = ferryAt(d, a);
  return { p: { x: at.x, y: at.y - h, z: at.z }, q };
}

/** Height of the walking surface at (x, z), or null beside it. `spare` widens (+) or narrows (-) it. */
export function platformTop(d: PlatformDef, a: number, x: number, z: number, spare = 0): number | null {
  const m = d.type === 'ferry' ? ferryAt(d, a) : { x: d.x, y: d.type === 'tramp' ? d.height - P.tramp.sink * a : d.height, z: d.z };
  if (Math.abs(x - m.x) > d.hx + spare || Math.abs(z - m.z) > d.hz + spare) return null;
  if (d.type !== 'seesaw') return m.y;
  return m.y + Math.tan(a) * (d.axis === 'pitch' ? m.z - z : x - m.x);
}

/** Vertical speed that carries something from height `from` to `to` (both of the same point) with this take-off speed: s in the air. */
export function flightTime(up: number, from: number, to: number): number {
  let y = from;
  let v = up;
  let t = 0;
  const dt = TUNING.fixedDt;
  while (t < 4 && (v > 0 || y > to)) {
    v = fallSpeed(v + TUNING.gravity * dt, y - to);
    y += v * dt;
    t += dt;
  }
  return t;
}

/** The landing is padded: the last bit of the way down nobody falls faster than this (all braked a little before the feet touch). */
export function fallSpeed(v: number, above: number): number {
  const L = P.tramp.cushion;
  return Math.max(v, -Math.sqrt(L.end * L.end + 2 * L.brake * Math.max(0, above - L.early)));
}

// ───────────────────────────── layouts ─────────────────────────────

const YELLOW = 0xffc93c;
const HALF = 9; // half width of the walkable corridor (ENDLESS_HALF; not imported, that would be a circle)

/** Foam barrier from the platform to the fence, so everybody goes over it. */
const barrier = (id: string, z: number, side: number, from: number, to = HALF): StaticBox => {
  const half = (to - from) / 2;
  return { name: `${id} barrier ${z.toFixed(1)} ${side}`, kind: 'barrier', pos: [side * (from + half), 0.55, z], half: [half, 0.55, 0.22], color: YELLOW };
};
/** …with one opening anywhere along it. */
const opening = (id: string, z: number, x: number, half: number): StaticBox[] =>
  [-1, 1].map((s) => {
    const edge = x + s * half;
    const w = (HALF - s * edge) / 2;
    return { name: `${id} barrier ${z.toFixed(1)} ${s}`, kind: 'barrier' as const, pos: [edge + s * w, 0.55, z] as [number, number, number], half: [w, 0.55, 0.22] as [number, number, number], color: YELLOW };
  });
/** A slope whose top runs from height a at z0 to height b at z1 (z0 > z1). */
const slope = (name: string, x: number, hx: number, z0: number, a: number, z1: number, b: number): StaticBox => {
  const run = z0 - z1;
  const ang = Math.atan2(b - a, run);
  const h = 0.15;
  return {
    name, kind: 'machine', floor: true, color: YELLOW, rotX: ang,
    pos: [x, (a + b) / 2 - h * Math.cos(ang), (z0 + z1) / 2 - h * Math.sin(ang)],
    half: [hx, h, Math.hypot(run, b - a) / 2],
  };
};
const slab = (name: string, x: number, hx: number, z0: number, z1: number, top: number, thick = 0.15): StaticBox => ({
  name, kind: 'machine', floor: true, color: YELLOW, pos: [x, top - thick, (z0 + z1) / 2], half: [hx, thick, (z0 - z1) / 2],
});

/** One platform section, laid out from `zt` (its top edge) downwards, like the other Endless templates. */
export function buildPlatform(kind: PlatformKind, zt: number, id: string, rng: () => number): BuiltPlatform {
  const len = PLATFORMS[kind].length;
  const zone: PlatformZone = { name: id, kind, z0: zt, z1: zt - len };
  const out: BuiltPlatform = { boxes: [], defs: [], ponds: [], zone, path: [], cookie: null };
  const side = rng() < 0.5 ? -1 : 1;
  const wild = P.wild[kind] ?? 1;

  const plank = (n: string, z: number, hz: number, max: number) => {
    // at full tilt the low end meets the ground
    const height = hz * Math.sin(max) + P.seesaw.lip;
    out.defs.push({ type: 'seesaw', name: `${id} seesaw${n}`, zone: id, axis: 'pitch', x: 0, z, hx: P.seesaw.halfWidth, hz, height, max, rest: max * P.seesaw.rest, wild });
    // (short ones for the second: they lead onto it, and whoever hopped off the side of the first can walk round them)
    for (const s of [-1, 1]) out.boxes.push(barrier(`${id}${n}`, z + hz + 0.32, s, P.seesaw.halfWidth - 0.12, n === ' B' ? 2.8 : HALF));
  };
  /** just past the middle: stand here until the far end has come down */
  const over = (n: string, z: number): PathPoint => ({ x: 0, z: z - P.seesaw.past, wait: { kind: 'platform', platform: `${id} seesaw${n}`, until: 'tip' } });
  /** a ramp with a soft kerb along both sides, and barriers in front of it: nobody ends up beside it */
  const ramp = (n: string, x: number, hx: number, z0: number, a: number, z1: number, b: number) => {
    const top = slope(`${id} ramp ${n}`, x, hx, z0, a, z1, b);
    const up = 0.15 + P.seesaw.kerb / 2;
    out.boxes.push(top);
    for (const s of [-1, 1])
      out.boxes.push({
        ...top, name: `${id} kerb ${n} ${s}`, half: [0.1, P.seesaw.kerb / 2, top.half[2]],
        pos: [x + s * (hx - 0.12), top.pos[1] + up * Math.cos(top.rotX!), top.pos[2] + up * Math.sin(top.rotX!)],
      });
  };
  const T = P.tramp;
  const bed = (n: string, x: number, z: number, h: number, to: TrampDef['to'], up: number, charge: number) => {
    // the padding stands up along the sides: one leaves this by flying, not by stepping into the pond
    for (const s of [-1, 1]) out.boxes.push({ name: `${id} padding${n} ${s}`, kind: 'machine', floor: true, color: YELLOW, pos: [x + s * (h + 0.02), T.height + P.seesaw.kerb / 2 - 0.1, z], half: [0.1, P.seesaw.kerb / 2 + 0.1, h] });
    out.defs.push({ type: 'tramp', name: `${id} trampoline${n}`, zone: id, x, z, hx: h, hz: h, height: T.height, to, up, charge, wild });
  };
  const F = P.ferry;
  /** z of the deck's middle when it lies against the near / far bank of a pond */
  const near = (p: Pond) => p.z0 - F.hz - F.gap;
  const far = (p: Pond) => p.z1 + F.hz + F.gap;
  const ferry = (pond: Pond, stops: Vec3[], legs: number[]) => {
    out.ponds.push(pond);
    out.defs.push({ type: 'ferry', name: `${id} bridge`, zone: id, hx: F.hx, hz: F.hz, stops, legs, wild });
    const [a, b] = [stops[0]!, stops[stops.length - 1]!];
    out.boxes.push(...opening(`${id} near`, pond.z0 + 0.25, a.x, F.hx - 0.12));
    if (b.y < 0.1) out.boxes.push(...opening(`${id} far`, pond.z1 - 0.25, b.x, F.hx + 0.1));
    out.path.push(
      { x: a.x, z: pond.z0 + 2.7, wait: { kind: 'platform', platform: `${id} bridge`, until: 'board' } },
      { x: a.x, z: a.z, wait: { kind: 'platform', platform: `${id} bridge`, until: 'arrive' } },
      { x: b.x, z: pond.z1 - 2.6, past: true },
    );
  };

  switch (kind) {
    case 'seesaw': {
      const z = zt - 0.6 - 4.2;
      plank('', z, 4.2, P.seesaw.max);
      out.path.push({ x: 0, z: zt - 0.2 }, over('', z), { x: 0, z: zt - len, past: true });
      out.cookie = { x: 0, z };
      break;
    }
    case 'seesawLong': {
      const z = zt - 0.6 - 5.6;
      plank('', z, 5.6, P.seesaw.maxLong);
      out.path.push({ x: 0, z: zt - 0.2 }, over('', z), { x: 0, z: zt - len, past: true });
      out.cookie = { x: side * 0.6, z };
      break;
    }
    case 'seesawDouble': {
      const [a, b] = [zt - 0.6 - 3.5, zt - 0.6 - 3.5 - 7.9];
      plank(' A', a, 3.5, P.seesaw.maxShort);
      plank(' B', b, 3.5, P.seesaw.maxShort);
      out.path.push({ x: 0, z: zt - 0.2 }, over(' A', a), { x: 0, z: (a + b) / 2 }, over(' B', b), { x: 0, z: zt - len, past: true });
      out.cookie = { x: 0, z: (a + b) / 2 };
      break;
    }
    case 'seesawSide': {
      const S = P.seesaw.side;
      const top = zt - 0.3;
      const z = top - S.ramp - S.hz;
      ramp('up', 0, S.hx, top, 0, z + S.hz, S.height);
      ramp('down', 0, S.hx, z - S.hz, S.height, z - S.hz - S.ramp, 0);
      out.defs.push({ type: 'seesaw', name: `${id} seesaw`, zone: id, axis: 'roll', x: 0, z, hx: S.hx, hz: S.hz, height: S.height, max: S.max, rest: 0, wild });
      for (const s of [-1, 1]) out.boxes.push(barrier(id, top + 0.25, s, S.hx - 0.12));
      out.path.push({ x: 0, z: zt }, { x: 0, z }, { x: 0, z: zt - len, past: true });
      out.cookie = { x: side * 0.7, z };
      break;
    }
    case 'tramp':
    case 'trampBig':
    case 'trampAngled': {
      const big = kind === 'trampBig';
      const h = big ? T.halfBig : T.half;
      const gap = big ? 3.2 : 2.2;
      const pad = big ? 2.7 : 2.4;
      const x = kind === 'trampAngled' ? -side * T.aside : 0;
      const top = zt - 0.2;
      const z = top - T.ramp - h;
      const landing = { x: -x, z: z - h - gap - pad, y: T.pad, next: false };
      out.ponds.push({ z0: z + h + 0.05, z1: landing.z + pad });
      ramp('up', x, h, top, 0, z + h, T.height);
      out.boxes.push(...opening(id, top + 0.25, x, h - 0.12), slab(`${id} landing pad`, -x, pad + 0.2, landing.z + pad, landing.z - pad, T.pad));
      bed('', x, z, h, landing, big ? T.upBig : T.up, big ? T.chargeBig : T.charge);
      out.path.push({ x, z: zt + 1.4 }, { x, z, wait: { kind: 'platform', platform: `${id} trampoline`, until: 'bounce' } }, { x: -x, z: zt - len, past: true });
      out.cookie = { x: -x * 0.9, z: landing.z };
      break;
    }
    case 'trampDouble': {
      const h = T.half;
      const top = zt - 0.1;
      const a = top - T.rampShort - h;
      const b = a - 2 * h - 0.9;
      const landing = { x: 0, z: b - h - 0.9 - 2.4, y: T.pad, next: false };
      out.ponds.push({ z0: a + h + 0.05, z1: landing.z + 2.4 });
      ramp('up', 0, h, top, 0, a + h, T.height);
      out.boxes.push(...opening(id, top + 0.25, 0, h - 0.12), slab(`${id} landing pad`, 0, 2.6, landing.z + 2.4, landing.z - 2.4, T.pad));
      bed(' A', 0, a, h, { x: 0, z: b, y: T.height, next: true }, T.upShort, T.charge);
      bed(' B', 0, b, h, landing, T.upShort, T.chargeAgain);
      out.path.push(
        { x: 0, z: zt + 1.4 },
        { x: 0, z: a, wait: { kind: 'platform', platform: `${id} trampoline A`, until: 'bounce' } },
        { x: 0, z: b, wait: { kind: 'platform', platform: `${id} trampoline B`, until: 'bounce' } },
        { x: 0, z: zt - len, past: true },
      );
      break;
    }
    case 'bridge': {
      const pond = { z0: zt - 0.5, z1: zt - 11.5 };
      ferry(pond, [{ x: 0, y: F.top, z: near(pond) }, { x: 0, y: F.top, z: far(pond) }], [F.straight]);
      break;
    }
    case 'bridgeSide': {
      const pond = { z0: zt - 0.5, z1: zt - 0.5 - 2 * (F.hz + F.gap) };
      ferry(pond, [{ x: side * F.aside, y: F.top, z: near(pond) }, { x: -side * F.aside, y: F.top, z: near(pond) }], [F.sideways]);
      break;
    }
    case 'bridgeLift': {
      const pond = { z0: zt - 0.5, z1: zt - 0.5 - 2 * (F.hz + F.gap) };
      ferry(pond, [{ x: 0, y: F.top, z: near(pond) }, { x: 0, y: F.lift + F.top, z: near(pond) }], [F.up]);
      const deck = pond.z1 - 2.3;
      const down = deck - F.lift / Math.tan(P.ferry.slope);
      out.boxes.push(
        { ...slab(`${id} terrace`, 0, HALF, pond.z1, deck, F.lift, F.lift / 2), kind: 'ramp', color: 0xc48b55 },
        { ...slope(`${id} ramp down`, 0, HALF, deck, F.lift, down, 0), kind: 'ramp', color: 0xb07a4a },
        // the wall of the terrace is only open where the lift comes up
        ...opening(`${id} far`, pond.z1 - 0.25, 0, F.hx + 0.1).map((b) => ({ ...b, pos: [b.pos[0], F.lift + 0.55, b.pos[2]] as [number, number, number] })),
      );
      out.path.push({ x: 0, z: zt - len, past: true });
      break;
    }
    case 'bridgeTwo': {
      const pond = { z0: zt - 0.5, z1: zt - 11.5 };
      const x = side * F.asideTwo;
      ferry(pond, [{ x, y: F.top, z: near(pond) }, { x, y: F.top, z: far(pond) }, { x: -x, y: F.top, z: far(pond) }], [F.straight, F.sidewaysTwo]);
      break;
    }
  }
  return out;
}
