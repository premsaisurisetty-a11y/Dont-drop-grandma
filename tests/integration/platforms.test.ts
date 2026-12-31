import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/Simulation';
import { DIFFICULTIES, type Difficulty } from '../../src/config/difficulty';
import { TUNING as T } from '../../src/config/tuning';
import { CHUNK_LEN, SEQUENCES, chunkStart, generateChunk } from '../../src/maps/Endless';
import { FERRY, PLATFORM_KINDS, TRAMP, ferryAt, platformTop, type FerryDef, type PlatformKind, type SeesawDef, type TrampDef } from '../../src/maps/Platforms';
import { GROUPS, RAPIER } from '../../src/physics/PhysicsWorld';
import { emptyInput, type GameEvents } from '../../src/core/types';
import { Autopilot } from '../../src/dev/Autopilot';
import { crossing } from '../support/crossings';
import { AT, END, facing, moveTeam } from '../support/machines';
import { mulberry32 } from '../support/sim';
import { guided, triesNeeded } from '../support/walkers';

/** Seesaws, trampolines and moving bridges with real physics. Simulated players: they prove what is possible, not what is fun. */
const levels = Object.keys(DIFFICULTIES) as Difficulty[];
const seeds = (n: number) => Array.from({ length: n }, (_, i) => (i + 1) * 7919);
const P = T.platforms;
const FEET = T.player.radius + T.player.halfHeight;
const heard = (sim: Simulation) => {
  const list: string[] = [];
  sim.events.on('platform', (e: GameEvents['platform']) => list.push(e.what));
  return list;
};
const stand = (sim: Simulation, seconds: number, each?: (i: number) => void) => {
  for (let i = 0; i < seconds * 60; i++) {
    sim.step([emptyInput()]);
    each?.(i);
  }
};
/** The team on a platform (carrying), everybody at the right height for it. */
const onto = (sim: Simulation, x: number, z: number, y = 0) => {
  moveTeam(sim, x, z);
  for (const b of [sim.chair, ...sim.players.map((p) => p.body)]) {
    const t = b.translation();
    b.setTranslation({ x: t.x, y: t.y + y, z: t.z }, true);
  }
};

/** This teammate stops being a bot and does nothing at all from now on. */
const statue = (sim: Simulation, ...who: number[]) => {
  sim.setRoster(sim.players.map((p, i) => ({ ai: p.isAI && !who.includes(i), name: p.name })));
  for (const i of who) if (sim.players[i]!.handle) sim.release(sim.players[i]!, 'manual');
};

