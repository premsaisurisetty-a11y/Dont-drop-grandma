import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Effects, WATER_CAP } from '../../src/rendering/Effects';
import { GrandmaAnimator, type GrandmaVisualState } from '../../src/rendering/GrandmaAnimator';
import type { AssetInstance } from '../../src/rendering/AssetManager';
import { beltTurnsIn, type BeltDef } from '../../src/maps/Machines';
import { TUNING as T } from '../../src/config/tuning';
import { PRESETS } from '../../src/dev/ImpactPresets';
import { Cheers, QUIET } from '../../src/ui/Cheers';
import { currentHint } from '../../src/ui/Hints';
import type { TemplateKind } from '../../src/maps/Endless';
import { facing, moveTeam } from '../support/machines';
import { guided } from '../support/walkers';
import { run } from '../support/sim';

async function stage(kinds: TemplateKind[] = [], bots = 1) {
  const sim = await facing(kinds, { bots });
  (sim.surprises as unknown as { cooldown: number }).cooldown = 1e9;
  const said: string[] = [];
  const cheers = new Cheers(sim, (t) => said.push(t));
  const wait = (s: number) => { for (let i = 0; i < s * 30; i++) cheers.update(1 / 30); };
  wait(QUIET + 0.2);
  return { sim, said, cheers, wait };
}

describe('big words', () => {
  it('come one at a time: something as important may replace one, something less important may not', async () => {
    const { said, cheers, wait } = await stage();
    expect(cheers.say('THAT WAS CLOSE!', 'moment')).toBe(true);
    expect(cheers.say('CHECKPOINT', 'place')).toBe(false);
    expect(cheers.say('GRANDMA SAVED!', 'news')).toBe(true);
    wait(2);
    expect(cheers.say('CHECKPOINT', 'place')).toBe(true);
    expect(said).toEqual(['THAT WAS CLOSE!', 'GRANDMA SAVED!', 'CHECKPOINT']);
  });

  it('praise only fills silence, and not over and over', async () => {
    const { cheers, wait } = await stage();
    expect(cheers.say('PERFECT TIMING!', 'praise')).toBe(true);
    wait(1.7);
    expect(cheers.say('WHAT A TEAM!', 'praise')).toBe(false); // too soon after the last word
    wait(QUIET);
    expect(cheers.say('PERFECT TIMING!', 'praise')).toBe(false); // heard that one a moment ago
    expect(cheers.say('WHAT A TEAM!', 'praise')).toBe(true);
  });

  it('nothing talks over the emergency, except that it is over', async () => {
    const { sim, cheers } = await stage();
    sim.grandma.emergency = true;
    for (const rank of ['praise', 'place', 'moment', 'trouble'] as const) expect(cheers.say(rank, rank)).toBe(false);
    expect(cheers.say('GRANDMA SAVED!', 'news')).toBe(true);
  });

  it('the second knock in a row says what you were thinking', async () => {
    const { said, cheers, wait } = await stage();
    cheers.bonk();
    wait(5);
    cheers.bonk();
    wait(30);
    cheers.bonk();
    expect(said).toEqual(['BONK!', 'NOT AGAIN!', 'BONK!']);
  });

  it.each([['hammer', 'PERFECT TIMING!'], ['jet', 'PERFECT TIMING!'], ['beltSplit', 'WHAT A TEAM!']] as const)('through a %s without a scratch: %s', async (kind, word) => {
    const { sim, said, cheers } = await stage([kind]);
    const walk = guided(sim);
    for (let i = 0; i < 60 * 25 && !said.includes(word); i++) {
      sim.step([walk(sim)]);
      if (i % 2) cheers.update(1 / 30);
    }
    expect(said).toContain(word);
    expect(said).not.toContain('WHO’S DRIVING?');
  }, 30_000);

  it('two belts pulling the team apart: who is driving? Not when you simply step on a belt', async () => {
    const cross = async (kind: 'beltSplit' | 'beltBack') => {
      const { sim, said, cheers } = await stage([kind], 3);
      const z = sim.machines.zones[0]!;
      moveTeam(sim, kind === 'beltSplit' ? 0 : z.x, z.z0 - 1.6);
      run(sim, 0.1);
      for (let i = 0; i < 60 * 3; i++) {
        run(sim, 1 / 60, () => ({ moveZ: -1, stabilise: true }));
        cheers.update(1 / 60);
      }
      return said;
    };
    expect(await cross('beltSplit')).toContain('WHO’S DRIVING?');
    expect(await cross('beltBack')).not.toContain('WHO’S DRIVING?');
  }, 30_000);

  it('with the old tuning nothing new is said', async () => {
    const { sim, said, cheers } = await stage(['hammer']);
    sim.impact = PRESETS.current;
    const walk = guided(sim);
    for (let i = 0; i < 60 * 20; i++) {
      sim.step([walk(sim)]);
      cheers.update(1 / 60);
    }
    expect(said).toEqual([]);
  }, 30_000);
});

