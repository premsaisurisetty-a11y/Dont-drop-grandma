import { describe, expect, it } from 'vitest';
import { DIFFICULTIES, type Difficulty } from '../../src/config/difficulty';
import { TUNING as T } from '../../src/config/tuning';
import { emptyInput, type PlayerInput } from '../../src/core/types';
import { chunkStart, generateChunk, type TemplateKind } from '../../src/maps/Endless';
import type { Simulation, SimPlayer } from '../../src/sim/Simulation';
import { AT } from '../support/machines';
import { NetSim } from '../support/NetSim';
import { room, tick } from '../support/netrun';
import { carrying } from '../support/sim';
import { startAt } from '../support/walkers';

/**
 * A bot that lost its handle beyond the baskets has to come back by itself, the way a person would: on foot and over the top.
 * Every level, every team size. Endless only: Story is as it was.
 */
const LEVELS = Object.keys(DIFFICULTIES) as Difficulty[];
const BASKET = { half: 0.25, top: 0.4 };
const STANDING = 0.77; // height of a body's middle when it stands on the ground

/** The whole team holding her right in front of the baskets of an otherwise empty section. */
async function atBaskets(bots: number, difficulty: Difficulty, seed: number, kinds: TemplateKind[] = ['hurdle']) {
  const sim = await carrying({ aiTeammates: bots, seed });
  sim.difficulty = difficulty;
  sim.chunkSource = (s, i) => generateChunk(s, i, i === AT ? kinds : []);
  sim.setCourse('endless', seed);
  sim.start();
  startAt(sim, AT);
  steps(sim, 1);
  const z = sim.chunks.get(AT)!.hurdles[0] ?? chunkStart(AT) - 12;
  move(sim, z + 1.8 + 0.3 * (seed % 4) - sim.chair.translation().z);
  return { sim, z };
}
function move(sim: Simulation, dz: number) {
  for (const b of [sim.chair, ...sim.players.map((p) => p.body)]) b.setTranslation({ x: b.translation().x, y: b.translation().y, z: b.translation().z + dz }, true);
}
function steps(sim: Simulation, seconds: number, inp: Partial<PlayerInput> = {}) {
  for (let i = 0; i < seconds * 60; i++) sim.step([{ ...emptyInput(), ...inp }]);
}
function putBeyond(sim: Simulation, p: SimPlayer, z: number, x: number) {
  if (p.handle) sim.release(p, 'grip');
  p.body.setTranslation({ x, y: STANDING, z: z - 0.9 }, true);
  p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
}
/** Step until everybody in `who` holds on; says how long it took and checks every single step for honesty. */
function comeBack(sim: Simulation, who: SimPlayer[], z: number, seconds = 12, input: (t: number) => Partial<PlayerInput> = () => ({}), each?: (tick: number) => void) {
  const was = who.map((p) => ({ ...p.body.translation() }));
  let lowest = Infinity, fastest = 0, highest = 0, at = -1;
  for (let i = 0; i < seconds * 60 && at < 0; i++) {
    each?.(i);
    sim.step([{ ...emptyInput(), ...input(i / 60) }]);
    who.forEach((p, k) => {
      const b = p.body.translation();
      if (!p.handle) {
        fastest = Math.max(fastest, Math.hypot(b.x - was[k]!.x, b.z - was[k]!.z) * 60);
        highest = Math.max(highest, b.y - STANDING);
        if (Math.abs(b.z - z) < BASKET.half) lowest = Math.min(lowest, b.y - STANDING); // feet, while over the baskets
      }
      was[k] = { ...b };
    });
    if (who.every((p) => p.handle)) at = i / 60;
  }
  return { at, lowest, fastest, highest };
}
/** Nobody is moved by magic: no faster than running, no higher than a jump, and over the baskets, not through them. */
function honest(r: ReturnType<typeof comeBack>, what: string) {
  expect(r.at, `${what}: back at the chair`).toBeGreaterThan(0);
  expect(r.fastest, `${what}: speed`).toBeLessThan(T.player.sprintSpeed * 1.1);
  expect(r.highest, `${what}: height`).toBeLessThan((T.player.jumpVelocity ** 2 / (2 * -T.gravity)) * 1.1);
  expect(r.lowest, `${what}: feet above the baskets`).toBeGreaterThan(BASKET.top - 0.06);
  expect(r.lowest, `${what}: it did cross them`).toBeLessThan(2);
}

