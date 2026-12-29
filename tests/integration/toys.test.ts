import { describe, expect, it } from 'vitest';
import { TUNING as T } from '../../src/config/tuning';
import { SHIPPED_TOYS, type ToyKind } from '../../src/config/toys';
import { DIFFICULTIES, type Difficulty } from '../../src/config/difficulty';
import { TOY_PRESETS, type ToyPreset } from '../../src/dev/ToyPresets';
import type { TemplateKind } from '../../src/maps/Endless';
import { emptyInput } from '../../src/core/types';
import { Simulation } from '../../src/sim/Simulation';
import { toyArrives } from '../../src/maps/Toys';
import { describeDrop } from '../../src/ui/DropText';
import { currentHint } from '../../src/ui/Hints';
import { facing, moveTeam } from '../support/machines';
import { mulberry32, run } from '../support/sim';
import { oldWait, summarise, trial, type Trial } from '../support/trials';

/** The toy truck and the beach balls of Endless with real physics. Simulated players: what is possible, never what is fun. */
const LEVELS = Object.keys(DIFFICULTIES) as Difficulty[];
const KINDS: [TemplateKind, ToyKind][] = [['truck', 'truck'], ['balls', 'ball']];

interface Hit { sim: Simulation; hits: number; solid: number; emergencies: number; caught: number; fell: boolean; tilt: number; speed: number; thrown: boolean; minGrip: number; atOnce: number }

/**
 * The team stands still, rested, with the middle of the chair `dz` in front of the lane, half a second before the first toy
 * arrives. `reply`: seconds after the first hit until you hold Q (Infinity = never). `seconds`: how long to watch after it.
 */
async function stand(kind: TemplateKind, dz: number, o: { preset?: ToyPreset; difficulty?: Difficulty; bots?: number; seed?: number; reply?: number; seconds?: number } = {}): Promise<Hit> {
  const sim = await facing([kind], { difficulty: o.difficulty, bots: o.bots, seed: o.seed ?? 1, toys: TOY_PRESETS[o.preset ?? 'final'] });
  run(sim, 1);
  moveTeam(sim, 0, Math.max(...sim.toyZones[0]!.lanes) + dz);
  for (const p of sim.players) p.grip = 1;
  const toy = sim.movers.find((m) => m.def.toy)!.def;
  for (let t = sim.moverTime; ; t += 0.01) {
    const eta = toyArrives(toy, t, sim.toyPace, 0);
    if (eta !== null && eta > 0.4 && eta <= 0.5) {
      sim.moverTime = sim.prevMoverTime = t;
      break;
    }
  }
  const r: Hit = { sim, hits: 0, solid: 0, emergencies: 0, caught: 0, fell: false, tilt: 0, speed: 0, thrown: false, minGrip: 1, atOnce: 0 };
  let since = -1;
  const hit = () => (r.hits++, since < 0 && (since = 0));
  for (const e of ['knockback', 'bonk', 'walloped', 'impact'] as const) sim.events.on(e, hit);
  sim.events.on('toy', ({ power }) => power >= 0.5 && r.solid++);
  sim.events.on('emergency', () => r.emergencies++);
  sim.events.on('caught', () => r.caught++);
  sim.events.on('fall', (f) => ((r.fell = true), (r.thrown = !f.missedCatch)));
  for (let i = 0; i < 600 && since < (o.seconds ?? 4) && !r.fell; i++) {
    const before = sim.players.map((p) => p.grip);
    sim.step([{ ...emptyInput(), stabilise: since >= (o.reply ?? 0.5) }]);
    if (since >= 0) since += 1 / 60;
    r.tilt = Math.max(r.tilt, sim.tiltDeg);
    if (since >= 0 && since < 0.5) r.speed = Math.max(r.speed, Math.abs(sim.chair.linvel().x));
    sim.players.forEach((p, k) => {
      r.atOnce = Math.max(r.atOnce, before[k]! - p.grip);
      r.minGrip = Math.min(r.minGrip, p.grip);
    });
  }
  return r;
}

