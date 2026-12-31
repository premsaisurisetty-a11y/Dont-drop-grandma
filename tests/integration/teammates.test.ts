import { describe, it, expect } from 'vitest';
import { Simulation } from '../../src/sim/Simulation';
import { emptyInput } from '../../src/core/types';
import { carrying, mulberry32, run } from '../support/sim';
import { generateChunk } from '../../src/maps/Endless';
import { AT } from '../support/machines';
import { startAt } from '../support/walkers';

/** Largest velocity mismatch between you and any bot, max tilt and min grip during a manoeuvre. */
function measure(sim: Simulation, seconds: number, f: Parameters<typeof run>[2]) {
  let gap = 0, tilt = 0, grip = 1, slip = 0;
  for (let i = 0; i < seconds * 60; i++) {
    sim.step([{ ...emptyInput(), ...f!(i / 60) }]);
    const me = sim.human.body.linvel();
    for (const p of sim.players) if (p.isAI) {
      const v = p.body.linvel();
      gap = Math.max(gap, Math.hypot(v.x - me.x, v.z - me.z));
      if (p.handle) grip = Math.min(grip, p.grip);
    }
    tilt = Math.max(tilt, sim.tiltDeg);
    slip = Math.max(slip, sim.grandma.slip);
  }
  return { gap, tilt, grip, slip };
}

// Limits sit between the old behaviour (recorded in docs/GAME_DESIGN.md) and the new one.
describe('bots work with the player', () => {
  it('turning back from a sprint: bots brake with you (was 8.4 m/s apart, grip down to 0.27)', async () => {
    const m = measure(await carrying(), 4, (t) => ({ moveZ: t < 2 ? -1 : 1, sprint: true }));
    expect(m.gap).toBeLessThan(7.4);
    expect(m.grip).toBeGreaterThan(0.4);
  });
  it('a walking turn round a corner stays recoverable (was 28°)', async () => {
    const m = measure(await carrying(), 3.6, (t) => ({ moveZ: t < 2 ? -1 : 0, moveX: t < 2 ? 0 : 1 }));
    expect(m.tilt).toBeLessThan(24);
    expect(m.tilt).toBeGreaterThan(8); // still a wobble: this is a comedy
  });
  it('stopping: the chair is still within 0.35 s, with 1 or 3 bots', async () => {
    for (const aiTeammates of [1, 3]) {
      const sim = await carrying({ aiTeammates });
      run(sim, 2, () => ({ moveZ: -1 }));
      run(sim, 0.35);
      expect(Math.abs(sim.chair.linvel().z)).toBeLessThan(0.45);
    }
  });
  it('walking backwards keeps everyone on', async () => {
    const sim = await carrying({ aiTeammates: 3 });
    const m = measure(sim, 4, (t) => ({ moveZ: t < 1.5 ? -1 : 1 }));
    expect(m.grip).toBeGreaterThan(0.8);
    expect(sim.carriers().length).toBe(4);
  });
  it('steadies when you steady', async () => {
    const sim = await carrying();
    run(sim, 0.6, () => ({ stabilise: true }));
    expect(sim.players[1]!.input.stabilise).toBe(true);
    run(sim, 0.6);
    expect(sim.players[1]!.input.stabilise).toBe(false);
  });
  it('helps in an emergency, but a beat late', async () => {
    const sim = await carrying();
    sim.practiceSlip();
    sim.step([emptyInput()]);
    let at = 0;
    for (let i = 1; i < 90 && !at; i++) {
      sim.step([emptyInput()]);
      if (sim.players[1]!.input.stabilise) at = i / 60;
    }
    expect(at).toBeGreaterThan(0.2);
    expect(at).toBeLessThan(0.75);
  });
  it('holds on when you are knocked off, so you can grab back; puts her down when you let go', async () => {
    const sim = await carrying();
    sim.human.grip = -1;
    sim.step([emptyInput()]);
    expect(sim.human.handle).toBeNull();
    run(sim, 1.4);
    expect(sim.players[1]!.handle).not.toBeNull(); // waits (the old bot let go after 0.5 s)
    sim.step([{ ...emptyInput(), grip: true }]);
    expect(sim.human.handle).not.toBeNull();
    run(sim, 1);
    sim.step([{ ...emptyInput(), grip: true }]); // now on purpose
    run(sim, 0.9);
    expect(sim.players[1]!.handle).toBeNull();
  });
  it('stops pushing when you are stuck against furniture', async () => {
    const sim = await carrying({ course: 'story' });
    run(sim, 2.2, () => ({ moveZ: -1 })); // up against the sofa
    const before = sim.players[1]!.body.translation();
    run(sim, 2, () => ({ moveZ: -1 }));
    const after = sim.players[1]!.body.translation();
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(2.5);
    expect(sim.drops).toBe(0);
  });
  it('waiting at the kerb: a bot left in the lane backs out before the car arrives', async () => {
    let hits = 0;
    for (const start of [4, 8, 12, 16]) {
      const sim = await carrying({ course: 'story' });
      sim.checkpointIndex = 3;
      sim.restartFromCheckpoint();
      sim.moverTime = start;
      sim.events.on('knockback', ({ playerId }) => playerId === 1 && waiting && hits++);
      let waiting = false; // being hit while still walking into the road is the player's doing
      // stop with the chair's front end (and the front bot) hanging over the near lane
      run(sim, 14, (t) => {
        waiting = t > 2;
        return { moveZ: sim.human.body.translation().z > -96.9 ? -1 : 0 };
      });
    }
    expect(hits).toBe(0);
  }, 60_000);
  it('grab from anywhere and set off at once: nobody drags a half-lifted chair over (was 12 drops in 112)', async () => {
    let worst = 0;
    for (const px of [-1.4, -0.6, 0.4, 1.3])
      for (const pz of [1.2, 2, 2.4])
        for (const dir of [1, -1]) {
          const sim = await Simulation.create({ aiTeammates: 1, course: 'endless', seed: 3, rng: () => 0.4 });
          sim.start();
          (sim.surprises as unknown as { cooldown: number }).cooldown = 1e9;
          sim.human.body.setTranslation({ x: px, y: 0.77, z: pz }, true);
          run(sim, 0.1);
          const m = measure(sim, 4, (t) => ({ grip: t === 0, moveZ: t < 1.1 ? -1 : 0, moveX: t < 1.1 ? 0 : dir }));
          expect(sim.drops).toBe(0);
          worst = Math.max(worst, m.tilt);
        }
    expect(worst).toBeLessThan(25);
  }, 60_000);
  it('is still only human: bots lag, and now and then daydream', async () => {
    const sim = await Simulation.create({ aiTeammates: 1, course: 'endless', seed: 3, rng: mulberry32(1) });
    sim.start();
    run(sim, 1.5, (t) => ({ grip: t < 0.01 }));
    let lag = 0;
    for (let i = 0; i < 40; i++) {
      sim.step([{ ...emptyInput(), moveZ: -1 }]);
      if (Math.abs(sim.players[1]!.input.moveZ) > 0.6) break;
      lag = i / 60;
    }
    expect(lag).toBeGreaterThan(0.1);
  });
});