describe('a bot beyond the baskets comes back', () => {
  for (const difficulty of LEVELS)
    for (const bots of [1, 2, 3]) {
      it(`one handle lost: ${difficulty}, ${bots + 1} carriers`, async () => {
        for (let n = 1; n <= bots; n++)
          for (const seed of [1, 2, 3]) {
            const { sim, z } = await atBaskets(bots, difficulty, seed);
            const bot = sim.players[n]!;
            putBeyond(sim, bot, z, (seed - 2) * 0.8);
            honest(comeBack(sim, [bot], z), `bot ${n}, seed ${seed}`);
          }
      });
      it(`every handle lost: ${difficulty}, ${bots + 1} carriers`, async () => {
        const { sim, z } = await atBaskets(bots, difficulty, 5);
        const all = sim.players.filter((p) => p.isAI);
        sim.release(sim.human, 'grip');
        all.forEach((p, i) => putBeyond(sim, p, z, (i - (bots - 1) / 2) * 1.2));
        // the player picks her up again; the bots join
        honest(comeBack(sim, all, z, 15, (t) => ({ grip: !sim.human.handle && Math.round(t * 60) % 30 === 29 })), 'everybody');
        expect(sim.human.handle).not.toBeNull();
      });
    }

  it('a jump that went wrong is tried again, no sooner than anybody may jump again', async () => {
    const { sim, z } = await atBaskets(1, 'normal', 1);
    const bot = sim.players[1]!;
    putBeyond(sim, bot, z, 0);
    const jumps: number[] = [];
    let spoiled = 0;
    const r = comeBack(sim, [bot], z, 15, undefined, (i) => {
      const v = bot.body.linvel();
      if (v.y > 5 && (!jumps.length || i - jumps[jumps.length - 1]! > 5)) {
        jumps.push(i);
        if (spoiled < 3) { // knocked back in mid-air
          spoiled++;
          bot.body.setTranslation({ x: 0, y: STANDING, z: z - 0.9 }, true);
          bot.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        }
      }
    });
    expect(spoiled).toBe(3);
    expect(r.at).toBeGreaterThan(0);
    for (let i = 1; i < jumps.length; i++) expect(jumps[i]! - jumps[i - 1]!).toBeGreaterThanOrEqual(Math.floor(T.player.jumpCooldown * 60));
  });

  it('back at the checkpoint everybody holds her again, and nothing of the detour is left over', async () => {
    for (const bots of [1, 2, 3]) {
      const { sim, z } = await atBaskets(bots, 'normal', 2);
      for (const p of sim.players) if (p.isAI) putBeyond(sim, p, z, 0.6 * p.id - 1);
      steps(sim, 0.4); // in the middle of coming back
      sim.restartFromCheckpoint();
      steps(sim, 0.5);
      expect(sim.carriers().length).toBe(bots + 1);
      const y = sim.players.map((p) => p.body.translation().y);
      expect(Math.max(...y)).toBeLessThan(STANDING + 0.1);
      expect(sim.chair.translation().z).toBeGreaterThan(z + 5);
    }
  });

  it('does not hop about where there is nothing to hop over, nor against something too high', async () => {
    for (const kinds of [[], ['slalom']] as TemplateKind[][]) {
      const { sim, z } = await atBaskets(1, 'normal', 1, kinds);
      const bot = sim.players[1]!;
      sim.release(bot, 'grip');
      const stall = sim.chunks.get(AT)!.boxes.find((b) => b.kind === 'stall');
      if (stall) {
        move(sim, stall.pos[2] + 2.4 - sim.chair.translation().z);
        bot.body.setTranslation({ x: stall.pos[0], y: STANDING, z: stall.pos[2] - 1.2 }, true);
      } else bot.body.setTranslation({ x: 2, y: STANDING, z: z - 5 }, true);
      let high = 0;
      for (let i = 0; i < 180; i++) (sim.step([emptyInput()]), (high = Math.max(high, bot.body.translation().y)));
      expect(high).toBeLessThan(STANDING + 0.15);
    }
  });
});

