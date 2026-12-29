import { describe, expect, it } from 'vitest';
import type { Simulation } from '../../src/sim/Simulation';
import { Simulation as Sim } from '../../src/sim/Simulation';
import { DIFFICULTIES, type Difficulty } from '../../src/config/difficulty';
import { TUNING as T } from '../../src/config/tuning';
import { COMBOS, chunkStart, distanceAt, generateChunk, type TemplateKind } from '../../src/maps/Endless';
import { MACHINES, MACHINE_KINDS, SWEEP_RADIUS, beltVelocity, cannonPeriod, cannonState, clearToCross, hammerHeads, isMachine, jetLine, teamHit, type MachineKind } from '../../src/maps/Machines';
import { emptyInput, type GameEvents } from '../../src/core/types';
import { describeDrop } from '../../src/ui/DropText';
import { Autopilot } from '../../src/dev/Autopilot';
import { mulberry32, run } from '../support/sim';
import { clumsy, guided, triesNeeded } from '../support/walkers';
import { TEAM } from '../support/route';
import { AT, END, facing, moveTeam } from '../support/machines';

/** Foam hammers, conveyor belts and water cannons with real physics. Simulated players: they prove what is possible, not what is fun. */
const levels = Object.keys(DIFFICULTIES) as Difficulty[];
const seeds = (n: number) => Array.from({ length: n }, (_, i) => (i + 1) * 7919);
const count = (sim: Simulation, name: keyof GameEvents) => {
  const c = { n: 0 };
  sim.events.on(name, () => c.n++);
  return c;
};
const noSurprises = (sim: Simulation) => ((sim.surprises as unknown as { cooldown: number }).cooldown = 1e9);