describe('everybody gets across', () => {
  it.each(PLATFORM_KINDS)('%s: 2, 3 and 4 carriers on every difficulty, first time, without a drop', async (kind) => {
    for (const difficulty of levels)
      for (const bots of [1, 2, 3]) {
        const c = await crossing({ kind, profile: 'expert', difficulty, bots, seed: bots + 3 });
        const name = `${kind} ${difficulty} ${bots + 1}`;
        expect(c.through, `${name}: ${c.causes.join()}`).toBe(true);
        expect(c.maxTilt, name).toBeLessThan(25);
        expect(c.minGrip, `${name}: nobody nearly let go`).toBeGreaterThan(0.6);
        expect(c.splashes, name).toBe(0);
        expect(c.time, `${name}: s`).toBeLessThan(32);
        expect(c.waiting, `${name}: s of waiting for the bridge`).toBeLessThan(7);
      }
  }, 60_000);

  it('nothing explodes and nobody is stuck: 432 crossings by six kinds of simulated players', async () => {
    let dropped = 0;
    let careful = 0;
    const stuck: string[] = [];
    for (const kind of PLATFORM_KINDS)
      for (const difficulty of levels)
        for (const profile of ['expert', 'careful', 'average', 'impatient', 'clumsy', 'careless'] as const)
          for (const bots of [1, 3]) {
            const c = await crossing({ kind, profile, difficulty, bots, seed: 11 });
            const name = `${kind} ${difficulty} ${profile} ${bots + 1}`;
            if (!c.through && !c.dropped) stuck.push(name);
            if (c.dropped) dropped++;
            if (c.dropped && ['expert', 'careful'].includes(profile)) careful++;
            expect(c.topSpeed, `${name}: m/s`).toBeLessThan(16);
            expect(c.topSpin, `${name}: rad/s`).toBeLessThan(14);
            expect(c.spread, `${name}: thrown together`).toBeLessThan(0.02);
          }
    expect(stuck).toEqual([]);
    expect(careful).toBe(0);
    expect(dropped / 432).toBeLessThan(0.08);
  }, 240_000);

  it.each(SEQUENCES.map((s) => [s.join(' then '), s] as const))('two in a row: %s', async (_, [a, b]) => {
    for (const bots of [1, 3]) {
      const sim = await Simulation.create({ course: 'endless', seed: 5, aiTeammates: bots, rng: mulberry32(5) });
      sim.chunkSource = (s, i) => generateChunk(s, i, i === AT ? [a] : i === AT + 1 ? [b] : []);
      sim.setCourse('endless', 99);
      sim.start();
      expect(triesNeeded(sim, AT, () => guided(sim), { toZ: END - CHUNK_LEN, seconds: 90 })).toBe(1);
      expect(sim.checkpointIndex).toBeGreaterThanOrEqual(AT); // the checkpoint between the two counted
    }
  }, 60_000);

  it('real routes: every platform section of 6 seeds up to 1,400 m can be passed with the lives a player has', async () => {
    const stuck: string[] = [];
    let n = 0;
    for (const seed of seeds(6)) {
      const sim = await Simulation.create({ course: 'endless', seed, aiTeammates: 1, rng: mulberry32(seed) });
      sim.start();
      for (let i = 6; i < 60; i++) {
        const c = generateChunk(seed, i);
        if (!c.platforms.zones.length) continue;
        n++;
        if (!triesNeeded(sim, i, () => guided(sim))) stuck.push(`${seed}/${i} ${c.templates}`);
      }
    }
    expect(stuck).toEqual([]);
    expect(n).toBeGreaterThan(50);
  }, 240_000);
});

describe('fair to a team that just stands there', () => {
  it.each(PLATFORM_KINDS)('%s: nobody touches a key, and on Easy and Normal Grandma stays in her chair', async (kind) => {
    for (const difficulty of ['easy', 'normal'] as const)
      for (const bots of [1, 2, 3])
        for (const seed of [1, 2, 3]) {
          const sim = await facing([kind], { bots, difficulty, seed });
          const r = sim.platforms.list[0]!;
          const d = r.def;
          if (d.type === 'ferry') {
            r.state = { a: 0, phase: FERRY.boarding, t: 0 };
            sim.platforms.place(r);
            sim.platforms.setGates(r);
          }
          const [x, z] = d.type === 'ferry' ? [d.stops[0]!.x, d.stops[0]!.z] : [d.x, d.type === 'seesaw' && d.axis === 'pitch' ? d.z - P.seesaw.past : d.z];
          onto(sim, x, z, platformTop(d, r.state.a, x, z)! + (d.type === 'seesaw' ? 0.28 : 0.03));
          let slid = 0;
          stand(sim, d.type === 'ferry' ? 13 : 5, () => (slid = Math.max(slid, sim.grandma.slip)));
          const name = `${kind} ${difficulty} ${bots + 1}, seed ${seed}`;
          expect(sim.drops, name).toBe(0);
          if (d.wild < 1) expect(slid, `${name}: the first one of its kind is kind`).toBeLessThan(0.95);
        }
  }, 60_000);
});

