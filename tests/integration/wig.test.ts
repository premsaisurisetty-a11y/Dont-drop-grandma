import { describe, expect, it } from 'vitest';
import { TUNING as T } from '../../src/config/tuning';
import type { Simulation } from '../../src/sim/Simulation';
import { carrying, run } from '../support/sim';

type Pop = { popWig(): void };
const V = (b: { translation(): { x: number; y: number; z: number } }) => b.translation();

/** Carrying, the wig just popped, and everyone's `wig` events written down. */
async function popped(keepAway: (sim: Simulation) => void = () => {}) {
  const sim = await carrying();
  const said: string[] = [];
  sim.events.on('wig', ({ state }) => said.push(state));
  (sim as unknown as Pop).popWig();
  keepAway(sim);
  return { sim, said };
}
/** Nobody near it: the wig is moved far to the side. */
const outOfReach = (sim: Simulation) => sim.wig.body!.setTranslation({ x: 40, y: 1, z: V(sim.chair).z }, true);

describe('the wig', () => {
  it('pops off once, as a body of its own that leaves the chair', async () => {
    const { sim, said } = await popped();
    expect(sim.wig.on).toBe(false);
    expect(sim.wig.body!.handle).not.toBe(sim.chair.handle);
    (sim as unknown as Pop).popWig(); // it can't pop twice
    expect(said).toEqual(['off']);
    const before = V(sim.wig.body!);
    const start = { ...before };
    run(sim, 0.2);
    if (sim.wig.body) expect(Math.hypot(V(sim.wig.body).x - start.x, V(sim.wig.body).y - start.y, V(sim.wig.body).z - start.z)).toBeGreaterThan(0.5);
  });

  it('is a rescue when the player fetches it', async () => {
    const { sim, said } = await popped(outOfReach);
    const w = V(sim.wig.body!);
    sim.players.forEach((p) => p.isAI || p.body.setTranslation({ x: w.x, y: 0.8, z: w.z }, true));
    run(sim, 0.1);
    expect([sim.wig.on, sim.wig.body, sim.wig.track, sim.wigRescues]).toEqual([true, null, null, 1]);
    expect(said).toEqual(['off', 'rescued']);
  });

  it('may be brought back by a bot, even at once, but that is not the player’s rescue', async () => {
    const { sim, said } = await popped(outOfReach);
    const w = V(sim.wig.body!);
    sim.players.forEach((p) => p.isAI && p.body.setTranslation({ x: w.x, y: 0.8, z: w.z }, true));
    run(sim, 1 / 60);
    expect([sim.wig.on, sim.wig.body, sim.wigRescues]).toEqual([true, null, 0]);
    expect(said).toEqual(['off', 'back']);
  });

  it('comes back by itself when nobody fetches it in time', async () => {
    const { sim, said } = await popped(outOfReach);
    const keep = () => sim.wig.body && outOfReach(sim);
    for (let t = 0; t < T.wig.lifetime - 1; t++) run(sim, 1, () => (keep(), {}));
    expect(said).toEqual(['off']);
    run(sim, 2, () => (keep(), {}));
    expect([sim.wig.on, sim.wig.body, sim.wigRescues]).toEqual([true, null, 0]);
    expect(said).toEqual(['off', 'lost']);
  });
});