describe('where machines appear', () => {
  const chunks = seeds(40).flatMap((seed) => Array.from({ length: 60 }, (_, i) => ({ seed, c: generateChunk(seed, i + 1) }))); // 2,400 chunks, 1,400 m each
  const machineOf = (c: (typeof chunks)[number]['c']) => c.templates.filter(isMachine) as MachineKind[];

  it('nothing changes in the first 100 m, and each kind waits for its distance', () => {
    const seen = new Map<MachineKind, number>();
    for (const { c } of chunks)
      for (const k of machineOf(c)) {
        const at = distanceAt(c.z0);
        expect(at, k).toBeGreaterThanOrEqual(Math.min(MACHINES[k].from, c.templates.length > 1 ? 1000 : Infinity));
        expect(at).toBeGreaterThan(100);
        seen.set(k, (seen.get(k) ?? 0) + 1);
      }
    expect([...seen.keys()].sort()).toEqual([...MACHINE_KINDS].sort()); // and every kind does turn up
    expect(Math.min(...seen.values())).toBeGreaterThan(15);
  });

  it('introduces the three families one after the other', () => {
    for (const seed of seeds(40)) {
      const family = [5, 7, 11, 13].map((i) => generateChunk(seed, i).templates[0]);
      expect(family).toEqual(['hammer', 'beltBack', 'jet', 'beltSide']);
    }
  });

  it('never puts two machine chunks side by side, and only combines what was tested, beyond 1,000 m', () => {
    let combos = 0;
    chunks.forEach(({ seed, c }, i) => {
      const next = chunks[i + 1];
      if (machineOf(c).length && next?.seed === seed) expect(machineOf(next.c)).toEqual([]);
      if (machineOf(c).length && c.templates.length > 1) {
        combos++;
        expect(COMBOS).toContainEqual(c.templates);
        expect(distanceAt(c.z0)).toBeGreaterThanOrEqual(1000);
        if (next?.seed === seed) expect(next.c.templates.length).toBe(1); // room to breathe afterwards
      }
    });
    expect(combos).toBeGreaterThan(30);
    for (const [first, second] of COMBOS) {
      if (first.startsWith('jet')) expect(second.startsWith('hammer'), 'water must not push anyone into a hammer').toBe(false);
      if (first.startsWith('belt')) expect(second === 'road' || second.startsWith('hammer'), 'a belt must not deliver anyone into traffic or a hammer').toBe(false);
    }
  });

  it('is the same for everybody: the same seed gives the same machines, another seed others', () => {
    const list = (seed: number) => JSON.stringify(Array.from({ length: 60 }, (_, i) => generateChunk(seed, i).machines));
    expect(list(42)).toBe(list(42));
    expect(list(42)).not.toBe(list(43));
  });

  it('always leaves an opening for the whole team, soon enough, on every difficulty (every timed machine in 2,400 chunks)', () => {
    const { maxWait } = T.machines.crossing;
    const slow: string[] = [];
    let checked = 0;
    for (const { seed, c } of chunks)
      for (const zone of c.machines.zones) {
        if (MACHINES[zone.kind].family === 'belt') continue;
        for (const d of levels) {
          const scale = DIFFICULTIES[d].machines;
          checked++;
          let wait = 0;
          let longest = 0;
          let openings = 0;
          for (let t = 0; t < 24; t += 0.2) {
            if (clearToCross(c.machines, t, scale, zone.x, zone.z0, zone.z1)) {
              openings++;
              wait = 0;
            } else longest = Math.max(longest, (wait += 0.2));
          }
          if (!openings || longest > maxWait) slow.push(`seed ${seed}, chunk ${c.index}, ${zone.kind}, ${d}: ${openings} openings, wait ${longest.toFixed(1)} s`);
        }
      }
    expect(checked).toBeGreaterThan(1200);
    expect(slow).toEqual([]);
  }, 120_000);

  it('keeps checkpoints safe: nobody standing where a chunk begins is ever touched, by its own machines or the ones before', () => {
    for (const seed of seeds(40))
      for (let i = 5; i < 60; i++) {
        const c = generateChunk(seed, i);
        const before = generateChunk(seed, i - 1);
        const set = { hammers: [...before.machines.hammers, ...c.machines.hammers], belts: [], cannons: [...before.machines.cannons, ...c.machines.cannons] };
        const spawn = c.checkpoint!.spawn;
        for (const b of [...before.machines.belts, ...c.machines.belts]) expect(b.z0 < spawn.z - TEAM.halfLength || b.z1 > spawn.z + TEAM.halfLength).toBe(true);
        for (const h of set.hammers) if (h.type === 'spin') expect(Math.abs(h.z - spawn.z)).toBeGreaterThan(SWEEP_RADIUS + TEAM.halfLength);
        if (set.hammers.length || set.cannons.length) for (let t = 0; t < 12; t += 0.4) expect(teamHit(set, t, DIFFICULTIES.hard.machines, spawn.x, spawn.z, 0.3)).toBe(false);
      }
  }, 60_000);

  it('can be seen coming: the first machine part is at least 5 m past the checkpoint line', () => {
    for (const { c } of chunks) for (const z of c.machines.zones) expect(c.z0 - z.z0).toBeGreaterThanOrEqual(5);
  });
});

describe('every machine can be crossed (whole team, real physics)', () => {
  const cases = [...MACHINE_KINDS.map((k) => [k] as TemplateKind[]), ...COMBOS].flatMap((k) => levels.map((d) => [k.join(' + '), d, k] as const));
  it.each(cases)('%s on %s: first try, untouched, with one bot and with three', async (_name, difficulty, kinds) => {
    for (const bots of [1, 3])
      for (const seed of [1, 2, 3, 4]) {
        const sim = await facing([...kinds], { difficulty, bots, seed });
        const hits = [count(sim, 'knockback'), count(sim, 'bonk')];
        const walk = guided(sim);
        let t = 0;
        while (sim.chair.translation().z > END && sim.phase === 'playing' && t < 60 * 40) {
          sim.step([walk(sim)]);
          t++;
        }
        expect(sim.phase).toBe('playing');
        expect(t / 60).toBeLessThan(25);
        expect(hits.map((h) => h.n)).toEqual([0, 0]);
      }
  }, 120_000);

  it('with late, keyboard-only steering too (three lives)', async () => {
    let passed = 0;
    let all = 0;
    for (const kind of MACHINE_KINDS)
      for (const seed of [1, 2, 3]) {
        const sim = await facing([kind], { seed });
        all++;
        if (triesNeeded(sim, AT, () => clumsy(sim, { delay: 0.2 }))) passed++;
      }
    expect(passed / all).toBeGreaterThan(0.9);
  }, 240_000);
});