describe('seesaws', () => {
  it('moves by weight: rests with the near end down, tips over when the team is past the middle, and comes back', async () => {
    const sim = await facing(['seesaw']);
    const events = heard(sim);
    const r = sim.platforms.list[0]!;
    const d = r.def as SeesawDef;
    stand(sim, 1);
    expect(r.state.a).toBeCloseTo(d.rest, 2);
    onto(sim, 0, d.z - 0.9, 0.7);
    let fastest = 0;
    stand(sim, 5, () => (fastest = Math.max(fastest, Math.abs(r.w))));
    expect(r.state.a).toBeLessThan(-0.9 * d.max);
    expect(fastest).toBeGreaterThan(0.1);
    expect(fastest).toBeLessThanOrEqual(P.seesaw.maxSpeed + 1e-6);
    expect(events).toContain('tip');
    onto(sim, 0, d.z - 9);
    stand(sim, 25);
    expect(r.state.a).toBeGreaterThan(0.75 * d.max);
  }, 30_000);

  it.each([1, 2, 3])('with %i bots it settles without swinging to and fro', async (bots) => {
    for (const kind of ['seesaw', 'seesawLong', 'seesawSide'] as const) {
      const sim = await facing([kind], { bots });
      const r = sim.platforms.list[0]!;
      const d = r.def as SeesawDef;
      onto(sim, 0, d.axis === 'pitch' ? d.z - 1.2 : d.z, d.height + 0.05);
      let turns = 0;
      let last = 0;
      stand(sim, 8, (i) => {
        if (i > 240 && Math.abs(r.w) > 0.01) {
          if (last && Math.sign(r.w) !== last) turns++;
          last = Math.sign(r.w);
        }
        expect(Math.abs(r.state.a)).toBeLessThanOrEqual(d.max + 1e-9);
      });
      expect(turns, kind).toBeLessThan(3);
      expect(sim.phase).toBe('playing');
    }
  }, 60_000);

  it('one carrier who runs ahead makes it tip early, and the chair feels it', async () => {
    const tilt = async (ahead: boolean) => {
      const sim = await facing(['seesaw'], { bots: 1 });
      const r = sim.platforms.list[0]!;
      const d = r.def as SeesawDef;
      onto(sim, 0, d.z + 0.6, d.height);
      stand(sim, 0.5);
      if (ahead) {
        statue(sim, 1);
        const p = sim.players[1]!;
        const z = d.z - d.hz + 0.6;
        p.body.setTranslation({ x: 0.5, y: platformTop(d, r.state.a, 0.5, z)! + FEET + 0.05, z }, true);
      }
      stand(sim, 2.5);
      return { a: r.state.a, tilt: sim.tiltDeg };
    };
    const [together, alone] = [await tilt(false), await tilt(true)];
    expect(together.a).toBeGreaterThan(0.1);
    expect(alone.a).toBeLessThan(together.a - 0.1);
  }, 30_000);

  it('the sideways one leans to the heavy side, slides you that way, and is level again as soon as nobody carries', async () => {
    const sim = await facing(['seesawSide']);
    const r = sim.platforms.list[0]!;
    const d = r.def as SeesawDef;
    onto(sim, 0.8, d.z, d.height + 0.05);
    stand(sim, 1.5);
    expect(r.state.a).toBeLessThan(-0.05); // + raises the right-hand side
    expect(sim.chair.translation().x).toBeGreaterThan(0.8);
    statue(sim, 0, 1);
    stand(sim, 4);
    expect(Math.abs(r.state.a)).toBeLessThan(0.02);
  }, 30_000);

  it('steadying helps', async () => {
    const worst = async (steady: boolean) => {
      const sim = await facing(['seesaw'], { bots: 1, difficulty: 'hard' });
      const d = sim.platforms.list[0]!.def as SeesawDef;
      onto(sim, 0, d.z - 1.4, d.height + 0.05);
      let max = 0;
      for (let i = 0; i < 200; i++) {
        sim.step([{ ...emptyInput(), stabilise: steady }]);
        if (i > 20) max = Math.max(max, sim.tiltDeg);
      }
      return max;
    };
    expect(await worst(true)).toBeLessThan(await worst(false) - 1);
  }, 30_000);
});