describe('a hit has a limited size', () => {
  it('no single thump, and no whole run, gives the chair more than the tuning allows', async () => {
    for (const [kind, what] of KINDS)
      for (const difficulty of LEVELS)
        for (const bots of [1, 3])
          for (const dz of [0.1, -1.5]) {
            const { sim } = await stand(kind, dz, { difficulty, bots, seconds: 4 });
            expect(sim.toyForces.biggest).toBeGreaterThan(0);
            expect(sim.toyForces.biggest).toBeLessThanOrEqual(T.toys[what].maxImpulse + 1e-6);
          }
  }, 60_000);

  it('the chair used to be sent off at more than 5 m/s; now a full hit gives it less than what one thump can', async () => {
    const m = T.chair.baseMass + T.chair.grandmaMass;
    for (const [kind, what] of KINDS) {
      const was = await stand(kind, 0.1, { preset: 'original', seconds: 4 });
      const is = await stand(kind, 0.1, { preset: 'limited', seconds: 4 });
      expect(was.speed).toBeGreaterThan(5);
      expect(is.speed).toBeLessThan(T.toys[what].direct.impulse / m + 0.6);
      expect(is.speed).toBeGreaterThan(0.8); // still a proper thump
    }
  });

  it('a brush wobbles, a shove moves you, a full hit is something to deal with; a ball does less than the truck', async () => {
    const tilt = async (kind: TemplateKind, dz: number) => (await stand(kind, dz, { seconds: 4 })).tilt;
    const [brush, full] = [await tilt('truck', 2.35), await tilt('truck', 0.1)];
    expect(brush).toBeLessThan(8);
    expect(full).toBeGreaterThan(18);
    expect(await tilt('balls', 0.1)).toBeLessThan(full);
    for (const k of ['truck', 'ball'] as const) {
      const { light, medium, direct } = T.toys[k];
      for (const f of ['speed', 'impulse', 'slide', 'gripLoss'] as const) {
        expect(light[f]).toBeLessThan(medium[f]);
        expect(medium[f]).toBeLessThan(direct[f]);
      }
    }
    for (const level of ['light', 'medium', 'direct'] as const) expect(T.toys.ball[level].impulse).toBeLessThan(T.toys.truck[level].impulse);
  });

  it('fades as the chair tips: a toy never throws her straight out, there is always the moment to save her', async () => {
    for (const [kind] of KINDS)
      for (const difficulty of LEVELS)
        for (const bots of [1, 3])
          for (let seed = 1; seed <= 4; seed++) expect((await stand(kind, 0.1, { difficulty, bots, seed, reply: Infinity, seconds: 5 })).thrown).toBe(false);
  }, 60_000);
});