describe('foam hammers', () => {
  /** Stand still in front of a hammer until it arrives. */
  async function stand(x: number, dz: number, o: Parameters<typeof facing>[1] = {}, seconds = 12) {
    const sim = await facing(['hammer'], o);
    noSurprises(sim);
    const h = sim.machines.hammers[0]!;
    const side = Math.sign(h.x);
    moveTeam(sim, x * side, h.z + dz);
    const log = { knock: count(sim, 'knockback'), bonk: count(sim, 'bonk'), miss: count(sim, 'nearMiss'), fall: count(sim, 'fall') };
    let grip = 1;
    let stunned = 0;
    let fastest = 0;
    for (let i = 0; i < seconds * 60 && sim.phase === 'playing' && !log.knock.n && !log.bonk.n; i++) {
      sim.step([emptyInput()]);
      grip = Math.min(grip, ...sim.players.map((p) => p.grip));
      stunned = Math.max(stunned, ...sim.players.map((p) => p.stun));
      fastest = Math.max(fastest, ...sim.players.map((p) => Math.hypot(p.body.linvel().x, p.body.linvel().z)));
    }
    return { sim, log, grip, stunned, fastest };
  }

  it('a direct hit knocks a carrier back for a moment and weakens the grip, but does not drop Grandma by itself', async () => {
    let direct = 0;
    let dropped = 0;
    for (const dz of [0.6, -1, 2])
      for (let seed = 1; seed <= 16; seed++) {
        const { sim, log, stunned, fastest } = await stand(0.3, dz, { seed, clock: seed * 0.7 });
        if (!log.knock.n) continue;
        direct++;
        expect(stunned).toBeGreaterThan(0.3);
        expect(fastest).toBeGreaterThan(3);
        expect(sim.players.some((p) => p.grip < 0.7)).toBe(true);
        // what a player does next: hold on again, steady her and step back
        for (let i = 0; i < 60 * 3 && sim.phase === 'playing'; i++) sim.step([{ ...emptyInput(), stabilise: true, moveZ: 0.8, grip: !sim.human.handle && i % 12 === 0 }]);
        if (log.fall.n) dropped++;
      }
    expect(direct).toBeGreaterThan(20);
    expect(dropped / direct).toBeLessThan(0.3);
  }, 60_000);

  it('a glancing hit pushes without knocking anyone over', async () => {
    let glancing = 0;
    for (let seed = 1; seed <= 16; seed++) {
      const { log, stunned, grip } = await stand(0.3, 0.6, { seed, clock: seed * 0.7 });
      if (!log.bonk.n || log.knock.n) continue;
      glancing++;
      expect(stunned).toBeLessThanOrEqual(0);
      expect(grip).toBeLessThan(0.95);
    }
    expect(glancing).toBeGreaterThan(3);
  }, 60_000);

  it('comes close without touching: Grandma has something to say, at most every few seconds', async () => {
    const sim = await facing(['hammer'], { bots: 1 });
    noSurprises(sim);
    const h = sim.machines.hammers[0]!;
    const said: string[] = [];
    sim.events.on('dialogue', ({ key }) => said.push(key));
    const miss = count(sim, 'nearMiss');
    moveTeam(sim, 0, h.z + SWEEP_RADIUS + TEAM.halfLength - 1.55); // the front carrier's nose is just outside the circle here
    run(sim, 24);
    expect(miss.n).toBeGreaterThan(0);
    expect(miss.n).toBeLessThanOrEqual(4);
    expect(said).toContain('hammerMiss');
  }, 30_000);

  it('the push on the chair has a ceiling: she is never flung across the map', async () => {
    const sim = await facing(['hammer2'], { difficulty: 'hard' });
    noSurprises(sim);
    const h = sim.machines.hammers[0]!;
    moveTeam(sim, 0, h.z);
    let fastest = 0;
    for (let i = 0; i < 60 * 8 && sim.phase === 'playing'; i++) {
      sim.step([emptyInput()]);
      fastest = Math.max(fastest, sim.chairSpeed);
    }
    expect(fastest).toBeGreaterThan(0.8);
    expect(fastest).toBeLessThan(7);
  }, 30_000);

  it('steadying helps', async () => {
    const worst = async (stabilise: boolean) => {
      let sum = 0;
      for (let seed = 1; seed <= 8; seed++) {
        const sim = await facing(['hammerSwing'], { seed, clock: seed * 0.9 });
        noSurprises(sim);
        moveTeam(sim, 0, sim.machines.hammers[0]!.z + 0.5);
        let tilt = 0;
        for (let i = 0; i < 60 * 5 && sim.phase === 'playing'; i++) {
          sim.step([{ ...emptyInput(), stabilise }]);
          tilt = Math.max(tilt, sim.tiltDeg);
        }
        sum += Math.min(60, tilt);
      }
      return sum / 8;
    };
    expect(await worst(true)).toBeLessThan(await worst(false));
  }, 60_000);
});

