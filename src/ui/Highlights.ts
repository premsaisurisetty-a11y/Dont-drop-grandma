import type { Simulation } from '../sim/Simulation';
import type { IconName } from './icons';

export interface Highlight {
  icon: IconName;
  text: string;
  score: number;
}

/** Shortest stretch without a drop that is worth mentioning (m). */
const GOOD_STRETCH = 80;

/**
 * Remembers what really happened in this run so the result screen can show its best moment.
 * It only listens: every line below comes from a simulation event or a value the simulation counted,
 * and when nothing special happened there is no highlight at all.
 */
export class Highlights {
  private moments: Highlight[] = [];
  private lastTime = 0;
  private stretchFrom = 0;
  private bestStretch = 0;
  private closeCalls = 0;
  private catches = 0;

  constructor(private sim: Simulation) {
    const ev = sim.events;
    const place = () => (sim.course === 'endless' && sim.distance >= 5 ? ` at ${Math.floor(sim.distance)} m` : '');
    ev.on('caught', ({ timeLeft, lastSecond, practice }) => {
      if (practice) return;
      this.catches++;
      if (lastSecond) this.add('bolt', `Caught Grandma with ${Math.max(0.1, timeLeft).toFixed(1)} s to spare${place()}`, 100 - timeLeft * 20);
      else this.add('hands', `Emergency catch${place()}`, 45);
    });
    ev.on('nearMiss', ({ what }) => {
      this.closeCalls++;
      const [name, icon, score]: [string, IconName, number] = what === 'lorry' ? ['A lorry', 'lorry', 62] : what === 'bike' ? ['A motorbike', 'bike', 58] : what === 'hammer' ? ['A giant foam hammer', 'bolt', 60] : ['A car', 'car', 56];
      this.add(icon, `${name} missed you by a whisker${place()}`, score);
    });
    ev.on('wig', ({ state }) => state === 'rescued' && this.add('wig', `Rescued the flying wig${place()}`, 80));
    ev.on('cookie', ({ count, total }) => sim.course === 'story' && count === total && this.add('cookie', 'Found every single cookie', 75));
    ev.on('fall', () => this.closeStretch());
  }

  private add(icon: IconName, text: string, score: number): void {
    this.moments.push({ icon, text, score });
  }

  private closeStretch(): void {
    this.bestStretch = Math.max(this.bestStretch, this.sim.distance - this.stretchFrom);
    this.stretchFrom = this.sim.distance;
  }

  reset(): void {
    this.moments = [];
    this.stretchFrom = this.bestStretch = this.closeCalls = this.catches = 0;
  }

  /** Once per frame: a run's clock going back to the start means a new run has begun. */
  update(): void {
    if (this.sim.time < this.lastTime - 0.5) this.reset();
    this.lastTime = this.sim.time;
  }

  /** The best thing that happened, or null for an uneventful run. */
  best(): Highlight | null {
    const list = [...this.moments];
    const stretch = Math.floor(Math.max(this.bestStretch, this.sim.distance - this.stretchFrom));
    if (this.sim.course === 'endless' && stretch >= GOOD_STRETCH) list.push({ icon: 'road', text: `${stretch} m without a single drop`, score: 50 + Math.min(35, stretch / 12) });
    if (this.catches >= 2) list.push({ icon: 'hands', text: `${this.catches} emergency catches in one run`, score: 60 + this.catches * 5 });
    if (this.closeCalls >= 2) list.push({ icon: 'car', text: `${this.closeCalls} close shaves in one run`, score: 60 + this.closeCalls * 4 });
    return list.sort((a, b) => b.score - a.score)[0] ?? null;
  }
}
