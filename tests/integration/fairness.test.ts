import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/Simulation';
import { Autopilot } from '../../src/dev/Autopilot';
import { emptyInput, type PlayerInput } from '../../src/core/types';
import { DIFFICULTIES, type Difficulty } from '../../src/config/difficulty';
import { mulberry32 } from '../support/sim';

/**
 * Is it possible, for somebody who does the sensible thing? Simulated players: they show that something can be
 * done and how quick you have to be, not whether it is fun (docs/PLAYTEST.md is for people).
 */
const levels = Object.keys(DIFFICULTIES) as Difficulty[];

/** Follows the route like the autopilot, but stops and holds STEADY `reaction` seconds after she starts to slide off. */
function sensible(sim: Simulation, reaction: number): () => PlayerInput {
  const pilot = new Autopilot(sim);
  let sliding = 0;
  return () => {
    const inp = pilot.input();
    sliding = sim.grandma.emergency ? sliding + 1 / 60 : 0;
    if (sliding > reaction) return { ...inp, moveX: 0, moveZ: 0, sprint: false, jump: false, stabilise: true };
    return sliding > 0 ? { ...inp, stabilise: false } : inp;
  };
}

describe('Story can be finished', () => {
  it.each(levels.flatMap((d) => [1, 3].map((bots) => [d, bots] as const)))('on %s with %i bot(s)', async (difficulty, bots) => {
    const sim = await Simulation.create({ aiTeammates: bots, course: 'story', rng: mulberry32(1) });
    sim.difficulty = difficulty;
    sim.start();
    let play = sensible(sim, 0.3);
    for (let i = 0; i < 60 * 240 && sim.phase !== 'won'; i++) {
      sim.step([play()]);
      if (sim.phase === 'failed') {
        sim.restartFromCheckpoint();
        play = sensible(sim, 0.3);
      }
    }
    expect(sim.phase).toBe('won');
    expect(sim.drops).toBeLessThanOrEqual(3);
  }, 120_000);
});

describe('the catch window', () => {
  /** How often the whole team gets over the hallway baskets (the hardest jump: four carriers) with this reaction time. */
  async function overTheBaskets(difficulty: Difficulty, reaction: number, runs = 12) {
    let caught = 0;
    for (let seed = 1; seed <= runs; seed++) {
      const sim = await Simulation.create({ aiTeammates: 3, course: 'story', rng: mulberry32(seed) });
      sim.difficulty = difficulty;
      sim.start();
      sim.checkpointIndex = 1;
      sim.restartFromCheckpoint();
      const play = sensible(sim, reaction);
      for (let i = 0; i < 60 * 25 && sim.phase === 'playing'; i++) {
        sim.step([play()]);
        if (sim.chair.translation().z < -64) {
          caught++;
          break;
        }
      }
    }
    return caught / runs;
  }

  it('leaves time for an ordinary reaction, even on Hard with four carriers', async () => {
    expect(await overTheBaskets('hard', 0.35)).toBeGreaterThan(0.9);
    expect(await overTheBaskets('normal', 0.6)).toBeGreaterThan(0.9);
    expect(await overTheBaskets('easy', 0.8)).toBeGreaterThan(0.9);
  }, 120_000);

  it('and is a real deadline: a slide nobody answers drops her when it runs out, soonest on Hard', async () => {
    const lasted: number[] = [];
    for (const difficulty of levels) {
      const sim = await Simulation.create({ aiTeammates: 1, course: 'endless', seed: 3, rng: mulberry32(2) });
      sim.difficulty = difficulty;
      sim.start();
      (sim.surprises as unknown as { cooldown: number }).cooldown = 1e9;
      for (let i = 0; i < 90; i++) sim.step([{ ...emptyInput(), grip: i === 0 }]);
      Object.assign(sim.grandma, { slip: 1, emergency: true, emergencyTimer: sim.emergencyWindow });
      let ticks = 0;
      while (sim.phase === 'playing' && ticks < 600) {
        sim.step([emptyInput()]);
        ticks++;
      }
      lasted.push(ticks / 60);
    }
    expect(lasted[0]!).toBeGreaterThan(lasted[1]!);
    expect(lasted[1]!).toBeGreaterThan(lasted[2]!);
    expect(lasted[2]!).toBeLessThan(2);
  }, 120_000);
});

describe('bots at a hurdle', () => {
  it('do not hop on the spot while you steady her (on Hard with three bots this dropped her every single time)', async () => {
    let over = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const sim = await Simulation.create({ aiTeammates: 3, course: 'story', rng: mulberry32(seed) });
      sim.difficulty = 'hard';
      sim.start();
      sim.checkpointIndex = 1;
      sim.restartFromCheckpoint();
      const pilot = new Autopilot(sim); // holds STEADY as soon as she tilts, and stops once she starts to slide
      let sliding = 0;
      for (let i = 0; i < 60 * 25 && sim.phase === 'playing'; i++) {
        const inp = pilot.input();
        sliding = sim.grandma.emergency ? sliding + 1 : 0;
        sim.step([sliding > 20 ? { ...inp, moveX: 0, moveZ: 0, jump: false, sprint: false, stabilise: true } : inp]);
        if (sim.chair.translation().z < -64) {
          over++;
          break;
        }
      }
    }
    expect(over).toBeGreaterThanOrEqual(11);
  }, 120_000);
});

describe('graphics settings', () => {
  it('cannot reach the game’s rules: nothing in the simulation knows about rendering, settings, screens or the clock on the wall', () => {
    const files = import.meta.glob(['../../src/{sim,chair,grandma,player,physics,maps}/**/*.ts', '!../../src/maps/Scenery.ts', '!../../src/physics/wasm.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    expect(Object.keys(files).length).toBeGreaterThanOrEqual(15);
    const bad = Object.entries(files).filter(([, code]) => /from '\.\.\/(rendering|ui|audio|storage|config\/settings)|from 'three'|\bwindow\.|\bdocument\.|performance\.now|Date\.now|requestAnimationFrame/.test(code.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')));
    expect(bad.map(([f]) => f)).toEqual([]);
  });
});