describe('conveyor belts', () => {
  /** One player alone on a belt, hands free. */
  async function alone(kind: MachineKind, difficulty: Difficulty = 'normal') {
    const sim = await facing([kind], { difficulty, bots: 1 });
    noSurprises(sim);
    const b = sim.machines.belts[0]!;
    sim.step([{ ...emptyInput(), grip: true }]); // let go
    const p = sim.human;
    const mid = (b.z0 + b.z1) / 2;
    moveTeam(sim, 0, b.z0 + 12); // the chair waits on solid ground
    p.body.setTranslation({ x: (b.x0 + b.x1) / 2, y: 0.77, z: mid }, true);
    p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    return { sim, p, b, mid };
  }

  it('carries a standing carrier at its own speed: smoothly, without adding up', async () => {
    const { sim, p, b, mid } = await alone('beltBack');
    const v = beltVelocity(b, 0, sim.beltScale).z;
    let jump = 0;
    let fastest = 0;
    let last = p.body.linvel().z;
    for (let i = 0; i < 60 * 20; i++) {
      sim.step([emptyInput()]);
      const now = p.body.linvel().z;
      jump = Math.max(jump, Math.abs(now - last));
      last = now;
      fastest = Math.max(fastest, now);
      if (p.body.translation().z > b.z0 - 0.6) p.body.setTranslation({ x: 0, y: p.body.translation().y, z: mid }, true); // 20 s without a break
    }
    expect(last).toBeCloseTo(v, 1);
    expect(fastest).toBeLessThan(v * 1.05);
    expect(jump).toBeLessThan(0.35); // m/s in one step: no jerk
  }, 30_000);

  it('can be walked against on every difficulty, and helps when walked with', async () => {
    for (const d of levels) {
      const against = await alone('beltBack', d);
      run(against.sim, 1, () => ({ moveZ: -1 }));
      expect(against.p.body.linvel().z, d).toBeLessThan(-0.6);
      const along = await alone('beltForward', d);
      run(along.sim, 0.8, () => ({ moveZ: -1 }));
      expect(along.p.body.linvel().z, d).toBeLessThan(-T.player.walkSpeed - 0.8);
      expect(along.p.body.linvel().z, d).toBeGreaterThan(-T.player.walkSpeed - 2.6);
    }
  }, 30_000);

  it('does nothing in the air, and takes hold again on landing', async () => {
    const { sim, p } = await alone('beltSide');
    sim.step([{ ...emptyInput(), jump: true }]);
    run(sim, 0.1);
    let air = 0;
    let most = 0;
    while (!p.onGround && air < 120) {
      sim.step([emptyInput()]);
      most = Math.max(most, Math.abs(p.body.linvel().x));
      air++;
    }
    expect(air).toBeGreaterThan(15);
    expect(most).toBeLessThan(0.3);
    run(sim, 0.8);
    expect(Math.abs(p.body.linvel().x)).toBeGreaterThan(1.2);
  }, 30_000);

  it('lets go gently at the end, and never moves anybody further in a step than their speed', async () => {
    const { sim, p, b } = await alone('beltForward');
    let gone = 0;
    let last = p.body.translation();
    for (let i = 0; i < 60 * 6; i++) {
      sim.step([emptyInput()]);
      const q = p.body.translation();
      expect(Math.hypot(q.x - last.x, q.z - last.z)).toBeLessThan(0.1);
      last = q;
      if (q.z < b.z1) gone++;
    }
    expect(gone).toBeGreaterThan(60);
    expect(Math.abs(p.body.linvel().z)).toBeLessThan(0.05);
  }, 30_000);

  it('two belts pull the carriers apart: the chair feels it, and one side for everybody is easier', async () => {
    const lean = async (x: number) => {
      const sim = await facing(['beltSplit'], { bots: 3, difficulty: 'hard' });
      noSurprises(sim);
      const b = sim.machines.belts[0]!;
      moveTeam(sim, x, (b.z0 + b.z1) / 2);
      let tilt = 0;
      let shear = 0;
      for (let i = 0; i < 45; i++) { // before the belts have carried anybody off the end
        sim.step([emptyInput()]);
        tilt = Math.max(tilt, sim.tiltDeg);
        shear = Math.max(shear, sim.machineForces.shear());
      }
      return { tilt, shear };
    };
    const middle = await lean(0);
    const side = await lean(1.75);
    expect(middle.shear).toBeGreaterThan(2);
    expect(side.shear).toBeLessThan(0.1);
    expect(middle.tilt).toBeGreaterThan(side.tilt + 6);
  }, 30_000);

  it('a reversing belt flashes well before it turns, and slows to a stop in between', async () => {
    const { sim, b } = await alone('beltReverse', 'hard');
    const scale = sim.beltScale;
    let warned = 0;
    let turns = 0;
    let last = beltVelocity(b, 0, scale).z;
    const { beltState } = await import('../../src/maps/Machines');
    for (let t = 0; t < 40; t += 1 / 60) {
      const now = beltVelocity(b, t, scale).z;
      expect(Math.abs(now - last)).toBeLessThan(0.16);
      if (beltState(b, t, scale).warn > 0) warned += 1 / 60;
      if (Math.sign(now) !== Math.sign(last) && last !== 0) {
        turns++;
        if (t > 4) expect(warned).toBeGreaterThan(1.2); // seconds, on Hard
        warned = 0;
      }
      last = now;
    }
    expect(turns).toBeGreaterThan(6);
  });
});