describe('trampolines', () => {
  const ready = async (kind: PlatformKind, bots = 1, difficulty: Difficulty = 'normal') => {
    const sim = await facing([kind], { bots, difficulty });
    const r = sim.platforms.list[0]!;
    const d = r.def as TrampDef;
    onto(sim, d.x, d.z, d.height);
    return { sim, r, d, events: heard(sim) };
  };

  it.each([1, 2, 3])('throws the chair and everybody (%i bots) at the same moment with the same speed, after a warning', async (bots) => {
    const { sim, r, d, events } = await ready('tramp', bots);
    let warned = 0;
    for (let i = 0; i < 240 && !sim.platforms.flight; i++) {
      sim.step([emptyInput()]);
      if (r.state.phase === TRAMP.charging) warned++;
    }
    expect(warned / 60).toBeGreaterThan(0.9);
    expect(sim.platforms.flight!.riders.size).toBe(bots + 1);
    const up = [sim.chair, ...sim.players.map((p) => p.body)].map((b) => b.linvel());
    for (const v of up) {
      expect(v.y).toBeCloseTo(up[0]!.y, 1);
      expect(v.y).toBeLessThanOrEqual(d.up);
      expect(v.z).toBeCloseTo(up[0]!.z, 0);
    }
    let apart = 0;
    let high = 0;
    for (let i = 0; i < 120 && sim.platforms.flight; i++) {
      sim.step([emptyInput()]);
      const y = sim.players.map((p) => p.body.translation().y);
      apart = Math.max(apart, Math.max(...y) - Math.min(...y));
      high = Math.max(high, sim.chair.translation().y);
    }
    expect(high).toBeGreaterThan(2.8); // in the air, all of them
    expect(high).toBeLessThan(5);
    expect(apart).toBeLessThan(0.15);
    expect(sim.players.every((p) => p.handle)).toBe(true);
    expect(events).toEqual(['charge', 'launch', 'land']);
  }, 30_000);

  it('comes down on the mark, softly, wherever on the bed they stood and however heavy the team', async () => {
    let worst = 0;
    for (const kind of ['tramp', 'trampBig', 'trampAngled', 'trampDouble'] as const)
      for (const bots of [1, 2, 3])
        for (const [dx, dz] of [[0, 0], [0.4, 0.3], [-0.4, -0.3]] as const) {
          const { sim, d } = await ready(kind, bots);
          onto(sim, d.x + dx, d.z + dz);
          let fall = 0;
          for (let i = 0; i < 400 && !sim.platforms.flight; i++) sim.step([emptyInput()]);
          while (sim.platforms.flight) sim.step([emptyInput()]);
          const at = sim.chair.translation();
          for (let v = -9; v < -0.5; ) {
            fall = v;
            sim.step([emptyInput()]);
            v = Math.min(...sim.players.map((p) => p.body.linvel().y));
          }
          worst = Math.max(worst, Math.hypot(at.x - d.to.x, at.z - d.to.z));
          expect(Math.abs(fall), `${kind}: m/s when the feet touch down`).toBeLessThan(P.tramp.cushion.end + 1.3);
        }
    expect(worst).toBeLessThan(0.45);
  }, 90_000);

  it('gravity is never touched, and one visit is one throw', async () => {
    const { sim, r, events } = await ready('tramp');
    stand(sim, 6, () => expect(sim.world.gravity.y).toBe(T.gravity));
    expect(events.filter((e) => e === 'launch')).toHaveLength(1);
    expect(r.state.phase).toBe(TRAMP.idle); // ready again once they are gone
    const d = r.def as TrampDef;
    onto(sim, d.x, d.z, d.height);
    stand(sim, 2.6);
    expect(events.filter((e) => e === 'launch')).toHaveLength(2);
  }, 30_000);

  it('never throws one of them alone: waits for the team, and stops when somebody steps off', async () => {
    const { sim, r, d, events } = await ready('tramp', 1);
    statue(sim, 1);
    stand(sim, 4);
    expect(events).not.toContain('launch'); // one of two holds: she is not even lifted
    sim.setRoster(sim.players.map((q, i) => ({ ai: i === 1, name: q.name })));
    for (let i = 0; i < 600 && r.state.phase !== TRAMP.charging; i++) sim.step([emptyInput()]);
    expect(r.state.phase).toBe(TRAMP.charging);
    onto(sim, d.x, d.z + 7);
    stand(sim, 1.5);
    expect(events).not.toContain('launch');
    expect(r.state.phase).toBe(TRAMP.idle);
  }, 30_000);

  it('the double one: the second throw comes by itself, once', async () => {
    const { sim, events } = await ready('trampDouble', 3);
    stand(sim, 6);
    expect(events).toEqual(['charge', 'launch', 'land', 'charge', 'launch', 'land']);
  }, 30_000);

  it('Grandma’s face goes from fright to delight, and she says so', async () => {
    const { sim } = await ready('trampBig');
    const moods = new Set<string>();
    const said: string[] = [];
    sim.events.on('dialogue', (e) => said.push(e.key));
    stand(sim, 4, () => sim.platforms.flight && moods.add(sim.grandma.mood));
    expect(moods).toContain('SCARED');
    expect(moods).toContain('CELEBRATING');
    expect(said).toEqual(expect.arrayContaining(['takeOff', 'touchDown']));
  }, 30_000);
});

