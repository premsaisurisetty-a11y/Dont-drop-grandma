import { describe, it, expect } from 'vitest';
import { generateChunk, nextMilestone, ENDLESS_LIVES } from '../../src/maps/Endless';
import { crossingGap } from '../../src/maps/Movers';
import { DIFFICULTIES } from '../../src/config/difficulty';
import { TUNING as T } from '../../src/config/tuning';
import { Autopilot } from '../../src/dev/Autopilot';
import { Simulation } from '../../src/sim/Simulation';
import { DIALOGUE, DialogueSystem } from '../../src/grandma/DialogueSystem';
import { trafficThreats } from '../../src/sim/Danger';
import { currentHint } from '../../src/ui/Hints';
import { clearView, firstHit, framing, segmentHit, type Blocker } from '../../src/rendering/CameraRig';
import { gaugeLook } from '../../src/rendering/DangerCues';
import { stickAxis } from '../../src/input/TouchInput';
import { emptyInput } from '../../src/core/types';
import { carrying, mulberry32, run } from '../support/sim';

describe('emergency catch feedback', () => {
  it('reports how close it was, and only a real last-second save counts as one', async () => {
    for (const [left, last] of [[1.2, false], [0.2, true]] as const) {
      const sim = await carrying();
      const seen: { timeLeft: number; lastSecond: boolean; practice?: boolean }[] = [];
      sim.events.on('caught', (e) => seen.push(e));
      const g = sim.grandma;
      g.slip = 1;
      g.emergency = true;
      g.emergencyTimer = left;
      sim.step([{ ...emptyInput(), stabilise: true }]);
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ lastSecond: last, practice: false });
      expect(seen[0]!.timeLeft).toBeCloseTo(left, 1);
      expect(sim.catches).toBe(1);
      expect(g.mood).toBe('CELEBRATING');
      expect(DIALOGUE[last ? 'lastSecond' : 'caught'].lines).toContain(g.line);
    }
  });
  it('the hint names the button for the device', async () => {
    const sim = await carrying();
    sim.grandma.emergency = true;
    expect(currentHint(sim, false)!.html).toContain('Q');
    expect(currentHint(sim, true)!.html).toContain('STEADY');
    expect(currentHint(sim, true)!.id).toBe('emergency');
  });
  it('low grip beats everything but the emergency, and says what helps', async () => {
    const sim = await carrying();
    sim.human.grip = 0.2;
    expect(currentHint(sim, false)!.id).toBe('lowGrip');
    sim.human.grip = 1;
    sim.players[1]!.grip = 0.2;
    expect(currentHint(sim, false)!.html).toContain(sim.players[1]!.name);
  });
  it('grip gauge: hidden when fine, amber, then red with a "!"', () => {
    expect(gaugeLook(0.9).visible).toBe(false);
    expect(gaugeLook(0.45)).toMatchObject({ visible: true, bang: false });
    expect(gaugeLook(0.2)).toMatchObject({ visible: true, bang: true });
    expect(gaugeLook(0.45).color).not.toBe(gaugeLook(0.2).color);
  });
});

