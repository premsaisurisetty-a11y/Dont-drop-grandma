import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim/Simulation';
import { Autopilot } from '../../src/dev/Autopilot';
import { emptyInput } from '../../src/core/types';
import { generateChunk } from '../../src/maps/Endless';
import { laneGap, moverPose } from '../../src/maps/Movers';

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** First (seed, chunk) that holds a Main Road. */
function findMainRoad(from = 1) {
  for (let seed = from; seed < from + 50; seed++)
    for (let i = 3; i < 12; i++) {
      const c = generateChunk(seed, i);
      if (c.mainRoads.length) return { seed, c };
    }
  throw new Error('no main road generated');
}

describe('endless Main Road (walk along traffic)', () => {
  it('appears regularly and mixes cars, lorries and bikes', () => {
    let roads = 0;
    const models = new Set<string>();
    for (let seed = 1; seed <= 20; seed++)
      for (let i = 1; i <= 40; i++) {
        const c = generateChunk(seed, i);
        roads += c.mainRoads.length;
        for (const m of c.movers) if (m.knock && (m.motion.type === 'lane' || m.motion.type === 'traffic')) models.add(m.model);
      }
    expect(roads).toBeGreaterThan(800 * 0.1);
    expect([...models].sort()).toEqual(['bike', 'car', 'lorry']);
  });

  it('vehicles stay on the road and hide inside the underpasses', () => {
    const { c } = findMainRoad();
    const r = c.mainRoads[0]!;
    for (const m of c.movers) {
      if (m.motion.type !== 'lane') continue;
      expect(m.motion.x - (m.shape as { box: number[] }).box[0]!).toBeGreaterThan(1.2); // never on the footpath
      for (let t = 0; t < 60; t += 0.05) {
        const p = moverPose(m, t).p;
        if (p.y < -1) continue; // parked out of sight
        expect(p.z).toBeLessThanOrEqual(r.zTop);
        expect(p.z).toBeGreaterThanOrEqual(r.zBottom);
        // fully up only between the two underpass mouths
        if (p.z > r.zTop - 3.3 || p.z < r.zBottom + 3.3) continue;
        expect(p.y).toBeGreaterThan(m.motion.y - 0.15);
      }
    }
  });

  it('the oncoming lane always leaves gaps long enough to pass, even on Hard', () => {
    for (let seed = 1; seed <= 30; seed++)
      for (let i = 3; i <= 40; i++)
        for (const r of generateChunk(seed, i).mainRoads) {
          const c = generateChunk(seed, i);
          const vehicles = r.rule.vehicles.map((n) => c.movers.find((m) => m.name === n)!);
          let best = 0;
          for (let t = 0; t < 30; t += 0.25) best = Math.max(best, laneGap(vehicles, r.rule.zLo, r.rule.zHi, t, 1.3));
          expect(best).toBeGreaterThanOrEqual(r.rule.need);
        }
  });

  it('a player standing in the oncoming lane gets run over', async () => {
    const { seed, c } = findMainRoad();
    const sim = await Simulation.create({ aiTeammates: 0, course: 'endless', seed, rng: mulberry32(1) });
    sim.start();
    const r = c.mainRoads[0]!;
    const zMid = (r.rule.zLo + r.rule.zHi) / 2;
    sim.chair.setTranslation({ x: -6, y: 0.6, z: zMid + 6 }, true);
    sim.streamCourse(zMid);
    let knocked = 0;
    sim.events.on('knockback', () => knocked++);
    for (let i = 0; i < 40 * 60 && !knocked; i++) {
      sim.players[0]!.body.setTranslation({ x: 2.6, y: 0.8, z: zMid }, true);
      sim.step([emptyInput()]);
    }
    expect(knocked).toBeGreaterThan(0);
  });

  it('the autopilot walks the road and waits for gaps: 0 drops on Normal and Hard', async () => {
    for (const difficulty of ['normal', 'hard'] as const) {
      const { seed } = findMainRoad(5);
      const sim = await Simulation.create({ aiTeammates: 1, course: 'endless', seed, rng: mulberry32(9) });
      sim.difficulty = difficulty;
      sim.start();
      const pilot = new Autopilot(sim);
      let drops = 0;
      let knocks = 0;
      sim.events.on('failed', () => drops++);
      sim.events.on('knockback', () => knocks++);
      for (let i = 0; i < 120 * 60; i++) {
        sim.step([pilot.input()]);
        if (sim.phase === 'failed') sim.restartFromCheckpoint();
      }
      const passed = Array.from({ length: Math.floor(sim.distance / 24) }, (_, k) => generateChunk(seed, k + 1)).filter((ch) => ch.mainRoads.length).length;
      expect(passed).toBeGreaterThanOrEqual(1);
      expect(drops).toBe(0);
      expect(knocks).toBe(0);
    }
  }, 120000);
});
