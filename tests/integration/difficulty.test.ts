import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim/Simulation';
import { emptyInput, type PlayerInput } from '../../src/core/types';

/**
 * Difficulty guard: careless play must be able to drop Grandma (or the game isn't funny),
 * while the careful autopilot (simulation.test.ts) finishes with zero drops (or it isn't fair).
 * If tuning changes break either side, these tests say so.
 */
const sloppy: Record<string, (t: number) => Partial<PlayerInput>> = {
  zigzagSprint: (t) => ({ moveX: Math.sin(t * 9) > 0 ? 1 : -1, moveZ: -0.5, sprint: true }),
  sprintIntoSofa: (t) => ({ moveZ: -1, sprint: true, moveX: t > 3 ? -0.3 : 0 }),
  jumpSpam: (t) => ({ moveZ: -1, jump: Math.floor(t * 3) % 2 === 0 }),
  spinCircles: (t) => ({ moveX: Math.cos(t * 2.5), moveZ: Math.sin(t * 2.5), sprint: true }),
};

describe('difficulty guard', () => {
  for (const [name, f] of Object.entries(sloppy)) {
    it(`sloppy play (${name}) drops Grandma within 20 s`, async () => {
      const sim = await Simulation.create({ aiTeammates: 1, rng: () => 0.42 });
      sim.start();
      for (let i = 0; i < 90; i++) sim.step([{ ...emptyInput(), grip: i === 0 }]);
      for (let i = 0; i < 20 * 60 && sim.drops === 0; i++) {
        sim.step([{ ...emptyInput(), ...f(i / 60), grip: !sim.human.handle && i % 20 === 0 }]);
      }
      expect(sim.drops).toBeGreaterThan(0);
    });
  }
});