describe('water cannons', () => {
  it('go through idle, pressure, spray and recovery, with at least a second of warning on every difficulty', async () => {
    for (const kind of ['jet', 'jetAlternate', 'jetSweep', 'jetBursts'] as const)
      for (const d of levels) {
        const scale = DIFFICULTIES[d].machines;
        for (const c of generateChunk(1, AT, [kind]).machines.cannons) {
          const order: string[] = [];
          const lasts: Record<string, number> = {};
          for (let t = 0; t < (2 * cannonPeriod(c)) / scale; t += 1 / 60) {
            const s = cannonState(c, t, scale);
            if (order[order.length - 1] !== s.phase) order.push(s.phase);
            lasts[s.phase] = (lasts[s.phase] ?? 0) + 1 / 120; // two rounds
            expect(s.power > 0).toBe(s.phase === 'spray' && s.power > 0);
          }
          const from = order.indexOf('idle');
          expect(order.slice(from, from + 4)).toEqual(['idle', 'pressure', 'spray', 'recovery']);
          expect(lasts.pressure).toBeGreaterThan(1);
        }
      }
  });

  /** Stand in a jet for one burst, `dz` in front of the middle of it: 0 = Grandma gets it, -1.57 = the back pair of carriers. */
  async function soak(stabilise: boolean, dz = 0, seed = 1) {
    const sim = await facing(['jet'], { seed });
    noSurprises(sim);
    const c = sim.machines.cannons[0]!;
    sim.moverTime = -c.phase + c.idle - 1.4; // she has finished what she was saying when the lamp starts to flash
    moveTeam(sim, 0, c.z + dz);
    const before = sim.chair.translation().x;
    const dry = { x: 0, grip: 1 };
    const said: string[] = [];
    sim.events.on('dialogue', ({ key }) => said.push(key));
    let slip = 0;
    let i = 0;
    for (; cannonState(c, sim.moverTime, 1).phase !== 'spray'; i++) sim.step([{ ...emptyInput(), stabilise }]);
    dry.x = Math.abs(sim.chair.translation().x - before);
    dry.grip = Math.min(...sim.players.map((p) => p.grip));
    moveTeam(sim, 0, c.z + dz); // they shuffled about a little
    const from = sim.human.body.translation().x;
    let grip = 1;
    while (cannonState(c, sim.moverTime, 1).phase === 'spray' && sim.phase === 'playing') {
      sim.step([{ ...emptyInput(), stabilise }]);
      slip = Math.max(slip, sim.grandma.slip);
      grip = Math.min(grip, ...sim.players.map((p) => p.grip));
    }
    return { sim, c, dry, grip, slip, moved: (sim.human.body.translation().x - from) * c.dir, said };
  }

  it('push the team sideways, loosen grips and slide Grandma only while spraying; steadying more than halves it', async () => {
    const loose = await soak(false, -1.57);
    const braced = await soak(true, -1.57);
    const wet = await soak(false);
    const held = await soak(true);
    expect(loose.dry.x).toBeLessThan(0.15);
    expect(loose.dry.grip).toBeGreaterThan(0.95);
    expect(loose.moved).toBeGreaterThan(0.6);
    expect(loose.moved).toBeLessThan(4);
    expect(loose.grip).toBeLessThan(0.6);
    expect(wet.slip).toBeGreaterThan(0.85);
    expect(wet.sim.tiltDeg).toBeGreaterThan(15);
    expect(held.slip).toBeLessThan(wet.slip - 0.15);
    expect(held.sim.tiltDeg).toBeLessThan(wet.sim.tiltDeg);
    expect(loose.said).toContain('soaked');
    expect(braced.moved).toBeLessThan(loose.moved * 0.6);
    expect(braced.grip).toBeGreaterThan(loose.grip);
    expect(braced.sim.phase).toBe('playing');
  }, 30_000);

  it('leave the ground slippery for a moment, then it dries', async () => {
    const { sim, c } = await soak(true);
    const at = { x: 0, y: 0, z: c.z };
    expect(sim.machineForces.wetAt(at)).toBeGreaterThan(0.9);
    expect(sim.machineForces.wetAt({ ...at, z: c.z + 2 })).toBe(0);
    run(sim, T.machines.water.wetFor + 0.1, () => ({ stabilise: true }));
    expect(sim.machineForces.wetAt(at)).toBeLessThan(0.06);
  }, 30_000);

  it('the jet is where it is drawn: a carrier beside it stays dry', async () => {
    const sim = await facing(['jet'], {});
    noSurprises(sim);
    const c = sim.machines.cannons[0]!;
    moveTeam(sim, 0, c.z + TEAM.halfLength + T.machines.water.radius + 0.1);
    const x = sim.chair.translation().x;
    run(sim, 10);
    expect(Math.abs(sim.chair.translation().x - x)).toBeLessThan(0.2);
    expect(jetLine(c, 0).dir.x).toBeCloseTo(c.dir);
  }, 30_000);
});

