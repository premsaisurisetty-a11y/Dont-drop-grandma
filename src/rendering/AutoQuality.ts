/**
 * "Auto" graphics: watches how fast frames really arrive and picks one of a few quality steps.
 * No Three.js and no DOM in here, so the rules can be tested with made-up frame rates.
 *
 * The rules are there to make it settle and stay put:
 *  - it needs two slow readings in a row to go down, and ten good seconds to go back up;
 *  - a step up that turns out too slow is undone and never tried again this session;
 *  - if going down doesn't make frames faster, the graphics aren't what is slow (a phone in battery saver
 *    is held at 30, say), so the picture is given back and left alone.
 */
export const AUTO_STEPS = 5; // 0 = best … 4 = the same as "Low"
/** seconds of play behind each reading */
export const READING_S = 2;
const SLOW = 42;
const VERY_SLOW = 22;
const GOOD = 56;
const GOOD_READINGS = 5;
/** a step down has to win at least this much, or it wasn't worth it */
const WORTH_IT = 1.07;

export class AutoQuality {
  private frames = 0;
  private seconds = 0;
  private slow = 0;
  private good = 0;
  /** readings to throw away after a change, a load or a pause (shaders compile, textures upload) */
  private settling = 1;
  /** best step still worth trying */
  private ceiling = 0;
  private climbedFrom = -1;
  /** where the current way down began, and how fast it was there */
  private descent: { from: number; fps: number; tried: number } | null = null;
  /** going down doesn't help on this device */
  private notTheGraphics = false;

  constructor(public step = 0) {
    this.step = Math.max(0, Math.min(AUTO_STEPS - 1, Math.round(step) || 0));
  }

  /** Something else is about to cost time (a new course, back from a pause): don't judge that. */
  settle(): void {
    this.settling = Math.max(this.settling, 1);
    this.frames = this.seconds = 0;
  }

  /** Call for every frame of play. Returns true when the step has changed. */
  frame(dt: number): boolean {
    this.frames++;
    this.seconds += dt;
    if (this.seconds < READING_S) return false;
    const fps = this.frames / this.seconds;
    this.frames = this.seconds = 0;
    if (this.settling > 0) {
      this.settling--;
      return false;
    }
    return this.reading(fps);
  }

  private to(step: number): boolean {
    this.step = step;
    this.slow = this.good = 0;
    this.settling = 1;
    return true;
  }

  private reading(fps: number): boolean {
    // did the last step down buy anything?
    if (this.descent) {
      const d = this.descent;
      if (fps >= d.fps * WORTH_IT) this.descent = null;
      else if (++d.tried >= 2 && fps > VERY_SLOW) {
        this.descent = null;
        this.notTheGraphics = true;
        return this.to(d.from);
      }
    }
    if (fps < SLOW) {
      this.good = 0;
      if (this.notTheGraphics && fps > VERY_SLOW) return false;
      if (++this.slow < (fps < VERY_SLOW ? 1 : 2) || this.step >= AUTO_STEPS - 1) return false;
      if (this.climbedFrom > this.step) this.ceiling = this.climbedFrom; // tried it, too slow: not again
      this.climbedFrom = -1;
      this.descent ??= { from: this.step, fps, tried: 0 };
      return this.to(Math.max(this.step + 1, this.ceiling));
    }
    this.slow = 0;
    if (fps < GOOD) {
      this.good = 0;
      return false;
    }
    if (++this.good < GOOD_READINGS || this.step <= this.ceiling) return false;
    this.climbedFrom = this.step;
    this.descent = null;
    return this.to(this.step - 1);
  }
}
