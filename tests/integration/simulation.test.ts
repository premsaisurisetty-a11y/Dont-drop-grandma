import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim/Simulation';
import { Autopilot } from '../../src/dev/Autopilot';
import { emptyInput, type PlayerInput } from '../../src/core/types';

/** Seeded RNG so runs are repeatable. */
function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function newSim() {
  const sim = await Simulation.create({ aiTeammates: 1, rng: mulberry32(7) });
  sim.start();
  return sim;
}

function run(sim: Simulation, seconds: number, f: (t: number) => Partial<PlayerInput>) {
  const n = Math.round(seconds * 60);
  for (let i = 0; i < n; i++) sim.step([{ ...emptyInput(), ...f(i / 60) }]);
}

describe('Simulation (headless Rapier)', () => {
  it('chair rests on the floor without Grandma falling', async () => {
    const sim = await newSim();
    run(sim, 3, () => ({}));
    expect(sim.grandma.fallen).toBe(false);
    expect(sim.tiltDeg).toBeLessThan(3);
    expect(sim.chair.translation().y).toBeGreaterThan(0.3);
  });

  it('grabbing lifts the chair once the AI joins in', async () => {
    const sim = await newSim();
    run(sim, 0.1, (t) => ({ grip: t < 0.01 }));
    expect(sim.human.handle).toBe('RL');
    run(sim, 1.5, () => ({}));
    expect(sim.players[1]!.handle).toBe('FR');
    expect(sim.chair.translation().y).toBeGreaterThan(0.8);
    expect(sim.tiltDeg).toBeLessThan(8);
    expect(sim.grandma.fallen).toBe(false);
  });

  it('player + AI carry Grandma forward smoothly', async () => {
    const sim = await newSim();
    run(sim, 1.5, (t) => ({ grip: t < 0.01 }));
    const z0 = sim.chair.translation().z;
    let maxTilt = 0;
    const n = 3 * 60;
    for (let i = 0; i < n; i++) {
      sim.step([{ ...emptyInput(), moveZ: -1 }]);
      maxTilt = Math.max(maxTilt, sim.tiltDeg);
    }
    const dz = z0 - sim.chair.translation().z;
    console.log('forward carry: moved', dz.toFixed(2), 'm, max tilt', maxTilt.toFixed(1), '°');
    expect(dz).toBeGreaterThan(6);
    expect(sim.grandma.fallen).toBe(false);
    expect(sim.carriers().length).toBe(2);
  });

  it('letting go alone makes the AI drop too — chair lands, and the game survives', async () => {
    const sim = await newSim();
    run(sim, 1.5, (t) => ({ grip: t < 0.01 }));
    run(sim, 0.05, () => ({ grip: true }));
    run(sim, 0.03, () => ({}));
    expect(sim.human.handle).toBeNull();
    run(sim, 2, () => ({}));
    expect(sim.players[1]!.handle).toBeNull();
    expect(['playing', 'falling', 'failed']).toContain(sim.phase);
  });

  it('a solo jump tilts the chair; restart restores everything', async () => {
    const sim = await newSim();
    run(sim, 1.5, (t) => ({ grip: t < 0.01 }));
    let maxTilt = 0;
    for (let i = 0; i < 40; i++) {
      sim.step([{ ...emptyInput(), jump: i < 2 }]);
      maxTilt = Math.max(maxTilt, sim.tiltDeg);
    }
    console.log('solo jump max tilt', maxTilt.toFixed(1));
    expect(maxTilt).toBeGreaterThan(6);
    sim.restartFromCheckpoint();
    expect(sim.carriers().length).toBe(2);
    expect(sim.grandma.fallen).toBe(false);
    expect(sim.phase).toBe('playing');
  });

  it('autopilot + AI teammate complete the level', async () => {
    const sim = await newSim();
    const pilot = new Autopilot(sim);
    let won = false;
    let restarts = 0;
    sim.events.on('won', () => (won = true));
    const maxTicks = 180 * 60;
    let maxTilt = 0;
    for (let i = 0; i < maxTicks && !won; i++) {
      sim.step([pilot.input()]);
      maxTilt = Math.max(maxTilt, sim.tiltDeg);
      if (sim.phase === 'failed') {
        restarts++;
        sim.restartFromCheckpoint();
      }
    }
    const c = sim.chair.translation();
    console.log(
      `autopilot: won=${won} time=${sim.time.toFixed(1)}s drops=${sim.drops} restarts=${restarts} maxTilt=${maxTilt.toFixed(1)} rage=${sim.rage.value.toFixed(0)} chair=(${c.x.toFixed(1)},${c.z.toFixed(1)}) cp=${sim.checkpointIndex}`,
    );
    expect(won).toBe(true);
    expect(sim.drops).toBeLessThanOrEqual(2);
  }, 60_000);

  it('a full team of four (you + 3 bots) also completes the house', async () => {
    const sim = await Simulation.create({ aiTeammates: 3, rng: mulberry32(11) });
    sim.start();
    const pilot = new Autopilot(sim);
    let won = false;
    sim.events.on('won', () => (won = true));
    for (let i = 0; i < 180 * 60 && !won; i++) {
      sim.step([pilot.input()]);
      if (sim.phase === 'failed') sim.restartFromCheckpoint();
    }
    expect(won).toBe(true);
    expect(sim.players.length).toBe(4);
    expect(sim.drops).toBeLessThanOrEqual(1);
  }, 60_000);

  it('team size can change at runtime', async () => {
    const sim = await newSim();
    sim.setAiCount(3);
    expect(sim.players.length).toBe(4);
    sim.setAiCount(0);
    expect(sim.players.length).toBe(1);
    sim.setAiCount(2);
    run(sim, 0.05, (t) => ({ grip: t < 0.01 }));
    run(sim, 1.5, () => ({}));
    expect(sim.carriers().length).toBe(3);
    expect(sim.grandma.fallen).toBe(false);
  });

  it('cookies, wig and surprises fire their events', async () => {
    const sim = await newSim();
    let cookie = 0;
    let surprise = 0;
    let wig = 0;
    sim.events.on('cookie', () => cookie++);
    sim.events.on('dialogue', (d) => d.key.endsWith('Warn') && surprise++);
    sim.events.on('wig', () => wig++);
    const pilot = new Autopilot(sim);
    for (let i = 0; i < 40 * 60 && sim.phase === 'playing'; i++) sim.step([pilot.input()]);
    expect(cookie).toBeGreaterThan(3);
    expect(surprise).toBeGreaterThan(0);
    // sprint the chair into a wall: the wig should fly
    sim.restartLevel();
    run(sim, 6, () => ({ moveX: -1, sprint: true }));
    expect(wig).toBeGreaterThan(0);
  }, 60_000);
});