describe('bots and machines', () => {
  it('step back out of a hammer’s circle while the leader waits', async () => {
    const hitsOf = async (dodge: boolean) => {
      let hits = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const sim = await facing(['hammer'], { seed, bots: 3, difficulty: 'hard' });
        noSurprises(sim);
        if (!dodge) sim.machineForces.hammerThreat = () => false;
        const [a, b] = [count(sim, 'knockback'), count(sim, 'bonk')];
        moveTeam(sim, 0, sim.machines.hammers[0]!.z + 3.6); // the leader stopped a little too late
        run(sim, 12);
        hits += a.n + b.n;
      }
      return hits;
    };
    expect(await hitsOf(true)).toBeLessThan(await hitsOf(false));
  }, 60_000);

  it('on another belt than the leader, walk against the difference', async () => {
    const sim = await facing(['beltSplit'], { bots: 1 });
    noSurprises(sim);
    const b = sim.machines.belts[0]!;
    moveTeam(sim, 0, (b.z0 + b.z1) / 2);
    run(sim, 1.2);
    const [me, bot] = sim.players;
    const gap = Math.abs(me!.body.linvel().z - bot!.body.linvel().z);
    expect(gap).toBeLessThan(0.9); // the belts alone would part them at 3.2 m/s
    expect(sim.carriers().length).toBe(2);
  }, 30_000);

  it('brace before the water hits', async () => {
    let braced = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const sim = await facing(['jet'], { seed });
      noSurprises(sim);
      const c = sim.machines.cannons[0]!;
      moveTeam(sim, 0, c.z);
      while (cannonState(c, sim.moverTime, 1).phase !== 'spray') sim.step([emptyInput()]);
      if (sim.players[1]!.input.stabilise) braced++;
    }
    expect(braced).toBeGreaterThanOrEqual(4);
    expect(braced).toBeLessThan(8); // helpful, not perfect
  }, 30_000);

  it('carry on for a long way: four seeds, 100 s each, into machine country', async () => {
    for (const seed of [11, 22, 33, 44]) {
      const sim = await Sim.create({ aiTeammates: 3, course: 'endless', seed, rng: mulberry32(seed) });
      sim.start();
      const pilot = new Autopilot(sim);
      for (let i = 0; i < 100 * 60 && !sim.runOver; i++) {
        sim.step([pilot.input()]);
        if (sim.phase === 'failed' && !sim.runOver) sim.restartFromCheckpoint();
      }
      expect(sim.distance).toBeGreaterThan(200);
      expect(sim.runOver).toBe(false);
    }
  }, 120_000);
});