describe('the countdown on a belt that turns round', () => {
  const b: BeltDef = { name: 'x', x0: -3, x1: 3, z0: 0, z1: -8, vx: 0, vz: 1.9, reverse: { period: T.machines.belt.reversePeriod, phase: 0 } };
  it.each([0.75, 1, 1.2])('counts 3, 2, 1 before every turn at %s× speed', (scale) => {
    const seen: number[] = [];
    for (let t = 0; t < (T.machines.belt.reversePeriod / scale) * 2; t += 1 / 60) {
      const n = Math.ceil(beltTurnsIn(b, t, scale));
      expect(n).toBeLessThanOrEqual(3);
      if (n !== seen[seen.length - 1]) seen.push(n);
    }
    expect(seen.join('').replace(/^0?/, '')).toMatch(/^(3210){3,4}/);
  });

  it('is there every time, not only while you are learning', async () => {
    const { sim } = await stage(['beltReverse']);
    const z = sim.machines.zones[0]!;
    moveTeam(sim, z.x, z.z0 - 2);
    const tips = new Set<string>();
    run(sim, 6, () => (tips.add(currentHint(sim, false, () => false)?.html ?? ''), { stabilise: true }));
    for (const n of [3, 2, 1]) expect([...tips]).toContain(`It turns round in <b>${n}</b>`);
  });
});

describe('reactions on the screen', () => {
  const calm: GrandmaVisualState = { mood: 'CALM', tantrum: false, surprise: null, emergency: false, fallen: false, slip: 0 };
  const grandma = () => {
    const object = new THREE.Group();
    let at: THREE.Object3D = object;
    for (const n of ['spine', 'neck', 'head']) {
      const b = new THREE.Bone();
      b.name = n;
      b.position.y = 0.3;
      at.add(b);
      at = b;
    }
    return { object, a: new GrandmaAnimator({ object, clips: [], mixer: null } as unknown as AssetInstance) };
  };
  const tip = (o: THREE.Object3D) => (o.updateMatrixWorld(true), o.getObjectByName('head')!.localToWorld(new THREE.Vector3(0, 0.3, 0)));
  const rest = (o: THREE.Object3D) => o.traverse((b) => b.quaternion.identity()); // what the clips do every picture

  it('Grandma is thrown the way the blow pushed, gasps, and settles again', () => {
    const { object, a } = grandma();
    a.jolt(1, 0, 1);
    let most = 0;
    for (let i = 0; i < 20; i++) { rest(object); a.update(1 / 60, calm); most = Math.max(most, tip(object).x); }
    expect(most).toBeGreaterThan(0.1);
    expect(a.weight('Surprised')).toBeGreaterThan(0.8);
    for (let i = 0; i < 180; i++) { rest(object); a.update(1 / 60, calm); }
    expect(a.thrown).toBeLessThan(0.02);
    expect(a.weight('Surprised')).toBeLessThan(0.05);
  });

  it('holds together at three pictures a second, and keeps still with reduced motion', () => {
    const slow = grandma();
    slow.a.jolt(0, 1, 1.6);
    for (let i = 0; i < 12; i++) { rest(slow.object); slow.a.update(0.33, calm); expect(Number.isFinite(slow.a.thrown)).toBe(true); expect(slow.a.thrown).toBeLessThan(1.1); }
    expect(slow.a.thrown).toBeLessThan(0.1);
    const still = grandma();
    still.a.still = true;
    still.a.soak(1, 0, 1);
    for (let i = 0; i < 10; i++) { rest(still.object); still.a.update(1 / 60, calm); }
    expect(Math.abs(tip(still.object).x)).toBeLessThan(1e-6);
    expect(still.a.weight('Surprised')).toBeGreaterThan(0.5); // her face still tells you
  });

  it('cold water: she shivers, then she is cross', () => {
    const { object, a } = grandma();
    a.soak(1, 0, 1);
    expect(a.shivering).toBe(true);
    let cross = 0;
    for (let i = 0; i < 60 * 4; i++) { rest(object); a.update(1 / 60, calm); cross = Math.max(cross, a.weight('Angry')); }
    expect(cross).toBeGreaterThan(0.8);
    expect(a.shivering).toBe(false);
  });

  it('water never grows past its pool, stars come and go, and reduced motion only shows the star', () => {
    const fx = new Effects();
    for (let i = 0; i < 60; i++) { fx.soak(0, 1, 0, 1, 0, 1.6); fx.spray(0, 1, 0, 1, 0, 6); fx.drip(0, 1, 0); fx.update(1 / 60); expect(fx.water.count).toBeLessThanOrEqual(WATER_CAP.full); }
    fx.pow(0, 1, 0, 1);
    fx.update(1 / 60);
    expect(fx.pows.filter((p) => p.mesh.visible)).toHaveLength(1);
    fx.setDizzy([{ x: 0, y: 1, z: 0 }], 1 / 60);
    expect(fx.dizzy.visible).toBe(true);
    fx.setDizzy([], 1 / 60);
    for (let i = 0; i < 120; i++) fx.update(1 / 30);
    expect([fx.active, fx.pows.some((p) => p.mesh.visible), fx.dizzy.visible]).toEqual([0, false, false]);
    fx.still = true;
    fx.soak(0, 1, 0, 1, 0, 1);
    fx.pow(0, 1, 0, 1);
    fx.update(1 / 60);
    expect(fx.active).toBe(0);
    expect(fx.pows.some((p) => p.mesh.visible)).toBe(true);
  });
});