describe('one mishap does not become three', () => {
  it('one run across the path is one proper hit, on whoever it meets first', async () => {
    for (const bots of [1, 3])
      for (const dz of [0.1, 1.5, -1.5]) {
        const { solid } = await stand('truck', dz, { bots, seconds: 1.8 });
        expect(solid).toBe(1);
      }
  });

  it('two balls that meet in the middle don’t both hit home, and what comes next only brushes past', async () => {
    for (const difficulty of LEVELS) {
      const sim = await facing(['balls'], { difficulty });
      run(sim, 1);
      const z = Math.max(...sim.toyZones[0]!.lanes) - 0.75;
      moveTeam(sim, 0, z);
      const at: number[] = [];
      let brushes = 0;
      sim.events.on('toy', ({ power }) => (power >= 0.5 ? at.push(sim.realTime) : brushes++));
      for (let i = 0; i < 60 * 14; i++) {
        const c = sim.chair.translation();
        if (Math.hypot(c.x, c.z - z) > 0.5 && sim.tiltDeg < 5) moveTeam(sim, 0, z); // back between the lanes, for as long as it takes
        sim.step([{ ...emptyInput(), stabilise: true }]);
      }
      expect(sim.phase).toBe('playing');
      expect(at.length).toBeGreaterThan(1);
      expect(brushes).toBeGreaterThan(0);
      for (let i = 1; i < at.length; i++) expect(at[i]! - at[i - 1]!).toBeGreaterThanOrEqual(T.toys.calm[difficulty] - 0.02);
    }
  });

  it('the chair is not held between the lanes: standing there, the team can still walk out', async () => {
    for (const bots of [1, 3]) {
      const { sim } = await stand('balls', -0.75, { bots, seconds: 0 });
      run(sim, 5, (t) => ({ moveZ: -1, stabilise: t > 0.4 && sim.grandma.emergency }));
      expect(sim.chair.translation().z).toBeLessThan(sim.toyZones[0]!.clear);
    }
  });

  it('grip: nobody loses it all at once, and a ball alone never opens a hand', async () => {
    for (const [kind, what] of KINDS)
      for (const difficulty of LEVELS)
        for (const dz of [1.5, -1.5]) {
          const r = await stand(kind, dz, { difficulty, seconds: 2.4 });
          expect(r.atOnce).toBeLessThan(T.toys[what].direct.gripLoss * T.toys.scale.hard + 0.06);
          expect(r.sim.carriers().length).toBe(2); // rested hands hold on, even through a full hit
          if (what === 'ball') expect(r.minGrip).toBeGreaterThan(0.6);
        }
  });
});

describe('recovery', () => {
  it('a full truck hit on Normal is an emergency, and holding Q half a second later saves her every time; doing nothing does not', async () => {
    for (const bots of [1, 3])
      for (let seed = 1; seed <= 5; seed++) {
        const saved = await stand('truck', 0.1, { bots, seed, seconds: 2.6 });
        expect([saved.emergencies, saved.caught, saved.fell]).toEqual([1, 1, false]);
        const idle = await stand('truck', 0.1, { bots, seed, seconds: 5, reply: Infinity });
        expect([idle.emergencies, idle.caught, idle.fell]).toEqual([1, 0, true]);
        expect(idle.sim.lastDrop).toMatchObject({ cause: 'hazard', what: 'truck', missedCatch: true });
      }
  }, 60_000);

  it('Easy, Normal, Hard: a full hit tips her further each time, and Q still saves her on Hard', async () => {
    for (const [kind] of KINDS) {
      const r = await Promise.all(LEVELS.map((difficulty) => stand(kind, 0.1, { preset: 'final', difficulty, seconds: 2.4, reply: 0.4 })));
      expect(r[0]!.tilt).toBeLessThan(r[1]!.tilt);
      expect(r[1]!.tilt).toBeLessThan(r[2]!.tilt);
      expect(r.some((x) => x.fell)).toBe(false);
    }
    const { pace, scale, calm } = T.toys;
    for (const p of [pace.truck, pace.ball, scale]) expect(p.easy < p.normal && p.normal < p.hard).toBe(true);
    expect(calm.easy > calm.normal && calm.normal > calm.hard).toBe(true);
  });

  it('says who did it', async () => {
    const r = await stand('truck', 1.5, { reply: Infinity, seconds: 1.2 });
    const why = r.sim['causes' as keyof Simulation] as unknown as { current(t: number): { cause: string; what?: string } };
    expect(why.current(r.sim.realTime)).toMatchObject({ cause: 'hazard', what: 'truck' });
    expect(describeDrop({ cause: 'hazard', what: 'ball', missedCatch: false, tilt: 30 }, () => 'x', 0, false).title).toContain('beach ball');
  });
});

