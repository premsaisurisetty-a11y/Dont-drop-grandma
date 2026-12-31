import type { GameEvents } from '../core/types';
import { MACHINES } from '../maps/Machines';
import type { Simulation } from '../sim/Simulation';
import type { IconName } from './icons';
import type { Lesson } from './MachineCoach';

/** What may interrupt what. Equal or higher replaces what is on screen; "praise" only ever fills silence. */
export const RANK = { praise: 0, place: 1, moment: 2, trouble: 3, news: 4 } as const;
export type Rank = keyof typeof RANK;

/** Praise waits for this much quiet after the last big word, and no line comes back sooner than its own time (s). */
export const QUIET = 2.5;
const AGAIN: Record<string, number> = { 'PERFECT TIMING!': 22, 'WHAT A TEAM!': 22, 'WHO’S DRIVING?': 16, 'NOT AGAIN!': 8 };
const SHOWN = 1.6;

/**
 * Decides which big word is on the screen: one at a time, short, and never while she is slipping (the emergency banner
 * says what to do, and that matters more). It reads the simulation and its events, on the host and on guests alike.
 */
export class Cheers {
  private left = 0;
  private quiet = QUIET;
  private rank = -1;
  private clock = 0;
  private said = new Map<string, number>();
  private lastBonk = -Infinity;
  private torn = 0;
  private spun = 0;
  private visit: { name: string; family: Lesson; kind: string; touched: boolean; tilt: number; z1: number } | null = null;

  constructor(private sim: Simulation, private put: (text: string, ic?: IconName) => void) {
    const touched = () => this.visit && (this.visit.touched = true);
    for (const e of ['knockback', 'bonk', 'walloped', 'soaked', 'emergency'] as (keyof GameEvents)[]) sim.events.on(e, touched);
    sim.events.on('platform', ({ what }) => {
      if (sim.impact.flair <= 0) return;
      if (what === 'launch') this.say('UP WE GO!', 'moment');
      else if (what === 'land' && sim.tiltDeg < 9 && sim.carriers().length === sim.players.length) this.say('PERFECT LANDING!', 'praise', 'star');
      else if (what === 'bell') this.say('ALL ABOARD!', 'place', 'friends');
    });
    sim.events.on('dialogue', ({ key }) => key === 'repeatFail' && this.say('NOT AGAIN!', 'trouble', 'retry'));
    sim.events.on('restart', () => (this.visit = null));
  }

  /** The knock that hits you: the second one in a row gets the answer you were thinking of. */
  bonk(): void {
    const again = this.clock - this.lastBonk < 14;
    this.lastBonk = this.clock;
    if (!again || !this.say('NOT AGAIN!', 'trouble')) this.say('BONK!', 'trouble');
  }

  /** Puts it on the screen if nothing more important is there. Returns whether it did. */
  say(text: string, rank: Rank, ic?: IconName): boolean {
    const r = RANK[rank];
    if (this.sim.grandma.emergency && r < RANK.news) return false;
    if (rank === 'praise' ? this.left > 0 || this.quiet < QUIET : this.left > 0 && r < this.rank) return false;
    if (this.clock - (this.said.get(text) ?? -Infinity) < (AGAIN[text] ?? 0)) return false;
    this.said.set(text, this.clock);
    this.left = SHOWN;
    this.rank = r;
    this.quiet = 0;
    this.put(text, ic);
    return true;
  }

  update(dt: number): void {
    const { sim } = this;
    this.clock += dt;
    this.left = Math.max(0, this.left - dt);
    if (this.left <= 0) this.quiet += dt;
    if (sim.phase !== 'playing' || sim.impact.flair <= 0) return void (this.visit = null);
    this.watchMachine();
    // two belts pulling the team in two, or the chair turning on its own axis: whose idea was this?
    this.torn = sim.machineForces.opposed() ? this.torn + dt : 0;
    const q = sim.chairTrack.q;
    const yaw = Math.abs(2 * Math.atan2(q.y, q.w));
    const askew = Math.min(yaw, Math.abs(Math.PI * 2 - yaw), Math.abs(Math.PI - yaw)); // back to front is fine
    this.spun = askew > 0.95 && sim.carriers().length > 1 && sim.chairSpeed > 0.8 ? this.spun + dt : 0;
    if ((this.torn > 0.7 || this.spun > 0.5) && this.say('WHO’S DRIVING?', 'moment')) this.torn = this.spun = 0;
  }

  /** Through a machine without a scratch: right on time, or right in step. */
  private watchMachine(): void {
    const { sim } = this;
    const z = sim.chairTrack.p.z;
    const machine = sim.machineForces.zoneAt(z);
    const toy = sim.toys.cues && !sim.tutorial ? sim.toyForces.zoneAt(z) : undefined;
    const zone = machine ? { name: machine.name, family: MACHINES[machine.kind].family, kind: machine.kind as string, z1: machine.z1 } : toy ? { name: toy.name, family: toy.what, kind: toy.what as string, z1: toy.clear } : null;
    const v = this.visit;
    if (v) {
      v.tilt = Math.max(v.tilt, sim.tiltDeg);
      if (this.torn > 0.4) v.touched = true;
    }
    if (v && z < v.z1) {
      this.visit = null;
      if (!v.touched && v.tilt < 13 && sim.carriers().length === sim.players.length) {
        if (v.family !== 'belt') this.say('PERFECT TIMING!', 'praise', 'clock');
        else if (v.kind === 'beltSplit' || v.kind === 'beltReverse') this.say('WHAT A TEAM!', 'praise', 'friends');
      }
    }
    if (zone && this.visit?.name !== zone.name) this.visit = { ...zone, touched: false, tilt: 0 };
    else if (!zone && this.visit && z > this.visit.z1 + 14) this.visit = null; // turned back
  }
}
