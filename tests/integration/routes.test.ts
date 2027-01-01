import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/Simulation';
import { CHUNK_LEN, chunkStart, generateChunk, type ChunkDef } from '../../src/maps/Endless';
import { mulberry32 } from '../support/sim';
import { TEAM, canPass, centreBlocked } from '../support/route';
import { clumsy, guided, straightAhead, triesNeeded } from '../support/walkers';

/**
 * Can every Endless route be got through? Fixed seeds, so a failure always names the same route again.
 * The walkers are simulated; they prove a way through, not how hard it feels.
 */
const seeds = (n: number) => Array.from({ length: n }, (_, i) => (i + 1) * 7919);
const name = (seed: number, c: ChunkDef) => `seed ${seed}, chunk ${c.index} (${c.templates.join(' + ')})`;

async function endless(seed: number, aiTeammates = 1) {
  const sim = await Simulation.create({ course: 'endless', seed, aiTeammates, rng: mulberry32(seed) });
  sim.start();
  return sim;
}

describe('Endless routes: the layout', () => {
  it('leaves a way through for the whole team in 2,400 chunks (60 seeds, start to full difficulty)', () => {
    const stuck: string[] = [];
    let weaves = 0;
    for (const seed of seeds(60))
      for (let i = 1; i <= 40; i++) {
        const c = generateChunk(seed, i);
        if (c.templates.includes('slalom')) weaves++;
        if (!canPass(c, 0.25)) stuck.push(name(seed, c)); // 25 cm of elbow room on every side, without turning the chair
      }
    expect(stuck).toEqual([]);
    expect(weaves).toBeGreaterThan(100);
  }, 120_000);

  it('would notice a dead end', () => {
    const c = generateChunk(1, 1);
    const wall = (x: number, half: number): ChunkDef => ({ ...c, boxes: [...c.boxes, { name: 'test wall', kind: 'stall', pos: [x, 0.5, c.z0 - 12], half: [half, 0.5, 0.5], color: 0 }] });
    expect(canPass(c)).toBe(true);
    expect(canPass(wall(0, 9))).toBe(false); // right across
    expect(canPass(wall(-TEAM.halfWidth, 9 - TEAM.halfWidth + 0.2))).toBe(false); // gap 20 cm too narrow
    expect(canPass(wall(-TEAM.halfWidth - 0.2, 9 - TEAM.halfWidth - 0.2))).toBe(true); // gap 40 cm wider than the team
  });

  it('only the weave (stall, then planter) stands in the way of walking straight on', () => {
    for (const seed of seeds(40))
      for (let i = 1; i <= 40; i++) {
        const c = generateChunk(seed, i);
        if (c.platforms.zones.length) continue; // entrances and exits of platforms: tests/unit/platforms.test.ts
        expect(centreBlocked(c), name(seed, c)).toBe(c.templates.includes('slalom'));
      }
  });
});

describe('Endless routes: walked with real physics', () => {
  it('540 chunks (27 seeds, chunks 1 to 39) are all passable with the lives a player has', async () => {
    const stuck: string[] = [];
    let walked = 0;
    let first = 0;
    for (const seed of seeds(27)) {
      const sim = await endless(seed);
      for (let i = 1; i < 40; i += 2) {
        const tries = triesNeeded(sim, i, () => guided(sim));
        walked++;
        if (tries === 1) first++;
        if (!tries) stuck.push(name(seed, generateChunk(seed, i)));
      }
    }
    expect(stuck).toEqual([]);
    expect(walked).toBe(540);
    expect(first / walked).toBeGreaterThan(0.95);
  }, 300_000);

  // The browser test that holds W for 100 m could not finish on these three of the routes 1 to 40 (Traffic B's routes).
  it.each([2, 14, 37])('route %i: holding W walks into the stall before 100 m, steering round it does not', async (seed) => {
    const at = 4; // the chunk that holds the 100 m mark
    expect(chunkStart(at)).toBeGreaterThan(-100);
    expect(chunkStart(at) - CHUNK_LEN).toBeLessThan(-100);
    expect(generateChunk(seed, at).templates).toEqual(['slalom']);
    const sim = await endless(seed);
    expect(triesNeeded(sim, at, () => straightAhead, { toZ: -100.5 })).toBe(0);
    expect(triesNeeded(sim, at, () => guided(sim))).toBe(1);
    expect(triesNeeded(sim, at, () => clumsy(sim))).toBeGreaterThan(0);
  }, 120_000);

  it('the weave forgives late, keyboard-only steering', async () => {
    let weaves = 0;
    let passed = 0;
    for (const seed of seeds(24)) {
      const sim = await endless(seed);
      for (let i = 1; i <= 40; i++) {
        if (!generateChunk(seed, i).templates.includes('slalom')) continue;
        weaves++;
        if (triesNeeded(sim, i, () => clumsy(sim, { delay: 0.2 }))) passed++;
      }
    }
    expect(weaves).toBeGreaterThan(50);
    expect(passed / weaves).toBeGreaterThan(0.85);
  }, 300_000);
});
