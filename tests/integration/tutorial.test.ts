import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Simulation } from '../../src/sim/Simulation';
import { Autopilot } from '../../src/dev/Autopilot';
import { TUTORIAL_STEPS } from '../../src/sim/Tutorial';
import { currentHint } from '../../src/ui/Hints';
import { emptyInput } from '../../src/core/types';
import { generateChunk } from '../../src/maps/Endless';
import { ProgressManager } from '../../src/storage/ProgressManager';
import { mulberry32 } from '../support/sim';

async function firstRun(course: 'endless' | 'story', ai = 1) {
  const sim = await Simulation.create({ aiTeammates: ai, course, seed: 77, rng: mulberry32(4) });
  sim.beginTutorial();
  sim.start();
  return sim;
}

/** The scripted player also practises the steady button, like someone reading the prompt. */
function play(sim: Simulation, seconds: number, onTick?: () => void) {
  const pilot = new Autopilot(sim);
  for (let i = 0; i < seconds * 60 && sim.tutorial; i++) {
    const inp = pilot.input();
    if (sim.tutorial.step === 'steady') inp.stabilise = true;
    sim.step([inp]);
    onTick?.();
  }
}

describe('tutorial progression', () => {
  for (const course of ['endless', 'story'] as const)
    it(`${course}: every lesson is reached in order, grab < 15 s and checkpoint < 90 s (scripted player)`, async () => {
      const sim = await firstRun(course);
      const steps: string[] = [];
      let grabbed = 0;
      let checkpoint = 0;
      sim.events.on('tutorial', ({ step }) => steps.push(step));
      sim.events.on('grab', ({ playerId }) => playerId === 0 && (grabbed ||= sim.time));
      sim.events.on('checkpoint', () => (checkpoint ||= sim.time));
      const hints = new Set<string>();
      play(sim, 120, () => {
        const h = currentHint(sim, false);
        if (h) {
          hints.add(h.id);
          expect(h.html.replace(/<[^>]+>/g, '').length).toBeLessThan(62); // one short line
        }
      });
      expect(steps).toEqual([...TUTORIAL_STEPS.slice(1), 'done']);
      expect(sim.tutorial).toBeNull();
      expect(sim.drops).toBe(0);
      expect(grabbed).toBeGreaterThan(0);
      expect(grabbed).toBeLessThan(15);
      if (!checkpoint) for (let i = 0, p = new Autopilot(sim); i < 60 * 60 && !checkpoint; i++) sim.step([p.input()]);
      expect(checkpoint).toBeLessThan(90);
      for (const id of TUTORIAL_STEPS) expect(hints.has(id), id).toBe(true);
      console.log(`${course} tutorial (scripted player): grab ${grabbed.toFixed(1)} s, first checkpoint ${checkpoint.toFixed(1)} s`);
    }, 60_000);

  it('starts a few steps from the chair and does not grab for you', async () => {
    const sim = await firstRun('endless');
    const p = sim.human.body.translation();
    const h = sim.handleWorld('RL');
    expect(Math.hypot(p.x - h.x, p.z - h.z)).toBeGreaterThan(2);
    for (let i = 0; i < 120; i++) sim.step([emptyInput()]);
    expect(sim.tutorial!.step).toBe('approach');
    expect(sim.carriers().length).toBe(0);
  });

  it('missing the practice catch costs nothing and never becomes a wall', async () => {
    const sim = await firstRun('endless');
    const pilot = new Autopilot(sim);
    let falls = 0;
    let emergencies = 0;
    sim.events.on('fall', () => falls++);
    sim.events.on('emergency', () => emergencies++);
    for (let i = 0; i < 150 * 60 && sim.tutorial; i++) {
      const inp = pilot.input();
      if (sim.tutorial.step === 'catch') sim.step([emptyInput()]); // stands there, never presses STEADY
      else sim.step([inp]);
    }
    expect(emergencies).toBe(3);
    expect(falls).toBe(0);
    expect(sim.drops).toBe(0);
    expect(sim.tutorial).toBeNull();
  }, 60_000);

  it('a real drop during the tutorial is practice: no life lost', async () => {
    const sim = await firstRun('endless');
    const pilot = new Autopilot(sim);
    while (sim.carriers().length < 2) sim.step([pilot.input()]);
    for (let i = 0; i < 60; i++) sim.step([emptyInput()]);
    sim.chair.applyTorqueImpulse({ x: 0, y: 0, z: 900 }, true);
    for (let i = 0; i < 300 && sim.phase !== 'failed'; i++) sim.step([emptyInput()]);
    expect(sim.phase).toBe('failed');
    expect(sim.drops).toBe(0);
    sim.restartFromCheckpoint();
    expect(sim.tutorial).not.toBeNull();
  });

  it('skipping keeps the run going; surprises stay off during lessons', async () => {
    const sim = await firstRun('endless');
    let skipped = 0;
    let surprises = 0;
    sim.events.on('tutorial', ({ step }) => step === 'skipped' && skipped++);
    sim.events.on('surprise', () => surprises++);
    play(sim, 6);
    expect(surprises).toBe(0);
    const z = sim.chair.translation().z;
    sim.skipTutorial();
    sim.skipTutorial();
    expect(skipped).toBe(1);
    expect(sim.tutorial).toBeNull();
    expect(sim.phase).toBe('playing');
    expect(sim.chair.translation().z).toBe(z);
  });

  it('only the first two chunks are laid out by hand, and the next run is fully seeded again', async () => {
    const sim = await firstRun('endless');
    expect(sim.chunks.get(1)!.templates).toEqual(['truck']);
    expect(JSON.stringify(sim.chunks.get(2))).toBe(JSON.stringify(generateChunk(77, 2)));
    sim.skipTutorial();
    sim.restartLevel();
    expect(JSON.stringify(sim.chunks.get(1))).toBe(JSON.stringify(generateChunk(sim.seed, 1)));
  });
});

describe('tutorial persistence', () => {
  let store: Map<string, string>;
  beforeEach(() => {
    store = new Map();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('new players get it once; finishing is remembered', () => {
    const p = new ProgressManager();
    expect(p.data.tutorial).toBe('new');
    p.finishTutorial();
    expect(new ProgressManager().data.tutorial).toBe('done');
  });
  it('people with an older save who have played are not sent back to school', () => {
    store.set('ddg.progress.v1', JSON.stringify({ deliveries: 2 }));
    expect(new ProgressManager().data.tutorial).toBe('done');
    store.set('ddg.progress.v1', JSON.stringify({ difficulty: 'easy' })); // only touched the settings
    expect(new ProgressManager().data.tutorial).toBe('new');
  });
  it('works without storage', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    const p = new ProgressManager();
    p.finishTutorial();
    expect(p.data.tutorial).toBe('done');
  });
  it('best distance survives leaving a run early, and only ever grows', () => {
    const p = new ProgressManager();
    expect(p.noteDistance(120.9, 'normal')).toBe(true);
    expect(p.noteDistance(80, 'normal')).toBe(false);
    expect(new ProgressManager().data.endlessRecords.normal).toBe(120);
    const s = { distance: 150, cookies: 0 } as never;
    p.noteDistance(150, 'normal'); // banked just before the run-over screen
    expect(p.recordEndless(s, 'normal', 120).newBest).toBe(true); // still a new best for this run
    expect(p.recordEndless(s, 'normal', 150).newBest).toBe(false);
  });
});
