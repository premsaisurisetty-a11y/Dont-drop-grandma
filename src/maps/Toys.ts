import { TUNING as T } from '../config/tuning';
import type { ToyKind } from '../config/toys';
import type { MoverDef } from './GrandmaHouse';
import { moverPose } from './Movers';

/**
 * The toy truck and the beach balls of Endless, as pure functions of the shared hazard clock: where they are, which
 * way they are going, and whether a team would get past. Story has a truck and balls of its own, which are not marked as
 * toys and don't come through here.
 */

/** Half the width and half the length of a team carrying the chair (m), shoulders included. */
const HALF_WIDTH = Math.max(...T.chair.handles.map((h) => Math.abs(h.x))) + T.player.radius;
export const HALF_LENGTH = Math.max(...T.chair.handles.map((h) => Math.abs(h.z))) + T.player.standOffset + T.player.radius;

export interface ToyZone {
  name: string;
  what: ToyKind;
  /** along the route: lanes are ±`half` deep around each of these (m) */
  lanes: number[];
  half: number;
  /** painted on the ground: whoever walks in front stops here */
  line: number;
  /** the middle of the chair when the ones in front stand at the line */
  wait: number;
  /** the middle of the chair once everybody is past */
  clear: number;
  /** half the width they cover */
  amp: number;
}

/** How fast the toys run: one number for all, or one for each kind. */
export type Pace = number | Readonly<Record<ToyKind, number>>;
const paceFor = (d: MoverDef, pace: Pace): number => (typeof pace === 'number' ? pace : d.toy ? pace[d.toy] : 1);

export const isToy = (d: MoverDef): d is MoverDef & { toy: ToyKind } => d.toy !== undefined;

/** Half the size of a toy: along its way, and along the route (m). */
export const toyHalf = (d: MoverDef): [number, number] => ('box' in d.shape ? [d.shape.box[0], d.shape.box[2]] : [d.shape.ball, d.shape.ball]);

export function toyZone(id: string, movers: MoverDef[]): ToyZone | null {
  const toys = movers.filter(isToy);
  if (!toys.length) return null;
  const lanes = toys.map((m) => (m.motion.type === 'sweepX' ? m.motion.z : 0));
  const half = toyHalf(toys[0]!)[1];
  const line = Math.max(...lanes) + half + T.toys.lineGap;
  const motion = toys[0]!.motion;
  return { name: id, what: toys[0]!.toy, lanes, half, line, wait: line + HALF_LENGTH, clear: Math.min(...lanes) - half - HALF_LENGTH - 0.1, amp: motion.type === 'sweepX' ? motion.amp : 0 };
}

/** Counts up every time a toy turns round: one number for one run across the path. */
export function toyPass(d: MoverDef, t: number, pace: Pace): number {
  const m = d.motion;
  return m.type === 'sweepX' ? Math.floor((t * paceFor(d, pace) * m.omega + (m.phase ?? 0)) / Math.PI + 0.5) : 0;
}

/**
 * Seconds until the toy reaches somebody standing at `x` (0 = it is there now), or null when it is on its way out and
 * has to turn round first.
 */
export function toyArrives(d: MoverDef, t: number, pace: Pace, x: number, width = HALF_WIDTH): number | null {
  const scale = paceFor(d, pace);
  const { p, v } = moverPose(d, t, scale);
  const reach = toyHalf(d)[0] + width;
  const gap = Math.abs(p.x - x) - reach;
  if (gap <= 0) return 0;
  if (Math.sign(x - p.x) !== Math.sign(v.x)) return null;
  for (let s = 0.05; s < 4; s += 0.05) if (Math.abs(moverPose(d, t + s, scale).p.x - x) <= reach) return s;
  return null;
}

/**
 * If the whole team set off now from `fromZ`, straight along `x`, would no toy touch anybody before they are out at `toZ`?
 * The same promise the machines make: quick off the mark or a beat late, it has to work out either way.
 */
export function toysClear(movers: MoverDef[], now: number, pace: Pace, x: number, fromZ: number, toZ: number, speed: number = T.machines.crossing.speed): boolean {
  const { start: starts, margin } = T.machines.crossing;
  const toys = movers.filter(isToy).map((d) => ({ d, scale: paceFor(d, pace), h: toyHalf(d), z: d.motion.type === 'sweepX' ? d.motion.z : 0 }));
  for (const start of starts) {
    const need = start + Math.max(0, fromZ - toZ) / speed;
    for (let t = 0; t <= need; t += 0.05) {
      const z = fromZ - speed * Math.max(0, t - start);
      for (const { d, scale, h, z: lane } of toys)
        if (Math.abs(lane - z) < h[1] + HALF_LENGTH + margin && Math.abs(moverPose(d, now + t, scale).p.x - x) < h[0] + HALF_WIDTH + margin) return false;
    }
  }
  return true;
}