describe('traffic warnings and near misses', () => {
  it('says which side and how soon, and clears once the vehicle has passed', async () => {
    const sim = await carrying({ course: 'story' });
    sim.checkpointIndex = 3;
    sim.restartFromCheckpoint();
    let warned = 0;
    let clear = 0;
    for (let i = 0; i < 20 * 60; i++) {
      sim.step([emptyInput()]);
      const t = trafficThreats(sim);
      if (!t.length) clear++;
      for (const x of t) {
        warned++;
        expect(x.eta).toBeLessThanOrEqual(T.feedback.trafficWarn);
        const car = sim.movers.find((m) => m.def.model === x.what && (Math.sign(m.v.x) > 0 ? -1 : 1) === x.side)!;
        expect(car).toBeDefined();
      }
    }
    expect(warned).toBeGreaterThan(60);
    expect(clear).toBeGreaterThan(60);
  });
  it('a car that just misses the team gets a reaction; waiting on the kerb does not', async () => {
    const sim = await carrying({ course: 'story' });
    sim.checkpointIndex = 3;
    sim.restartFromCheckpoint();
    let misses = 0;
    let knocks = 0;
    sim.events.on('nearMiss', () => misses++);
    sim.events.on('knockback', () => knocks++);
    run(sim, 25); // at the line
    expect(misses).toBe(0);
    // slip the team in right behind a passing car's bumper: chair centre on the road, lane just cleared
    for (let k = 0; k < 40 && !misses && !knocks; k++) {
      sim.restartFromCheckpoint();
      sim.moverTime = k * 0.6;
      run(sim, 3, () => ({ moveZ: -1, sprint: true }));
    }
    expect(misses + knocks).toBeGreaterThan(0);
  }, 30_000);
});

describe('Endless milestones', () => {
  it('sequence', () => {
    const seen: number[] = [];
    for (let d = 0; seen.length < 8; d = seen[seen.length - 1]!) seen.push(nextMilestone(d));
    expect(seen).toEqual([100, 250, 500, 750, 1000, 1500, 2000, 2500]);
  });
  it('fires once each, never repeats after a retry, and restarts with a new run', async () => {
    const sim = await Simulation.create({ aiTeammates: 1, course: 'endless', seed: 22, rng: mulberry32(22) });
    sim.start();
    const got: number[] = [];
    sim.events.on('milestone', ({ distance }) => got.push(distance));
    const pilot = new Autopilot(sim);
    for (let i = 0; i < 80 * 60 && got.length < 1; i++) {
      sim.step([pilot.input()]);
      if (sim.phase === 'failed') sim.restartFromCheckpoint();
    }
    expect(got).toEqual([100]);
    sim.restartFromCheckpoint();
    for (let i = 0; i < 6 * 60; i++) sim.step([pilot.input()]);
    expect(got).toEqual([100]);
    sim.drops = ENDLESS_LIVES;
    sim.runOver = true;
    sim.restartFromCheckpoint();
    expect(sim.distance).toBe(0);
  }, 60_000);
});

describe('Endless fairness', () => {
  it('every road gives a gap long enough to cross, soon, on every difficulty', () => {
    let roads = 0;
    let worst = 0;
    for (let seed = 1; seed <= 60; seed++) // more routes than before the platforms came, because those take the place of some roads
      for (let i = 1; i <= 60; i += 1)
        for (const r of generateChunk(seed, i).roads) {
          roads++;
          for (const d of Object.values(DIFFICULTIES)) {
            let wait = 0;
            for (let t = 0; t < 60; t += 0.1) {
              wait = crossingGap(r, t, d.traffic) >= T.traffic.crossingSeconds ? 0 : wait + 0.1;
              worst = Math.max(worst, wait);
            }
          }
        }
    expect(roads).toBeGreaterThan(150);
    console.log(`Endless roads: ${roads}, longest wait for a safe gap on any difficulty: ${worst.toFixed(1)} s`);
    expect(worst).toBeLessThan(10); // was up to 122 s on Hard, and never on some roads
  });
  it('a milk spill is never followed straight away by something that needs good timing', () => {
    for (let seed = 1; seed <= 60; seed++)
      for (let i = 1; i <= 60; i++) {
        const t = generateChunk(seed, i).templates;
        if (t[0] === 'milk') expect(['truck', 'balls', 'doors', 'road']).not.toContain(t[1]);
      }
  });
  it('the careful autopilot finishes the story with no drops on every difficulty', async () => {
    for (const d of ['easy', 'normal', 'hard'] as const) {
      const sim = await Simulation.create({ aiTeammates: 1, rng: mulberry32(7) });
      sim.difficulty = d;
      sim.start();
      const pilot = new Autopilot(sim);
      for (let i = 0; i < 200 * 60 && sim.phase !== 'won' && sim.drops === 0; i++) sim.step([pilot.input()]);
      expect(sim.phase, d).toBe('won');
      expect(sim.drops, d).toBe(0);
    }
  }, 120_000);
  it('harder settings never make any single rule kinder', () => {
    const { easy, normal, hard } = DIFFICULTIES;
    for (const k of ['traffic', 'grip', 'slip', 'surprise'] as const) expect(easy[k] <= normal[k] && normal[k] <= hard[k], k).toBe(true);
    for (const k of ['recovery', 'fallDeg'] as const) expect(easy[k] >= normal[k] && normal[k] >= hard[k], k).toBe(true);
  });
});