describe('fair', () => {
  it('somebody who waits at the line for the right moment is never touched: every difficulty, one bot and three', async () => {
    for (const [kind] of KINDS)
      for (const difficulty of LEVELS)
        for (const bots of [1, 3])
          for (let seed = 1; seed <= 6; seed++) {
            const t = await trial({ kinds: [kind], profile: 'expert', difficulty, bots, seed });
            expect([t.through, t.touches, t.emergencies], `${kind} ${difficulty} ${bots} bots seed ${seed}`).toEqual([true, 0, 0]);
          }
  }, 120_000);

  it('far more near-drops are saved than before, with the same players, seeds and clock', async () => {
    const all = async (preset: ToyPreset) => {
      const out: Trial[] = [];
      for (const [kind] of KINDS) for (const profile of ['clumsy', 'impatient'] as const) for (const bots of [1, 3]) for (let seed = 1; seed <= 8; seed++)
        out.push(await trial({ kinds: [kind], profile, difficulty: 'normal', bots, seed, prepare: (s) => { s.toys = TOY_PRESETS[preset]; }, chunk: oldWait }));
      return summarise(out);
    };
    const [was, limited, final] = [await all('original'), await all('limited'), await all('final')];
    expect(was.drop).toBeGreaterThan(0.15);
    for (const s of [limited, final]) {
      expect(s.drop).toBeLessThan(was.drop / 2);
      expect(s.caught).toBeGreaterThan(was.caught + 0.25);
      expect(s.emergency).toBeGreaterThan(0.02); // still something to be careful of
    }
  }, 120_000);

  it('tells you when to go, the first times', async () => {
    const sim = await facing(['truck'], {});
    run(sim, 0.5);
    moveTeam(sim, 0, sim.toyZones[0]!.wait);
    for (const p of sim.players) p.grip = 1;
    const said = new Set<string>();
    for (let i = 0; i < 60 * 7; i++) {
      sim.step([emptyInput()]);
      const h = currentHint(sim, false);
      if (h?.id === 'toy-truck') said.add(h.html);
    }
    expect([...said].some((s) => s.startsWith('Wait at the line'))).toBe(true);
    expect([...said].some((s) => s.startsWith('<b>Now!</b>'))).toBe(true);
    expect(currentHint(sim, false, () => false)?.id).not.toBe('toy-truck'); // …and not for ever
  });
});

describe('what stays as it was', () => {
  it('Story: its truck is still a solid thing that knocks people over the old way, and no toy rule touches it', async () => {
    const sim = await Simulation.create({ course: 'story', aiTeammates: 1, rng: mulberry32(1) });
    expect(sim.toyZones).toEqual([]);
    const truck = sim.mover('truck')!;
    expect(truck.collider.isSensor()).toBe(false);
    sim.start();
    let knocked = 0, toys = 0;
    sim.events.on('knockback', () => knocked++);
    sim.events.on('toy', () => toys++);
    run(sim, 0.5);
    const p = sim.players[0]!;
    p.body.setTranslation({ x: 0, y: 0.8, z: -19 }, true);
    for (let i = 0; i < 60 * 5 && !knocked; i++) sim.step([emptyInput()]);
    expect(knocked).toBe(1);
    expect(p.stun).toBeCloseTo(T.knock.stun, 1);
    expect([toys, sim.toyForces.biggest]).toEqual([0, 0]);
  });

  it('the game ships with "final"; the other two are for development, and "original" is the old moving wall', async () => {
    const sim = await Simulation.create({ course: 'endless' });
    expect(sim.toys).toBe(SHIPPED_TOYS);
    expect(TOY_PRESETS.final).toBe(SHIPPED_TOYS);
    expect(TOY_PRESETS.original.bounded).toBe(false);
    const old = await facing(['truck'], { toys: TOY_PRESETS.original });
    const is = await facing(['truck'], {});
    expect(old.movers.find((m) => m.def.toy)!.collider.isSensor()).toBe(false);
    expect(is.movers.find((m) => m.def.toy)!.collider.isSensor()).toBe(true);
    expect(old.toyPace).toEqual({ truck: 1, ball: 1 });
  });

  it('the swinging lamp and the traffic are nobody’s toys', async () => {
    const sim = await facing(['lamp', 'road'], {});
    expect(sim.toyZones).toEqual([]);
    expect(sim.movers.length).toBeGreaterThan(1);
    expect(sim.movers.some((m) => m.collider.isSensor())).toBe(false);
  });
});
