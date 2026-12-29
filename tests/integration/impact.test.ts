import { describe, expect, it } from 'vitest';
import { TUNING as T } from '../../src/config/tuning';
import { SHIPPED_IMPACT } from '../../src/config/impact';
import { PRESETS, type PresetName } from '../../src/dev/ImpactPresets';
import { COURSE, LAB_SEED, useLab } from '../../src/dev/ObstacleLab';
import type { Difficulty } from '../../src/config/difficulty';
import { MACHINE_KINDS, type MachineKind } from '../../src/maps/Machines';
import { emptyInput } from '../../src/core/types';
import { Simulation } from '../../src/sim/Simulation';
import type { Profile } from '../support/profiles';
import { summarise, trial, type Trial } from '../support/trials';
import { facing, moveTeam } from '../support/machines';
import { mulberry32, run } from '../support/sim';

const NAMES = Object.keys(PRESETS) as PresetName[];
const LEVELS: Difficulty[] = ['easy', 'normal', 'hard'];
const walks = async (preset: PresetName, o: { kinds: readonly MachineKind[]; profiles: Profile[]; levels?: Difficulty[]; bots?: number[]; seeds?: number }): Promise<Trial[]> => {
  const out: Trial[] = [];
  for (const kind of o.kinds) for (const profile of o.profiles) for (const difficulty of o.levels ?? (['normal'] as const)) for (const bots of o.bots ?? [1])
    for (let seed = 1; seed <= (o.seeds ?? 4); seed++) out.push(await trial({ kinds: [kind], profile, difficulty, bots, seed, prepare: (s) => { s.impact = PRESETS[preset]; } }));
  return out;
};
const quiet = (sim: Simulation) => ((sim.surprises as unknown as { cooldown: number }).cooldown = 1e9);

describe('presets', () => {
  it('the game ships with "enhanced"; "current" switches off everything that is new', async () => {
    const sim = await Simulation.create({ course: 'endless' });
    expect(sim.impact).toBe(SHIPPED_IMPACT);
    expect(PRESETS.enhanced).toBe(SHIPPED_IMPACT);
    const A = PRESETS.current;
    expect([A.flair, A.crew, A.regroup, A.mercy.share, A.mercy.clock, A.belt.tear, A.belt.lurch, A.belt.digIn, A.water.stumble]).toEqual([0, 0, false, 1, 1, 0, 0, 1, 0]);
    expect(Object.values(A.scale)).toEqual([1, 1, 1]);
    for (const h of [A.hammer.light, A.hammer.medium, A.hammer.direct]) expect([h.jolt, h.slide, h.stumble]).toEqual([0, 0, 0]);
  });

  it('change how hard machines hit, never where they stand or when they move', async () => {
    const seen = await Promise.all(NAMES.map(async (n) => {
      const sim = await Simulation.create({ course: 'endless', seed: 5, rng: mulberry32(1) });
      sim.impact = PRESETS[n];
      useLab(sim, { course: true, kinds: ['hammer'], level: 0 });
      sim.setCourse('endless', LAB_SEED);
      sim.start();
      const at = [];
      for (let i = 0; i < 6; i++) {
        sim.streamCourse(-i * 48);
        run(sim, 0.5);
        at.push(JSON.stringify([sim.machines, sim.moverTime, sim.machineScale, sim.beltScale]));
      }
      return at;
    }));
    expect(seen[1]).toEqual(seen[0]);
    expect(seen[2]).toEqual(seen[0]);
    expect(new Set(COURSE)).toEqual(new Set(MACHINE_KINDS)); // the course to compare them on has every machine
  });
});

