import { Simulation, type SimOptions } from '../../src/sim/Simulation';
import { emptyInput, type PlayerInput } from '../../src/core/types';

/** Seeded RNG so runs are repeatable. */
export function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A sim that is already carrying, with Grandma's surprises switched off unless asked for. */
export async function carrying(opts: SimOptions = {}, surprises = false) {
  const sim = await Simulation.create({ aiTeammates: 1, course: 'endless', seed: 3, rng: mulberry32(5), ...opts });
  sim.start();
  if (!surprises) (sim.surprises as unknown as { cooldown: number }).cooldown = 1e9;
  for (let i = 0; i < 120; i++) sim.step([{ ...emptyInput(), grip: i === 0 }]);
  return sim;
}

export function run(sim: Simulation, seconds: number, f: (t: number) => Partial<PlayerInput> = () => ({})) {
  for (let i = 0; i < Math.round(seconds * 60); i++) sim.step([{ ...emptyInput(), ...f(i / 60) }]);
}
