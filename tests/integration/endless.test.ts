import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim/Simulation';
import { Autopilot } from '../../src/dev/Autopilot';
import { emptyInput } from '../../src/core/types';
import { CHUNK_LEN, ENDLESS_LIVES, TEMPLATE_LEN, chunkAt, generateChunk } from '../../src/maps/Endless';

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('endless generator', () => {
  it('is deterministic per (seed, chunk) and differs between seeds', () => {
    const a = JSON.stringify(generateChunk(42, 7));
    expect(JSON.stringify(generateChunk(42, 7))).toBe(a);
    const kinds = (seed: number) => Array.from({ length: 30 }, (_, i) => generateChunk(seed, i + 1).templates.join('+')).join(',');
    expect(kinds(1)).not.toBe(kinds(2));
  });

  it('keeps every obstacle inside its chunk and leaves the respawn area clear', () => {
    for (let seed = 1; seed <= 20; seed++)
      for (let i = 1; i <= 60; i++) {
        const c = generateChunk(seed, i);
        const used = c.templates.reduce((a, k) => a + TEMPLATE_LEN[k], 0);
        expect(used).toBeLessThanOrEqual(CHUNK_LEN - 5);
        for (const b of c.boxes) {
          if (['grass', 'paving', 'fence', 'boundary'].includes(b.kind)) continue;
          expect(b.pos[2] + b.half[2]).toBeLessThan(c.z0 - 4.5); // clear of the checkpoint spawn
          expect(b.pos[2] - b.half[2]).toBeGreaterThan(c.z1 - 0.01);
        }
        expect(c.checkpoint).not.toBeNull();
      }
  });

  it('gets harder: later chunks hold more obstacles', () => {
    const avg = (from: number) => {
      let n = 0;
      for (let seed = 1; seed <= 30; seed++) for (let i = from; i < from + 10; i++) n += generateChunk(seed, i).templates.length;
      return n / 300;
    };
    expect(avg(30)).toBeGreaterThan(avg(1) + 0.3);
  });
});

describe('endless mode in the simulation', () => {
  it('streams chunks around the chair with a bounded world size', async () => {
    const sim = await Simulation.create({ aiTeammates: 1, course: 'endless', seed: 7, rng: mulberry32(3) });
    sim.start();
    const pilot = new Autopilot(sim);
    let maxBodies = 0;
    for (let i = 0; i < 40 * 60; i++) {
      sim.step([pilot.input()]);
      maxBodies = Math.max(maxBodies, sim.world.bodies.len());
      if (sim.phase === 'failed') sim.restartFromCheckpoint();
    }
    const cur = chunkAt(sim.chair.translation().z);
    expect([...sim.chunks.keys()].every((k) => k >= cur - 1 && k <= cur + 3)).toBe(true);
    expect(sim.chunks.size).toBeLessThanOrEqual(5);
    expect(maxBodies).toBeLessThan(80);
  }, 60_000);

  it('the autopilot + a bot carry Grandma a long way on several seeds', async () => {
    const results: string[] = [];
    for (const seed of [11, 22, 33]) {
      const sim = await Simulation.create({ aiTeammates: 1, course: 'endless', seed, rng: mulberry32(seed) });
      sim.start();
      const pilot = new Autopilot(sim);
      for (let i = 0; i < 100 * 60 && !sim.runOver; i++) {
        sim.step([pilot.input()]);
        if (sim.phase === 'failed' && !sim.runOver) sim.restartFromCheckpoint();
      }
      results.push(`seed ${seed}: ${Math.floor(sim.distance)} m in ${sim.time.toFixed(0)} s, drops ${sim.drops}, cookies ${sim.cookiesCollected}, chunk kinds ${[...sim.chunks.values()].map((c) => c.templates.join('+')).join(' | ')}`);
      expect(sim.distance).toBeGreaterThan(200);
      expect(sim.runOver).toBe(false);
    }
    console.log(results.join('\n'));
  }, 120_000);

  it('three drops end the run, and the next run is a fresh map', async () => {
    const sim = await Simulation.create({ aiTeammates: 1, course: 'endless', seed: 5, rng: mulberry32(9) });
    sim.start();
    let runOver = 0;
    sim.events.on('runOver', () => runOver++);
    const firstSeed = sim.seed;
    for (let drop = 0; drop < ENDLESS_LIVES; drop++) {
      if (drop > 0) sim.restartFromCheckpoint();
      for (let i = 0; i < 90; i++) sim.step([{ ...emptyInput(), grip: i === 0 && drop === 0 }]);
      sim.chair.applyTorqueImpulse({ x: 0, y: 0, z: 900 }, true);
      for (let i = 0; i < 6 * 60 && sim.phase !== 'failed'; i++) sim.step([emptyInput()]);
      expect(sim.phase).toBe('failed');
    }
    expect(sim.drops).toBe(ENDLESS_LIVES);
    expect(sim.runOver).toBe(true);
    expect(runOver).toBe(1);
    expect(sim.failMessage).toMatch(/RUN OVER/);
    sim.restartFromCheckpoint(); // = new run
    expect(sim.runOver).toBe(false);
    expect(sim.drops).toBe(0);
    expect(sim.seed).not.toBe(firstSeed);
    expect(sim.phase).toBe('playing');
  }, 60_000);

  it('switching course at runtime works both ways', async () => {
    const sim = await Simulation.create({ aiTeammates: 1 });
    sim.setCourse('endless', 99);
    sim.restartLevel();
    expect(sim.chunks.size).toBeGreaterThan(2);
    expect(sim.level.finishZ).toBeLessThan(-1e6);
    sim.setCourse('story');
    sim.restartLevel();
    expect(sim.chunks.size).toBe(0);
    expect(sim.level.checkpoints.length).toBeGreaterThan(5);
    expect(sim.cookies.length).toBe(16);
  });
});
