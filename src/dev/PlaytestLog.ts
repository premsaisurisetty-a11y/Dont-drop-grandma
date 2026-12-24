import type { Simulation } from '../sim/Simulation';

/**
 * Notes the numbers docs/PLAYTEST.md asks for (time to first grab / checkpoint, drops and causes)
 * for the current session, on this device only. Nothing is sent anywhere.
 */
export class PlaytestLog {
  startedAt: number | null = null;
  firstGrab: number | null = null;
  firstCheckpoint: number | null = null;
  drops: { at: number; cause: string; missedCatch: boolean; what?: string }[] = [];
  catches = 0;
  tutorial: Record<string, number> = {};
  tutorialResult: 'running' | 'done' | 'skipped' | 'off' = 'off';
  bestDistance = 0;

  constructor(
    private sim: Simulation,
    private now: () => number = () => performance.now(),
  ) {
    const ev = sim.events;
    ev.on('grab', ({ playerId }) => {
      if (playerId === sim.localIndex) this.firstGrab ??= this.elapsed();
    });
    ev.on('checkpoint', () => (this.firstCheckpoint ??= this.elapsed()));
    ev.on('fall', (d) => this.drops.push({ at: this.elapsed(), cause: d.cause, missedCatch: d.missedCatch, ...(d.what ? { what: d.what } : {}) }));
    ev.on('caught', ({ practice }) => {
      if (!practice) this.catches++;
    });
    ev.on('tutorial', ({ step }) => {
      this.tutorialResult = step === 'done' || step === 'skipped' ? step : 'running';
      this.tutorial[step] ??= this.elapsed();
    });
  }

  /** Play was pressed for the first time this session. */
  begin(): void {
    this.startedAt ??= this.now();
  }

  /** seconds of real time since Play */
  private elapsed(): number {
    return this.startedAt === null ? 0 : Math.round((this.now() - this.startedAt) / 100) / 10;
  }

  summary(): Record<string, unknown> {
    this.bestDistance = Math.max(this.bestDistance, Math.floor(this.sim.distance));
    return {
      firstGrabSeconds: this.firstGrab,
      firstCheckpointSeconds: this.firstCheckpoint,
      drops: this.drops,
      catches: this.catches,
      tutorial: this.tutorialResult,
      tutorialSteps: this.tutorial,
      difficulty: this.sim.difficulty,
      route: this.sim.course,
      team: this.sim.players.map((p) => (p.isAI ? 'bot' : 'human')).join('+'),
      furthestMetres: this.bestDistance,
      sessionSeconds: this.elapsed(),
    };
  }
}