describe('fair at any strength', () => {
  it.each(NAMES)('%s: whoever reads the machine gets through every variation on every difficulty, one bot or three', async (preset) => {
    const list = await walks(preset, { kinds: MACHINE_KINDS, profiles: ['expert'], levels: LEVELS, bots: [1, 3], seeds: 2 });
    expect(list).toHaveLength(MACHINE_KINDS.length * 12);
    expect(list.filter((t) => t.dropped || !t.through)).toEqual([]);
    expect(list.every((t) => t.hits === 0)).toBe(true);
  }, 240_000);

  it('a careful beginner is never dropped by a machine, and an average one hardly ever', async () => {
    const careful = summarise(await walks('enhanced', { kinds: MACHINE_KINDS, profiles: ['careful'], levels: LEVELS, seeds: 3 }));
    const average = summarise(await walks('enhanced', { kinds: MACHINE_KINDS, profiles: ['average'], levels: LEVELS, seeds: 3 }));
    expect(careful.drop).toBe(0);
    expect(average.drop).toBeLessThan(0.04);
    expect(average.stuck).toBe(0);
  }, 240_000);

  it('one swing, one hit: the same hammer does not count twice against the same carrier', async () => {
    let hits = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const sim = await facing(['hammer2'], { seed, clock: seed, bots: 3 });
      quiet(sim);
      const last = new Map<number, number>();
      const hit = ({ playerId }: { playerId: number }) => {
        hits++;
        expect(sim.realTime - (last.get(playerId) ?? -Infinity)).toBeGreaterThanOrEqual(T.impact.hammer.again - 1e-6);
        last.set(playerId, sim.realTime);
      };
      sim.events.on('knockback', hit);
      sim.events.on('bonk', hit);
      moveTeam(sim, 0, sim.machines.hammers[0]!.z + 0.5);
      run(sim, 9, () => ({ stabilise: true }));
    }
    expect(hits).toBeGreaterThan(10);
  }, 60_000);

  it('machines bring her to the edge, but never throw her straight out: there is always a moment to save her', async () => {
    let edge = 0;
    for (const kind of ['hammer', 'hammer2', 'hammerSwing', 'jet', 'jetSweep', 'beltSplit'] as const)
      for (let seed = 1; seed <= 8; seed++) {
        const sim = await facing([kind], { seed, clock: seed * 0.9, difficulty: 'hard', bots: seed % 2 ? 1 : 3 });
        quiet(sim);
        const z = sim.machines.zones[0]!;
        moveTeam(sim, kind === 'beltSplit' ? 0 : z.x, sim.machines.hammers[0]?.z ?? sim.machines.cannons[0]?.z ?? (z.z0 + z.z1) / 2);
        let warned = false;
        sim.events.on('emergency', () => ((warned = true), edge++));
        sim.events.on('fall', () => expect(warned, `${kind} ${seed}`).toBe(true));
        for (let i = 0; i < 60 * 8 && sim.phase === 'playing'; i++) sim.step([emptyInput()]);
      }
    expect(edge).toBeGreaterThan(10);
  }, 60_000);

  it('after a hard hit or a save, and while she slips, machines push less for a moment', async () => {
    const sim = await facing(['hammer'], {});
    const power = () => (sim.machineForces as unknown as { power: number }).power;
    const full = power();
    sim.events.emit('caught', { timeLeft: 1, lastSecond: false });
    expect(power()).toBeCloseTo(full * T.impact.mercy.share);
    run(sim, T.impact.mercy.seconds + 0.1);
    expect(power()).toBe(full);
    sim.grandma.emergency = true;
    expect(power()).toBeCloseTo(full * T.impact.mercy.share);
  });

  it('near a machine the only bot changes corners when both of you hold the same side; elsewhere it stays as it was', async () => {
    const at = async (kinds: MachineKind[]) => {
      const sim = await facing(kinds, { bots: 1 });
      quiet(sim);
      const z = sim.machines.zones[0];
      if (z) moveTeam(sim, z.x, z.z0 + 2);
      sim.players[0]!.handle = 'FL';
      sim.players[1]!.handle = 'FR';
      sim.players.forEach((p) => p.body.setTranslation(sim.standSpot(p.handle!), true));
      run(sim, 6, () => ({ stabilise: true }));
      return [sim.players[0]!.handle, sim.players[1]!.handle];
    };
    expect(await at(['beltForward'])).toEqual(['FL', 'RR']);
    expect((await at([]))[1]).not.toBe('RR');
  }, 30_000);
});

