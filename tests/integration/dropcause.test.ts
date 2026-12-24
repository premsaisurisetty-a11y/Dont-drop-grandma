import { describe, it, expect } from 'vitest';
import type { Simulation } from '../../src/sim/Simulation';
import { DropTracker, type DropInfo } from '../../src/sim/DropCause';
import { describeDrop, obstacleName } from '../../src/ui/DropText';
import { emptyInput } from '../../src/core/types';
import { carrying, run } from '../support/sim';

/** Run until Grandma is down (or time is up) and return why the sim says it happened. */
function untilDrop(sim: Simulation, seconds: number, f: Parameters<typeof run>[2] = () => ({})): DropInfo | null {
  let got: DropInfo | null = null;
  const off = sim.events.on('fall', (d) => (got = d));
  for (let i = 0; i < seconds * 60 && !got; i++) sim.step([{ ...emptyInput(), ...f(i / 60) }]);
  off();
  return got;
}
const tip = (sim: Simulation, impulse: number) => sim.chair.applyTorqueImpulse({ x: 0, y: 0, z: impulse }, true);
/** Hold her on the edge so the catch window runs out. */
const force = (sim: Simulation) => {
  sim.grandma.slip = 1;
};

describe('drop causes come from what the simulation saw', () => {
  it('nothing but tilt → "tilt"', async () => {
    const sim = await carrying();
    tip(sim, 900);
    expect(untilDrop(sim, 3)).toMatchObject({ cause: 'tilt', missedCatch: false });
  });

  it('a vehicle hitting a carrier → traffic, with the vehicle and the player', async () => {
    const sim = await carrying({ course: 'story' });
    sim.checkpointIndex = 3; // Maple Street
    sim.restartFromCheckpoint();
    let knocked: number | null = null;
    sim.events.on('knockback', ({ playerId }) => (knocked ??= playerId));
    let d: DropInfo | null = null;
    // stand in the lane until it happens
    for (let tries = 0; tries < 4 && !d; tries++) {
      d = untilDrop(sim, 25, () => ({ moveZ: sim.chair.translation().z > -100.2 ? -1 : 0, grip: !sim.human.handle && sim.tick % 20 === 0 }));
      if (sim.phase !== 'playing') break;
    }
    expect(knocked).not.toBeNull();
    expect(d).not.toBeNull();
    expect(d!.cause).toBe('traffic');
    expect(d!.what).toBe('car');
  }, 60_000);

  it('a grip running out → lostGrip, naming who', async () => {
    const sim = await carrying();
    sim.players[1]!.grip = -1; // the bot's hand slips on the next tick
    sim.step([emptyInput()]);
    expect(sim.players[1]!.lastRelease).toBe('grip');
    tip(sim, 700);
    expect(untilDrop(sim, 3)).toMatchObject({ cause: 'lostGrip', playerId: 1 });
  });

  it('letting go on purpose → letGo, blamed on the player even though the bot then puts her down', async () => {
    const sim = await carrying();
    sim.step([{ ...emptyInput(), grip: true }]);
    run(sim, 0.8);
    expect(sim.players[1]!.handle).toBeNull(); // the bot followed
    tip(sim, 700);
    expect(untilDrop(sim, 2)).toMatchObject({ cause: 'letGo', playerId: 0 });
  });

  it('hitting furniture → collision, naming it', async () => {
    const sim = await carrying({ course: 'story' });
    let bumped = false;
    sim.events.on('impact', () => (bumped = true));
    for (let i = 0; i < 300 && !bumped; i++) run(sim, 1 / 60, () => ({ moveZ: -1, sprint: true })); // straight into the sofa
    expect(bumped).toBe(true);
    tip(sim, 800);
    const d = untilDrop(sim, 2, () => ({ moveZ: -1, sprint: true }));
    expect(d).toMatchObject({ cause: 'collision', what: 'sofa' });
  });

  it('jump, sprint and surprise are recognised', async () => {
    let sim = await carrying();
    sim.step([{ ...emptyInput(), jump: true }]);
    tip(sim, 900);
    expect(untilDrop(sim, 2)?.cause).toBe('jump');

    sim = await carrying();
    run(sim, 1.5, () => ({ moveZ: -1, sprint: true }));
    tip(sim, 900);
    expect(untilDrop(sim, 2, () => ({ moveZ: -1, sprint: true }))?.cause).toBe('sprint');

    sim = await carrying();
    sim.surprises.current = { kind: 'shift', phase: 'act', timer: 2, dir: 1 };
    sim.step([emptyInput()]);
    tip(sim, 900);
    expect(untilDrop(sim, 2)).toMatchObject({ cause: 'surprise', what: 'shift' });
  });

  it('a missed catch says so and still remembers how it began', async () => {
    const sim = await carrying();
    sim.players[1]!.grip = -1;
    sim.step([emptyInput()]);
    tip(sim, 40);
    let opened = false;
    sim.events.on('emergency', ({ why }) => {
      opened = true;
      expect(why?.cause).toBe('lostGrip');
    });
    sim.grandma.slip = 0.99;
    run(sim, 0.2);
    if (!opened) force(sim);
    const d = untilDrop(sim, 6);
    expect(opened).toBe(true);
    expect(d).toMatchObject({ missedCatch: true, cause: 'lostGrip' });
    expect(sim.lastDrop).toEqual(d);
  });

  it('old events expire: a bump long ago is not blamed', () => {
    const t = new DropTracker();
    t.note('collision', 0, { what: 'sofa' });
    expect(t.resolve(1, 65, false).cause).toBe('collision');
    expect(t.resolve(9, 65, false).cause).toBe('tilt');
  });

  it('for a missed catch the biggest contributor wins, and blame fades as she settles', () => {
    const t = new DropTracker();
    t.slip(0.3, 0.3, { cause: 'collision', what: 'shelf' });
    t.slip(0.7, 1, { cause: 'sprint' });
    expect(t.resolve(5, 20, true).cause).toBe('sprint');
    t.slip(-1, 0, { cause: 'tilt' });
    expect(t.resolve(5, 20, true).cause).toBe('tilt');
  });
});

describe('drop text', () => {
  const name = (id: number) => ['You', 'Blue Bot'][id]!;
  it('names the vehicle, the player and one thing to try', () => {
    const t = describeDrop({ cause: 'traffic', what: 'lorry', playerId: 1, missedCatch: false, tilt: 70 }, name, 0, false);
    expect(t).toEqual({ title: 'Hit by traffic', detail: 'Blue Bot was hit by a lorry.', tip: expect.stringContaining('Wait') });
    expect(describeDrop({ cause: 'traffic', what: 'car', playerId: 0, missedCatch: false, tilt: 70 }, name, 0, false).detail).toBe('You were hit by a car.');
  });
  it('missed catches lead with the catch, and touch players read STEADY, not Q', () => {
    const t = describeDrop({ cause: 'lostGrip', playerId: 0, missedCatch: true, tilt: 20 }, name, 0, true);
    expect(t.title).toBe('Missed the emergency catch');
    expect(t.detail).toContain('You lost your grip');
    expect(t.tip).toContain('STEADY');
  });
  it('never guesses at an unknown obstacle', () => {
    expect(obstacleName('c4t0 stall')).toBe('the stall');
    expect(obstacleName('wallL2')).toBe('a wall');
    expect(obstacleName('mystery')).toBe('something');
  });
});