describe('moving bridges', () => {
  it.each(['bridge', 'bridgeSide', 'bridgeLift', 'bridgeTwo'] as const)('%s: comes when the team comes, leaves when all are aboard, arrives, and is where the timetable says', async (kind) => {
    const sim = await facing([kind], { bots: 3 });
    const events = heard(sim);
    const r = sim.platforms.list[0]!;
    const d = r.def as FerryDef;
    const phases: number[] = [];
    const pilot = new Autopilot(sim);
    let before = r.track.p;
    for (let i = 0; i < 60 * 40 && sim.chair.translation().z > END; i++) {
      sim.step([pilot.input()]);
      if (phases[phases.length - 1] !== r.state.phase) phases.push(r.state.phase);
      const v = Math.hypot(r.track.p.x - before.x, r.track.p.y - before.y, r.track.p.z - before.z) * 60;
      expect(v).toBeLessThan(r.state.phase === FERRY.coming ? 4 : 2.6); // no jumps
      before = r.track.p;
      const top = ferryAt(d, r.state.a);
      expect(Math.abs(top.x - r.track.p.x) + Math.abs(top.z - r.track.p.z)).toBeLessThan(1e-4);
    }
    expect(phases.slice(0, 5)).toEqual([FERRY.coming, FERRY.boarding, FERRY.leaving, FERRY.riding, FERRY.arrived]);
    expect(events).toEqual(['bell', 'depart', 'arrive']);
    expect(sim.chair.translation().z).toBeLessThan(END);
  }, 40_000);

  it.each([1, 2, 3])('carries %i bots, the player and the chair along: nobody slides, nobody loses grip, nothing is added twice', async (bots) => {
    for (const kind of ['bridge', 'bridgeSide', 'bridgeTwo', 'bridgeLift'] as const) {
      const sim = await facing([kind], { bots });
      const r = sim.platforms.list[0]!;
      const d = r.def as FerryDef;
      r.state = { a: 0, phase: FERRY.boarding, t: 0 };
      sim.platforms.place(r);
      sim.platforms.setGates(r);
      onto(sim, d.stops[0]!.x, d.stops[0]!.z, 0.03);
      stand(sim, 1.5);
      const rel = () => sim.players.map((p) => ({ x: p.body.translation().x - r.track.p.x, z: p.body.translation().z - r.track.p.z }));
      const start = rel();
      let slid = 0;
      let grip = 1;
      let fastest = 0;
      let i = 0;
      for (; i < 60 * 14 && r.state.phase !== FERRY.arrived; i++) {
        sim.step([emptyInput()]);
        rel().forEach((p, k) => (slid = Math.max(slid, Math.hypot(p.x - start[k]!.x, p.z - start[k]!.z))));
        for (const p of sim.players) {
          grip = Math.min(grip, p.grip);
          fastest = Math.max(fastest, Math.hypot(p.body.linvel().x, p.body.linvel().z));
        }
      }
      expect(r.state.phase, kind).toBe(FERRY.arrived);
      expect(slid, `${kind}: m along the deck`).toBeLessThan(0.35);
      expect(grip, kind).toBeGreaterThan(0.95);
      expect(fastest, `${kind}: m/s`).toBeLessThan(2.7); // twice the deck's speed would be over 4
    }
  }, 60_000);

  it('a jump on a moving deck lands on the same planks', async () => {
    const sim = await facing(['bridge'], { bots: 1 });
    const r = sim.platforms.list[0]!;
    const d = r.def as FerryDef;
    r.state = { a: 0, phase: FERRY.boarding, t: 0 };
    sim.platforms.place(r);
    sim.platforms.setGates(r);
    onto(sim, 0, d.stops[0]!.z, 0.03);
    while (r.state.phase !== FERRY.riding || r.state.t < 1.6) sim.step([emptyInput()]);
    const me = sim.players[0]!;
    const before = me.body.translation().z - r.track.p.z;
    sim.step([{ ...emptyInput(), jump: true }]);
    let air = 0;
    for (let i = 0; i < 60; i++) {
      sim.step([emptyInput()]);
      if (!me.onGround) air++;
    }
    expect(air).toBeGreaterThan(20);
    expect(Math.abs(me.body.translation().z - r.track.p.z - before)).toBeLessThan(0.5);
  }, 30_000);

  it('waits for a teammate who is still on the bank, but not for ever; the ducks bring him over', async () => {
    const sim = await facing(['bridge'], { bots: 2 });
    const events = heard(sim);
    const r = sim.platforms.list[0]!;
    const d = r.def as FerryDef;
    r.state = { a: 0, phase: FERRY.boarding, t: 0 };
    sim.platforms.place(r);
    sim.platforms.setGates(r);
    statue(sim, 2);
    const p = sim.players[2]!;
    onto(sim, 0, d.stops[0]!.z, 0.03);
    p.body.setTranslation({ x: 3.5, y: FEET, z: d.stops[0]!.z + 5.5 }, true);
    stand(sim, 4);
    expect(events).toEqual([]);
    stand(sim, 5);
    expect(events.slice(0, 2)).toEqual(['bell', 'depart']);
    stand(sim, 4);
    expect(sim.platforms.leftBehind(p) || p.body.translation().z > r.track.p.z).toBe(true);
    // into the water: back beside the chair, on whatever she is on
    p.body.setTranslation({ x: 3.5, y: 0, z: sim.platforms.ponds[0]!.z0 - 2 }, true);
    stand(sim, 2);
    expect(events).toEqual(expect.arrayContaining(['splash', 'back']));
    const c = sim.chair.translation();
    const t = p.body.translation();
    expect(Math.hypot(t.x - c.x, t.z - c.z)).toBeLessThan(2.6);
    expect(t.y).toBeGreaterThan(FEET - 0.1);
    expect(sim.phase).toBe('playing');
  }, 40_000);

  it('gates: shut while there is no deck, open to get on and off, and bots stop in front of them', async () => {
    const sim = await facing(['bridge'], { bots: 3 });
    const r = sim.platforms.list[0]!;
    const open = () => [r.gates!.near.every((g) => !g.isEnabled()), r.gates!.far.every((g) => !g.isEnabled())];
    expect(open()).toEqual([false, false]);
    // a leader who walks on regardless
    for (let i = 0; i < 60 * 8 && r.state.phase < FERRY.boarding; i++) sim.step([{ ...emptyInput(), moveZ: -1 }]);
    expect(sim.phase).toBe('playing');
    expect(sim.chair.translation().z).toBeGreaterThan(sim.platforms.ponds[0]!.z0); // she is still on dry land
    expect(open()).toEqual([true, false]);
  }, 30_000);

  it('never lands on anybody: a lift does not come down while somebody stands below', async () => {
    const sim = await facing(['bridgeLift'], { bots: 1 });
    const r = sim.platforms.list[0]!;
    const d = r.def as FerryDef;
    statue(sim, 1);
    const p = sim.players[1]!;
    const back = () => {
      r.state = { a: 1, phase: FERRY.away, t: 0 };
      sim.platforms.place(r);
      sim.platforms.setGates(r);
    };
    p.body.setTranslation({ x: d.stops[0]!.x, y: FEET, z: d.stops[0]!.z + d.hz + 0.4 }, true);
    back();
    stand(sim, 3);
    expect(r.state.phase).toBe(FERRY.away);
    p.body.setTranslation({ x: 5, y: FEET, z: d.stops[0]!.z + 7 }, true);
    stand(sim, 1);
    expect(r.state.phase).toBe(FERRY.coming);
  }, 30_000);
});