describe('a bot behind something too high to hop over', () => {
  // It walked straight at the chair and pushed against a market stall for good, while the player dragged her on alone.
  for (const difficulty of LEVELS)
    for (const bots of [1, 2, 3])
      it(`finds the way round: ${difficulty}, ${bots + 1} carriers`, async () => {
        for (const seed of [1, 2, 3, 4, 5, 6]) {
          const { sim } = await atBaskets(bots, difficulty, seed, ['slalom']);
          const stall = sim.chunks.get(AT)!.boxes.find((b) => b.kind === (seed % 2 ? 'stall' : 'planter'))!;
          const behind = stall.pos[2] + stall.half[2] + 0.6;
          move(sim, chunkStart(AT) - 23 - sim.chair.translation().z); // clear of the planter
          // of three, the one without anybody at the opposite corner: the other two can't hold her level any other way (docs/ROADMAP.md, teams of three)
          const across = { FL: 'RR', RR: 'FL', FR: 'RL', RL: 'FR' } as const;
          const bot = sim.players.find((p) => p.isAI && !sim.players.some((q) => q.handle === across[p.handle!])) ?? sim.players[1]!;
          sim.release(bot, 'grip');
          bot.body.setTranslation({ x: stall.pos[0] + (seed - 3.5), y: STANDING, z: behind }, true);
          bot.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
          const was = { ...bot.body.translation() };
          let at = -1, fastest = 0;
          for (let i = 0; i < 60 * 15 && at < 0; i++) {
            sim.step([emptyInput()]);
            const b = bot.body.translation();
            if (!bot.handle) fastest = Math.max(fastest, Math.hypot(b.x - was.x, b.z - was.z) * 60);
            if (b.y - STANDING < 1.1) // on the ground it is never inside the stall
              expect(Math.abs(b.x - stall.pos[0]) < stall.half[0] - 0.05 && Math.abs(b.z - stall.pos[2]) < stall.half[2] - 0.05 && b.y - STANDING < stall.half[1] * 2 - 0.1, `seed ${seed}: inside the stall`).toBe(false);
            Object.assign(was, b);
            if (bot.handle) at = i / 60;
          }
          expect(at, `seed ${seed}: back at the chair`).toBeGreaterThan(0);
          expect(fastest).toBeLessThan(T.player.sprintSpeed * 1.1);
        }
      });
});

describe('a bot that takes over from somebody who left beyond the baskets', () => {
  for (const people of [2, 3, 4])
    it(`${people} people, one of them leaves`, async () => {
      const net = new NetSim({ oneWayMs: 60, jitterMs: 15, loss: 0 }, 3);
      const peers = await room(net, people, { course: 'endless', seed: 11, teamSize: people });
      const [host, leaver, ...others] = peers as [(typeof peers)[0], (typeof peers)[0], ...typeof peers];
      const sim = host.sim;
      sim.chunkSource = (s, i) => generateChunk(s, i, i === AT ? ['hurdle'] : []);
      sim.setCourse('endless', 11);
      sim.start();
      startAt(sim, AT);
      const idle = () => ({});
      for (let i = 0; i < 60; i++) tick(net, peers, idle);
      const z = sim.chunks.get(AT)!.hurdles[0]!;
      move(sim, z + 2.2 - sim.chair.translation().z);
      const slot = 1;
      putBeyond(sim, sim.players[slot]!, z, 0.3);
      const before = { ...sim.players[slot]!.body.translation() };
      leaver.mm.leave();
      const rest = [host, ...others];
      for (let i = 0; i < 60 * 9 && !sim.players[slot]!.isAI; i++) tick(net, rest, idle);
      const p = sim.players[slot]!;
      expect(p.isAI).toBe(true);
      expect(Math.hypot(p.body.translation().x - before.x, p.body.translation().z - before.z)).toBeLessThan(1.5); // taken over where the person stood
      let at = -1;
      for (let i = 0; i < 60 * 12 && at < 0; i++) (tick(net, rest, idle), p.handle && (at = i / 60));
      expect(at).toBeGreaterThanOrEqual(0);
      // and the guests who stayed see the same
      for (let i = 0; i < 60; i++) tick(net, rest, idle);
      for (const o of others) expect(o.sim.players[slot]!.handle).toBe(p.handle);
    });
});