describe('why she fell', () => {
  const text = (d: GameEvents['fall']) => describeDrop(d, () => 'Blue Bot', 0, false);

  it.each([['hammer', 'hammer', 'Hit by the foam hammer'], ['jet', 'water', 'Hit by the water cannon']] as const)('%s: the machine, by name', async (kind, what, title) => {
    const sim = await facing([kind], { difficulty: 'hard' });
    noSurprises(sim);
    const at = kind === 'jet' ? sim.machines.cannons[0]! : sim.machines.hammers[0]!;
    moveTeam(sim, 0, at.z + (kind === 'jet' ? 0 : 0.4));
    let drop: GameEvents['fall'] | null = null;
    sim.events.on('fall', (d) => (drop = d));
    let touched = false;
    const watch = sim.noteHazard.bind(sim);
    sim.noteHazard = (w, id) => ((touched = true), watch(w, id));
    for (let i = 0; i < 60 * 20 && !drop; i++) {
      sim.step([emptyInput()]);
      if (touched) sim.grandma.slip = 1; // nobody catches her this time
    }
    expect(drop).toMatchObject({ cause: 'hazard', what });
    expect(text({ ...drop!, missedCatch: false }).title).toBe(title);
  }, 60_000);

  it('two belts: says so', async () => {
    const sim = await facing(['beltSplit'], { bots: 3, difficulty: 'hard' });
    noSurprises(sim);
    const b = sim.machines.belts[0]!;
    moveTeam(sim, 0, (b.z0 + b.z1) / 2);
    let drop: GameEvents['fall'] | null = null;
    sim.events.on('fall', (d) => (drop = d));
    for (let i = 0; i < 60 * 8 && !drop; i++) {
      sim.step([emptyInput()]);
      if (i > 20) sim.grandma.slip = 1;
    }
    expect(drop).toMatchObject({ cause: 'belt' });
    expect(text({ ...drop!, missedCatch: false }).title).toBe('Pulled apart by the belts');
  }, 60_000);

  it('dropped twice in the same machine: "Who hired you people?"', async () => {
    const sim = await facing(['hammer'], {});
    const said: string[] = [];
    sim.events.on('dialogue', ({ key }) => said.push(key));
    for (let n = 0; n < 2; n++) {
      moveTeam(sim, 0, sim.machines.hammers[0]!.z);
      sim.chair.applyTorqueImpulse({ x: 0, y: 0, z: 900 }, true);
      for (let i = 0; i < 400 && sim.phase !== 'failed'; i++) {
        if (sim.phase === 'playing') sim.grandma.slip = 1; // and nobody catches her
        sim.step([emptyInput()]);
      }
      expect(sim.phase).toBe('failed');
      run(sim, 1); // reading the screen
      sim.restartFromCheckpoint();
    }
    expect(said.filter((k) => k === 'restart').length).toBe(1);
    expect(said).toContain('repeatFail');
  }, 30_000);
});