describe('a team that fools about', () => {
  it.each(PLATFORM_KINDS)('%s: runs to the side and jumps with the chair, twice: across or dropped, but never hung up somewhere', async (kind) => {
    for (const bots of [1, 2, 3])
      for (const dir of [-1, 1])
        for (const at of [0.2, 0.5, 0.8]) {
          const sim = await facing([kind], { bots, difficulty: 'normal' });
          const pilot = new Autopilot(sim);
          const zone = sim.platforms.zones[0]!;
          let fooling = 0;
          let over = false;
          sim.events.on('fall', () => (over = true));
          for (let i = 0; i < 2700 && !over; i++) {
            const inp = pilot.input();
            const c = sim.chairTrack.p;
            if ((fooling || c.z < zone.z0 + (zone.z1 - zone.z0) * at) && fooling < 80) {
              fooling++;
              Object.assign(inp, { moveX: dir, moveZ: 0, stabilise: false, jump: fooling === 10 || fooling === 60 });
            } else if (fooling) {
              // beside a seesaw now: walk on along it, as anybody would
              const beside = sim.platforms.list.find(({ def: d }) => d.type === 'seesaw' && Math.abs(c.z - d.z) < d.hz + 4.6 && Math.abs(c.x) > d.hx);
              if (beside) Object.assign(inp, { moveX: Math.abs(c.x) < 3.9 ? Math.sign(c.x) : 0, moveZ: Math.abs(c.x) < 3.5 ? 0 : -1 });
            }
            sim.step([inp]);
            if (c.z < zone.z1 - 1.2) over = true;
          }
          expect(over, `${kind}, ${bots + 1} carriers, to ${dir}, at ${at}: chair ${JSON.stringify(sim.chairTrack.p)}`).toBe(true);
        }
  }, 90_000);

  it('people may go over the rail, the chair may not, and only while nobody flies does the padding hold it', async () => {
    const boat = await facing(['bridge'], { bots: 1 });
    const only = (sim: Simulation) => sim.platforms.list[0]!.body;
    const holds = (sim: Simulation, group: number, x: number, y: number) => {
      const b = only(sim).translation();
      return !!sim.world.castRay(new RAPIER.Ray({ x: b.x, y: b.y + y, z: b.z }, { x: Math.sign(x), y: 0, z: 0 }), Math.abs(x), true, undefined, group);
    };
    stand(boat, 0.1);
    for (const side of [-3, 3]) {
      expect(holds(boat, GROUPS.chair, side, 1.8)).toBe(true);
      expect(holds(boat, GROUPS.player, side, 1.8)).toBe(false);
      expect(holds(boat, GROUPS.player, side, 0.6)).toBe(true);
    }
    const tramp = await facing(['tramp'], { bots: 1 });
    stand(tramp, 0.1);
    expect(holds(tramp, GROUPS.chair, 3.5, 1.8)).toBe(true);
    expect(holds(tramp, GROUPS.player, 3.5, 1.8)).toBe(false);
    const pilot = new Autopilot(tramp);
    for (let i = 0; i < 900 && !tramp.platforms.flight; i++) tramp.step([pilot.input()]);
    expect(tramp.platforms.flight).not.toBeNull();
    tramp.step([pilot.input()]);
    expect(holds(tramp, GROUPS.chair, 3.5, 1.8)).toBe(false);
  }, 30_000);
});

