import { TUNING as T } from '../config/tuning';

/** How many simulation steps a tap on JUMP is remembered for. */
export const JUMP_BUFFER_STEPS = Math.round(T.player.jumpBuffer / T.fixedDt);

/**
 * Remembers a tap on JUMP long enough for the simulation to see it.
 *
 * Input is read when a frame is drawn. On a slow frame a quick tap can begin and end before the next
 * read, and looking only at "is the key down now?" would miss it. The simulation still decides
 * whether a jump is possible, and its jump cooldown is longer than this memory, so one tap can never
 * become two jumps.
 */
export class JumpBuffer {
  private left = 0;

  /** The key or button went down (not auto-repeat). */
  press(): void {
    this.left = JUMP_BUFFER_STEPS;
  }

  /** Once per simulation step: should this step ask for a jump? */
  step(held: boolean): boolean {
    if (this.left === 0) return held;
    this.left--;
    return true;
  }

  clear(): void {
    this.left = 0;
  }
}