describe('a bot on the far side of the baskets', () => {
  // It lost its handle on the way over, and the player can't lift the chair alone: without help from the bot the run is over.
  for (const bots of [1, 3])
    it(`hops back and takes hold again, ${bots} bot(s)`, async () => {
      for (const [seed, dx, back] of [[1, 0, 1.6], [2, -0.8, 1.9], [3, 0.9, 2.4], [4, 0.3, 3]] as const) {
        const sim = await carrying({ aiTeammates: bots, seed });
        sim.chunkSource = (s, i) => generateChunk(s, i, i === AT ? ['hurdle'] : []);
        sim.setCourse('endless', seed);
        sim.start();
        startAt(sim, AT);
        run(sim, 1);
        const z = sim.level.hurdles[0] ?? [...sim.chunks.values()].flatMap((c) => c.hurdles)[0]!;
        const shift = z + back - sim.chair.translation().z; // the chair right in front of the baskets, everybody in place
        for (const b of [sim.chair, ...sim.players.map((p) => p.body)]) b.setTranslation({ x: b.translation().x, y: b.translation().y, z: b.translation().z + shift }, true);
        const bot = sim.players[1]!;
        sim.release(bot, 'grip');
        bot.body.setTranslation({ x: dx, y: 0.8, z: z - 0.8 }, true);
        bot.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        let held = -1;
        for (let i = 0; i < 10 * 60 && held < 0; i++) (sim.step([emptyInput()]), bot.handle && (held = i / 60));
        expect(held, `seed ${seed}`).toBeGreaterThan(0);
      }
    });
});