describe('water, checkpoints and clearing up', () => {
  it('a carrier who falls in is back beside the chair in about a second; Grandma in the pond is a drop, and says why', async () => {
    const sim = await facing(['tramp'], { bots: 3 });
    const events = heard(sim);
    const pond = sim.platforms.ponds[0]!;
    const p = sim.players[1]!;
    p.body.setTranslation({ x: 5, y: -0.1, z: pond.z0 - 2 }, true);
    stand(sim, 0.3);
    expect(events).toContain('splash');
    stand(sim, 1.2);
    expect(events).toContain('back');
    expect(Math.abs(p.body.translation().z - sim.chair.translation().z)).toBeLessThan(3);
    expect(sim.phase).toBe('playing');
    onto(sim, 5, pond.z0 - 2.4, -0.4);
    stand(sim, 1);
    expect(['falling', 'failed']).toContain(sim.phase);
    expect(sim.lastDrop).toMatchObject({ cause: 'platform', what: 'pond' });
  }, 30_000);

  it.each(PLATFORM_KINDS)('%s: a drop half way brings the team back to dry land in front of it, with everything reset', async (kind) => {
    const sim = await facing([kind], { bots: 3 });
    const pilot = new Autopilot(sim);
    for (let i = 0; i < 60 * 25 && !sim.platforms.airborne && sim.chair.translation().z > sim.platforms.zones[0]!.z0 - 4; i++) sim.step([pilot.input()]);
    sim.restartFromCheckpoint();
    const spawn = sim.level.checkpoints[sim.checkpointIndex]!.spawn;
    expect(Math.abs(sim.chair.translation().z - spawn.z)).toBeLessThan(0.1);
    expect(sim.platforms.airborne).toBe(false);
    for (const r of sim.platforms.list) {
      expect(r.w).toBe(0);
      expect(r.state.phase).toBe(0);
      for (const p of sim.players) expect(platformTop(r.def, r.state.a, p.body.translation().x, p.body.translation().z)).toBeNull();
    }
    for (const p of sim.players) expect(sim.platforms.overPond(p.body.translation().x, p.body.translation().z)).toBe(false);
    stand(sim, 1);
    expect(sim.phase).toBe('playing');
    const walk = guided(sim);
    for (let i = 0; i < 60 * 60 && sim.chair.translation().z > END; i++) sim.step([walk(sim)]);
    expect(sim.chair.translation().z).toBeLessThan(END); // and it works again
  }, 40_000);

  it('a chunk that is left behind takes its bodies, colliders and gates with it, and never while somebody is on it', async () => {
    const sim = await Simulation.create({ course: 'endless', seed: 3, aiTeammates: 1, rng: mulberry32(3) });
    sim.chunkSource = (s, i) => generateChunk(s, i, i ? [PLATFORM_KINDS[i % 12]!] : []);
    sim.setCourse('endless', 3);
    const count = () => [sim.world.bodies.len(), sim.world.colliders.len(), sim.envColliders.size, sim.platforms.list.length];
    const lens: number[][] = [];
    for (let i = 2; i < 62; i++) {
      sim.streamCourse(chunkStart(i) - 3);
      if (i % 12 === 2) lens.push(count());
      expect(sim.platforms.list.every((r) => sim.chunks.has(r.chunk))).toBe(true);
      expect(sim.platforms.ponds.length).toBe([...sim.chunks.values()].flatMap((c) => c.platforms.ponds).length);
    }
    for (const l of lens) expect(l).toEqual(lens[0]);
    expect(sim.chunks.has(60)).toBe(true); // the one behind stays loaded
    sim.setCourse('story');
    expect(sim.platforms.list).toEqual([]);
    expect(sim.platforms.ponds).toEqual([]);
  }, 60_000);

  it('the same run twice is the same run', async () => {
    const run = async () => {
      const sim = await facing(['trampAngled'], { bots: 2, seed: 4 });
      const pilot = new Autopilot(sim);
      const out: number[] = [];
      for (let i = 0; i < 700; i++) {
        sim.step([pilot.input()]);
        if (i % 50 === 0) out.push(sim.chair.translation().x, sim.chair.translation().y, sim.tiltDeg, sim.platforms.list[0]!.state.a);
      }
      return out;
    };
    expect(await run()).toEqual(await run());
  }, 30_000);

  it('Story knows nothing of any of this', async () => {
    const sim = await Simulation.create({ aiTeammates: 1, rng: mulberry32(1) });
    sim.start();
    stand(sim, 3);
    expect(sim.platforms.any).toBe(false);
    expect(sim.platforms.near(-50)).toBe(false);
    expect(sim.platforms.hold()).toBe(false);
  });
});
