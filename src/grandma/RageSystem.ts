import { TUNING } from '../config/tuning';

export interface RageFactors {
  tiltDeg: number;
  carried: boolean;
  speed: number;
}

/** Grandma's rage, 0..100. Pure apart from its own value. */
export class RageSystem {
  value = 0;

  add(amount: number): void {
    this.value = Math.max(0, Math.min(100, this.value + amount));
  }

  update(f: RageFactors, dt: number): void {
    const r = TUNING.rage;
    if (f.tiltDeg > r.tiltStartDeg) this.add(((f.tiltDeg - r.tiltStartDeg) / 10) * r.tiltPerSec * dt);
    else if (f.carried && f.speed > 0.5 && f.tiltDeg < 6) this.add(-r.smoothDecay * dt);
  }

  /** 0 relaxed, 1 complaining, 2 unpredictable, 3 tantrum */
  get stage(): 0 | 1 | 2 | 3 {
    if (this.value > 75) return 3;
    if (this.value > 50) return 2;
    if (this.value > 25) return 1;
    return 0;
  }

  /** Multiplier for the chair's self-levelling: an angry Grandma squirms. */
  get steadiness(): number {
    const t = Math.max(0, (this.value - 50) / 50);
    return 1 - t * (1 - TUNING.carry.rageWeaken);
  }
}