describe('Grandma’s lines', () => {
  it('every line gets a turn before one comes back', () => {
    const d = new DialogueSystem(mulberry32(3));
    const n = DIALOGUE.reckless.lines.length;
    const first = Array.from({ length: n }, (_, i) => d.trigger('reckless', i * 100));
    expect(new Set(first).size).toBe(n);
  });
  it('complains about a long sprint, not a short dash', async () => {
    const said: string[] = [];
    const sim = await carrying();
    sim.events.on('dialogue', ({ key }) => said.push(key));
    run(sim, 1.6, () => ({ moveZ: -1, sprint: true }));
    expect(said).not.toContain('reckless');
    run(sim, 0.6);
    for (let i = 0; i < 6 && !said.includes('reckless'); i++) run(sim, 3, () => ({ moveZ: i % 2 ? -1 : 1, sprint: true }));
    expect(said).toContain('reckless');
  });
});

describe('camera', () => {
  const wall: Blocker = { c: { x: 0, y: 1.5, z: 3 }, h: { x: 6, y: 1.5, z: 0.2 } };
  const eye = { x: 0, y: 1.3, z: 0 };
  const at = (lift: number) => ({ x: 0, y: 1 + Math.sin(0.42 + lift) * 6.6 + 0.6, z: Math.cos(0.42 + lift) * 6.6 });
  it('segment test', () => {
    expect(segmentHit(eye, { x: 0, y: 1.3, z: 10 }, wall)).toBeCloseTo(0.28, 2);
    expect(segmentHit(eye, { x: 0, y: 9, z: 0.1 }, wall)).toBe(1);
  });
  it('leaves a clear view alone, rises over a wall, comes closer under a ceiling', () => {
    expect(clearView([eye], at, [])).toEqual({ lift: 0, zoom: 1 });
    const over = clearView([eye], at, [{ c: { x: 0, y: 1.6, z: 3 }, h: { x: 6, y: 1.6, z: 0.2 } }]);
    expect(firstHit(eye, at(over.lift), [wall])).toBe(1);
    const tall = clearView([eye], at, [{ c: { x: 0, y: 6, z: 3 }, h: { x: 6, y: 6, z: 0.2 } }]);
    expect(tall.zoom).toBeLessThan(0.8);
  });
  it('tall phones see wider and from further back; landscape is unchanged', () => {
    expect(framing(16 / 9)).toEqual({ fov: 60, dist: 6.6, pitch: 0 });
    const f = framing(390 / 844);
    expect(f.fov).toBeGreaterThan(70);
    expect(f.dist).toBeGreaterThan(8);
  });
});

describe('touch joystick', () => {
  it('ignores a resting thumb, is analogue, and reaches full speed before the rim', () => {
    expect(stickAxis(4, -4, 55)).toEqual({ r: 0, f: 0 });
    const half = stickAxis(0, -28, 55);
    expect(half.f).toBeGreaterThan(0.3);
    expect(half.f).toBeLessThan(0.7);
    expect(stickAxis(0, -50, 55).f).toBeCloseTo(1, 5);
    expect(stickAxis(0, 55, 55).f).toBeCloseTo(-1, 5);
  });
});
