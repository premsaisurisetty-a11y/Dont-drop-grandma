import { TUNING as T } from '../config/tuning';
import type { Simulation } from './Simulation';

/**
 * The first-run tutorial: a headless state machine that watches what the player actually does.
 * It never blocks movement and shows no screens; the HUD turns `step` into one short line.
 * Solo only. While it runs, Grandma's surprises are off and drops are practice (no life lost).
 */
export type TutorialStep = 'approach' | 'grab' | 'team' | 'turn' | 'steady' | 'obstacle' | 'catch' | 'done';
export const TUTORIAL_STEPS: TutorialStep[] = ['approach', 'grab', 'team', 'turn', 'steady', 'obstacle', 'catch'];

/** Where the lessons happen on the active course (chair z, moving towards -Z). */
export interface TutorialMarks {
  /** past the thing to steer around */
  turnZ: number;
  /** the first timed hazard: from here on, wait for a gap */
  obstacleZ: number;
  /** clear of it */
  clearZ: number;
}

export class Tutorial {
  step: TutorialStep = 'approach';
  /** seconds spent in the current step (sim time) */
  stepTime = 0;
  /** seconds since the tutorial began */
  time = 0;
  /** when each step was completed (s), for the playtest log and tests */
  readonly completedAt: Partial<Record<TutorialStep, number>> = {};
  practiceMisses = 0;
  private steadyHeld = 0;
  private steered = false;
  private calm = 0;
  private startZ: number;

  constructor(
    private sim: Simulation,
    readonly marks: TutorialMarks,
  ) {
    this.startZ = sim.level.start.z;
  }

  get index(): number {
    return this.step === 'done' ? TUTORIAL_STEPS.length : TUTORIAL_STEPS.indexOf(this.step);
  }

  private advance(): void {
    this.completedAt[this.step] = this.time;
    const next = TUTORIAL_STEPS[this.index + 1] ?? 'done';
    this.step = next;
    this.stepTime = 0;
    this.sim.events.emit('tutorial', { step: next });
  }

  /** Called by the sim once per tick while playing. */
  update(dt: number): void {
    const sim = this.sim;
    const me = sim.human;
    const c = sim.chair.translation();
    this.time += dt;
    this.stepTime += dt;
    const together = sim.carriers().length >= Math.min(2, sim.players.length) && !!me.handle;
    if (Math.abs(c.x) > T.onboarding.steerDistance) this.steered = true;
    switch (this.step) {
      case 'approach': {
        const p = me.body.translation();
        const near = T.chair.handles.some((h) => {
          const w = sim.handleWorld(h.id);
          return sim.isHandleFree(h.id) && Math.hypot(w.x - p.x, w.z - p.z) < T.onboarding.approachRange;
        });
        if (me.handle || near) this.advance();
        break;
      }
      case 'grab':
        if (me.handle) this.advance();
        break;
      case 'team':
        if (together && this.startZ - c.z > T.onboarding.teamDistance) this.advance();
        break;
      case 'turn':
        if (together && c.z < this.marks.turnZ && this.steered) this.advance();
        break;
      case 'steady':
        if (together && me.input.stabilise) this.steadyHeld += dt;
        // carried on without it? Don't nag: the catch lesson needs the same button
        if (this.steadyHeld >= T.onboarding.steadyHold || c.z < this.marks.clearZ) this.advance();
        break;
      case 'obstacle':
        if (c.z < this.marks.clearZ) this.advance();
        break;
      case 'catch': {
        if (sim.grandma.emergency) {
          this.calm = 0;
          break;
        }
        this.calm = together && sim.tiltDeg < 7 ? this.calm + dt : 0;
        if (this.calm > T.onboarding.calmBeforeSlip) {
          this.calm = 0;
          sim.practiceSlip();
        }
        break;
      }
    }
  }

  /** The sim reports how the practice slip went. */
  onPractice(caught: boolean): void {
    if (this.step !== 'catch') return;
    if (caught) this.advance();
    else if (++this.practiceMisses >= T.onboarding.maxPracticeMisses) this.advance(); // never a wall
  }
}