describe('three kinds of hit', () => {
  /** One carrier, one hammer, and how squarely it comes: what happens to their feet, their grip and the chair. */
  const hit = async (tier: 'light' | 'medium' | 'direct') => {
    const sim = await facing(['hammer'], { bots: 1 });
    quiet(sim);
    moveTeam(sim, 0, sim.machines.zones[0]!.z0 + 6);
    const p = sim.human;
    const d = sim.machines.hammers[0]!;
    const said: string[] = [];
    for (const e of ['knockback', 'bonk'] as const) sim.events.on(e, (x) => said.push(e + ('hard' in x && x.hard ? '!' : '')));
    const square = { light: 0.1, medium: 0.45, direct: 1 }[tier];
    const across = Math.sqrt(1 - square * square);
    const at = p.body.translation();
    const grip = p.grip;
    (sim.machineForces as unknown as { hitCarrier(...a: unknown[]): void }).hitCarrier(d, p, { n: { x: 1, z: 0 }, at, gap: -0.01, head: true, v: { x: 3 * square, y: 0, z: 3 * across } });
    const lost = grip - p.grip;
    let off = 0, tilt = 0, tripped = p.stumble > 0;
    for (let i = 0; i < 60; i++) {
      sim.step([emptyInput()]);
      const spot = p.body.translation();
      off = Math.max(off, Math.hypot(spot.x - at.x, spot.z - at.z));
      tilt = Math.max(tilt, sim.tiltDeg);
      tripped ||= p.stumble > 0;
    }
    return { off, tilt, lost, tripped, said, phase: sim.phase };
  };

  it('a brush wobbles, a shove makes you stumble, a square hit takes you off your feet; none of them drops her by itself', async () => {
    const [light, medium, direct] = [await hit('light'), await hit('medium'), await hit('direct')];
    expect(light.said).toEqual(['bonk']);
    expect(medium.said).toEqual(['bonk!']);
    expect(direct.said).toEqual(['knockback']);
    expect([light.tripped, medium.tripped, direct.tripped]).toEqual([false, true, true]);
    expect(light.tilt).toBeGreaterThan(1.5); // you do feel it
    expect(medium.tilt).toBeGreaterThan(light.tilt + 2);
    expect(medium.off).toBeGreaterThan(light.off);
    expect(direct.off).toBeGreaterThan(medium.off * 1.3);
    expect(light.lost).toBeLessThan(medium.lost);
    expect(medium.lost).toBeLessThan(direct.lost);
    for (const h of [light, medium, direct]) expect(h.phase).toBe('playing');
  });

  it('stumbling slows you for a moment and is over by itself', async () => {
    const far = async (stumble: number) => {
      const sim = await facing([], { bots: 0 });
      quiet(sim);
      sim.human.handle = null;
      sim.human.stumble = stumble;
      const z = sim.human.body.translation().z;
      run(sim, 0.8, () => ({ moveZ: -1 }));
      expect(sim.human.stumble).toBeLessThanOrEqual(0);
      return z - sim.human.body.translation().z;
    };
    expect(await far(0.6)).toBeLessThan((await far(0)) * 0.75);
  });
});

describe('water and belts', () => {
  it('tells everybody who gets wet, once per soaking; steadying keeps you on your feet', async () => {
    const soak = async (stabilise: boolean) => {
      const sim = await facing(['jet'], {});
      quiet(sim);
      const c = sim.machines.cannons[0]!;
      moveTeam(sim, 0, c.z - 1.57);
      const wet: number[] = [];
      sim.events.on('soaked', ({ playerId }) => wet.push(playerId));
      let tripped = false;
      for (let i = 0; i < 60 * 4; i++) {
        sim.step([{ ...emptyInput(), stabilise }]);
        tripped ||= sim.human.stumble > 0;
      }
      return { wet: wet.filter((id) => id === 0).length, tripped };
    };
    expect(await soak(false)).toEqual({ wet: 1, tripped: true });
    expect(await soak(true)).toEqual({ wet: 1, tripped: false });
  }, 30_000);

  it('pulling in two directions brings her to the edge, and the team can still save her; one side is calm', async () => {
    const cross = async (x: number) => {
      const sim = await facing(['beltSplit'], { bots: 3 });
      quiet(sim);
      const z = sim.machines.zones[0]!;
      moveTeam(sim, x === 0 ? 0 : z.x, z.z0 - 1.6);
      const seen = { emergency: 0, caught: 0, fall: 0 };
      for (const e of ['emergency', 'caught', 'fall'] as const) sim.events.on(e, () => seen[e]++);
      let slid = 0;
      for (let i = 0; i < 60 * 7 && sim.phase === 'playing'; i++) {
        slid = sim.grandma.emergency ? slid + 1 / 60 : 0;
        sim.step([{ ...emptyInput(), moveZ: slid > 0.4 ? 0 : -1, stabilise: slid > 0.4 }]);
      }
      return seen;
    };
    const middle = await cross(0);
    expect(middle.emergency).toBeGreaterThan(0);
    expect(middle.caught).toBeGreaterThan(0);
    expect(middle.fall).toBe(0);
    expect((await cross(1)).emergency).toBe(0);
  }, 30_000);
});

describe('three difficulties', () => {
  it('are clearly apart: near-drops and drops go up from Easy to Hard (simulated players)', async () => {
    const kinds = ['hammer2', 'hammerPair', 'hammerSwing', 'beltSide', 'beltSplit', 'jetSweep'] as const;
    const s = await Promise.all(LEVELS.map(async (d) => summarise(await walks('enhanced', { kinds, profiles: ['clumsy', 'careless'], levels: [d], bots: [1, 3], seeds: 6 }))));
    const [easy, normal, hard] = s;
    expect(normal!.emergency).toBeGreaterThan(easy!.emergency);
    expect(hard!.emergency).toBeGreaterThan(normal!.emergency);
    expect(hard!.drop).toBeGreaterThan(easy!.drop);
    expect(easy!.drop).toBeLessThan(0.05);
    expect(hard!.drop).toBeLessThan(0.15);
    expect(hard!.caught).toBeGreaterThan(0.4);
  }, 240_000);
});
