import type { MachineFamily } from '../maps/Machines';
import type { ToyKind } from '../config/toys';
import { PLATFORMS, type PlatformFamily } from '../maps/Platforms';
import { MACHINES } from '../maps/Machines';
import type { Simulation } from '../sim/Simulation';

/** A machine is explained this many times; after that you know it. */
export const LESSONS = 2;

/**
 * Remembers which kinds of machine this player has already got past, so the short tips ("Wait for the hammer to
 * pass!") only show the first times. Reads the simulation; the counts live in the saved progress.
 */
/** What there is to learn about: the three families of machines, the toy truck and the balls, the three kinds of platforms. */
export type Lesson = MachineFamily | ToyKind | PlatformFamily;

export class MachineCoach {
  private inside: { name: string; family: Lesson; z1: number } | null = null;

  constructor(private met: Partial<Record<Lesson, number>>, private save: () => void) {}

  teaches(family: Lesson): boolean {
    return (this.met[family] ?? 0) < LESSONS;
  }

  update(sim: Simulation): void {
    if (sim.phase !== 'playing') return;
    const z = sim.chairTrack.p.z;
    if (this.inside && z < this.inside.z1 && this.inside.z1 - z < 6) {
      this.met[this.inside.family] = (this.met[this.inside.family] ?? 0) + 1;
      this.save();
    }
    const zone = sim.machineForces.zoneAt(z);
    const platform = sim.platforms.zoneAt(z);
    const toy = sim.tutorial ? undefined : sim.toyForces.zoneAt(z); // the tutorial has its own words for the truck
    this.inside = zone ? { name: zone.name, family: MACHINES[zone.kind].family, z1: zone.z1 } : toy ? { name: toy.name, family: toy.what, z1: toy.clear } : platform ? { name: platform.name, family: PLATFORMS[platform.kind].family, z1: platform.z1 } : null;
  }
}
