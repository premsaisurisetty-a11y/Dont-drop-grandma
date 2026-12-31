/**
 * Works out why Grandma was dropped, from what the simulation actually saw happen.
 *
 * Every bit of "slip" Grandma gains is blamed on whatever was disturbing the chair at that moment
 * (a vehicle, a lost grip, a wall, a sneeze…). If nothing in particular was, the honest answer is
 * "the chair tilted too far". When she falls, the source that contributed most is the cause.
 * Pure bookkeeping: it never influences the physics.
 */
export type DropCause =
  | 'traffic' // a car, lorry or bike hit a carrier or the chair
  | 'hazard' // toy truck, ball, lamp, door, foam hammer, water jet
  | 'collision' // the chair bumped furniture, a wall, a stall…
  | 'lostGrip' // a carrier's grip ran out or the handle was pulled away
  | 'letGo' // a carrier let go on purpose
  | 'platform' // a seesaw tipped, a landing, a bridge that set off, the duck pond
  | 'belt' // two conveyor belts pulled the carriers apart
  | 'tantrum' // slipper tantrum at max rage
  | 'surprise' // sneeze, shift, reach…
  | 'jump' // tilted in or just after a jump
  | 'sprint' // tilted while sprinting
  | 'tilt'; // tilted too far, nothing else to blame

export interface DropInfo {
  cause: DropCause;
  /** the emergency-catch window opened and ran out (otherwise she was thrown straight out) */
  missedCatch: boolean;
  /** vehicle / hazard / obstacle / surprise involved, when there is one */
  what?: string;
  /** player slot involved (who was hit, lost grip, let go…) */
  playerId?: number;
  /** chair tilt when it happened, degrees */
  tilt: number;
}

export interface Disturbance {
  cause: DropCause;
  what?: string;
  playerId?: number;
}

/** How long (s) after it happened an event still counts as the reason the chair is unsteady. */
export const BLAME_WINDOW: Partial<Record<DropCause, number>> = {
  traffic: 2.2,
  hazard: 2.2,
  lostGrip: 2.5,
  letGo: 2,
  platform: 1.1,
  belt: 1.2,
  collision: 1.5,
  tantrum: 0.6,
  surprise: 0.8,
  jump: 0.9,
  sprint: 0.4,
};

/** Most specific first: a lorry that knocks someone off a handle is "traffic", not "lost grip". */
const ORDER: DropCause[] = ['traffic', 'hazard', 'lostGrip', 'letGo', 'belt', 'platform', 'tantrum', 'collision', 'surprise', 'jump', 'sprint'];

export class DropTracker {
  private last = new Map<DropCause, { t: number; d: Disturbance }>();
  private blame = new Map<DropCause, { amount: number; d: Disturbance }>();

  reset(): void {
    this.last.clear();
    this.blame.clear();
  }

  /** Something happened that can upset the chair. */
  note(cause: DropCause, t: number, extra: Omit<Disturbance, 'cause'> = {}): void {
    this.last.set(cause, { t, d: { cause, ...extra } });
  }

  /** What is upsetting the chair right now. */
  current(t: number): Disturbance {
    for (const c of ORDER) {
      const e = this.last.get(c);
      if (e && t - e.t <= BLAME_WINDOW[c]!) return e.d;
    }
    return { cause: 'tilt' };
  }

  /** Grandma's slip changed by `delta`: blame a rise on `d`, or fade all blame as she settles. */
  slip(delta: number, value: number, d: Disturbance): void {
    if (delta > 0) {
      const b = this.blame.get(d.cause);
      if (b) {
        b.amount += delta;
        b.d = d;
      } else this.blame.set(d.cause, { amount: delta, d });
    } else if (value <= 0) this.blame.clear();
    else if (delta < 0) {
      const k = value / (value - delta);
      for (const b of this.blame.values()) b.amount *= k;
    }
  }

  /** The biggest contributor to the current slide. */
  main(t: number): Disturbance {
    let best: { amount: number; d: Disturbance } | null = null;
    for (const b of this.blame.values()) if (!best || b.amount > best.amount) best = b;
    return best?.d ?? this.current(t);
  }

  resolve(t: number, tilt: number, missedCatch: boolean): DropInfo {
    // thrown straight out: whatever is upsetting the chair this instant; a missed catch: whatever slid her there
    const now = this.current(t);
    const d = missedCatch || now.cause === 'tilt' ? this.main(t) : now;
    return { ...d, missedCatch, tilt: Math.round(tilt) };
  }
}