describe('the same everywhere', () => {
  it('two simulations with the same seed and the same keys end up in the same place', async () => {
    const play = async () => {
      const sim = await facing(['hammerPair'], { difficulty: 'hard', bots: 3, seed: 5 });
      for (let i = 0; i < 60 * 12; i++) sim.step([{ ...emptyInput(), moveZ: i % 300 < 200 ? -1 : 0, stabilise: i % 90 > 60 }]);
      return JSON.stringify([sim.chair.translation(), sim.chair.rotation(), sim.players.map((p) => p.body.translation()), sim.grandma.slip]);
    };
    expect(await play()).toBe(await play());
  }, 30_000);

  it('hammers keep their distance from the hub and their pace at any clock time', () => {
    const h = generateChunk(9, AT, ['hammer2']).machines.hammers[0]!;
    for (const t of [0, 3.3, 1234.5, 86_400]) {
      const [a, b] = hammerHeads(h, t, 1);
      expect(Math.hypot(a!.c.x - h.x, a!.c.z - h.z)).toBeCloseTo(T.machines.hammer.reach, 6);
      expect(a!.c.x + b!.c.x).toBeCloseTo(2 * h.x, 6);
      const later = hammerHeads(h, t + 0.001, 1)[0]!;
      expect(Math.hypot(later.c.x - a!.c.x, later.c.z - a!.c.z) / 0.001).toBeCloseTo(a!.speed, 1);
    }
  });

  it('nothing of a machine is left in the world once its chunk is gone', async () => {
    const sim = await facing(['jetBursts'], {});
    const bodies = sim.world.bodies.len();
    expect(sim.machines.cannons.length).toBe(3);
    moveTeam(sim, 0, chunkStart(AT + 3) - 4);
    sim.streamCourse();
    expect(sim.machines).toEqual({ hammers: [], belts: [], cannons: [], zones: [] });
    expect(sim.world.bodies.len()).toBeLessThan(bodies);
  }, 30_000);
});
