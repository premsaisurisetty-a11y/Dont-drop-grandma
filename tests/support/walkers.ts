import { Autopilot } from '../../src/dev/Autopilot';
import { emptyInput, type PlayerInput } from '../../src/core/types';
import { ENDLESS_LIVES, chunkStart } from '../../src/maps/Endless';
import type { Simulation } from '../../src/sim/Simulation';

/**
 * Simulated walkers for the route tests. None of this is a human playtest: they show that a route can be
 * got through, not how hard or how much fun it is.
 */
export type Walker = (sim: Simulation) => PlayerInput;

/** Holds W and nothing else, like the browser test that found the "blocked" routes. */
export const straightAhead: Walker = () => ({ ...emptyInput(), moveZ: -1 });

/** Follows the generator's own line through the chunk and waits for traffic, balls and doors. */
export function guided(sim: Simulation): Walker {
  const pilot = new Autopilot(sim);
  return () => pilot.input();
}

/**
 * The same line, walked with clumsy hands: only full key presses in the eight keyboard directions, a new
 * decision `perSecond` times a second, and every key change arrives `delay` seconds late.
 */
export function clumsy(sim: Simulation, { delay = 0.15, perSecond = 6 } = {}): Walker {
  const pilot = new Autopilot(sim);
  const every = Math.round(60 / perSecond);
  const late = Math.round(delay * 60);
  const queue: { at: number; inp: PlayerInput }[] = [];
  const key = (v: number) => (Math.abs(v) < 0.38 ? 0 : Math.sign(v)); // the nearest of eight directions
  let keys = emptyInput();
  let tick = 0;
  return () => {
    const inp = pilot.input();
    if (tick % every === 0) {
      const d = Math.hypot(inp.moveX, inp.moveZ);
      queue.push({ at: tick + late, inp: { ...inp, moveX: d > 0.15 ? key(inp.moveX / d) : 0, moveZ: d > 0.15 ? key(inp.moveZ / d) : 0 } });
    }
    while (queue.length && queue[0]!.at <= tick) keys = queue.shift()!.inp;
    tick++;
    return { ...keys, grip: inp.grip, jump: inp.jump };
  };
}

/** Put the team, already carrying, at the checkpoint where chunk `index` begins, with all lives left. */
export function startAt(sim: Simulation, index: number): void {
  sim.checkpointIndex = index - 1;
  sim.streamCourse(chunkStart(index) - 2.4); // loads the chunk and lists its checkpoint
  sim.drops = 0;
  sim.runOver = false;
  sim.restartFromCheckpoint();
  (sim.surprises as unknown as { cooldown: number }).cooldown = 1e9; // the route is being tested, not Grandma's tantrums
}

/** Walk one chunk from its checkpoint, trying again after a drop as a player would. 0 = never got through. */
export function triesNeeded(sim: Simulation, index: number, make: () => Walker, { tries = ENDLESS_LIVES, seconds = 60, toZ = chunkStart(index + 1) - 0.5 } = {}): number {
  for (let n = 1; n <= tries; n++) {
    startAt(sim, index);
    const walk = make();
    for (let i = 0; i < seconds * 60; i++) {
      sim.step([walk(sim)]);
      if (sim.phase === 'failed') break;
      if (sim.chair.translation().z < toZ) return n;
    }
  }
  return 0;
}
