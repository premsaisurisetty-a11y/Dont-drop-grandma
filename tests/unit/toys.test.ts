import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { TUNING as T } from '../../src/config/tuning';
import { SHIPPED_TOYS } from '../../src/config/toys';
import { DIFFICULTIES, type Difficulty } from '../../src/config/difficulty';
import { ENDLESS_HALF, TEMPLATE_LEN, chunkStart, generateChunk, tutorialChunk } from '../../src/maps/Endless';
import { GRANDMA_HOUSE } from '../../src/maps/GrandmaHouse';
import { moverPose } from '../../src/maps/Movers';
import { HALF_LENGTH, isToy, toyArrives, toyHalf, toyPass, toysClear, toyZone } from '../../src/maps/Toys';
import { ToyVisuals } from '../../src/rendering/ToyVisuals';
import type { Simulation } from '../../src/sim/Simulation';
import { TEAM } from '../support/route';

const levels = Object.keys(DIFFICULTIES) as Difficulty[];
const chunks = Array.from({ length: 40 }, (_, s) => Array.from({ length: 60 }, (_, i) => generateChunk((s + 1) * 7919, i + 1))).flat();
const withToys = chunks.filter((c) => c.toys.length);

describe('toy truck and beach balls: Endless only', () => {
  it('Story keeps its own truck and balls, at their own speed, whatever the pace of the toys', () => {
    const story = GRANDMA_HOUSE.movers.filter((m) => m.model === 'truck' || m.model === 'ball');
    expect(story.map((m) => m.name)).toEqual(['truck', 'ballA', 'ballB']);
    for (const m of story) {
      expect(isToy(m)).toBe(false);
      for (const t of [0.3, 4, 17.7]) expect(moverPose(m, t, 0.5)).toEqual(moverPose(m, t, 1));
    }
  });

  it('every truck and ball the generator makes is one, and nothing else is', () => {
    expect(withToys.length).toBeGreaterThan(200);
    for (const c of chunks) {
      for (const m of c.movers) expect(isToy(m)).toBe(m.model === 'truck' || m.model === 'ball');
      expect(c.toys.length).toBe(c.templates.filter((k) => k === 'truck' || k === 'balls').length);
    }
    expect(tutorialChunk(5, 1).toys).toHaveLength(1);
  });

  it('nothing moved: the same seed still gives the same truck and balls in the same places', () => {
    const c = generateChunk(1, 30, ['truck'], 1);
    const m = c.movers[0]!.motion as { omega: number; amp: number; z: number };
    expect(m).toMatchObject({ amp: 7.2 });
    expect(m.omega).toBeCloseTo(1.17, 5);
    expect(TEMPLATE_LEN.truck).toBe(9);
    expect(chunkStart(30) - m.z).toBeGreaterThan(5);
  });
});

describe('warnings', () => {
  it('the line to wait at is out of reach of the toys, and inside the section', () => {
    expect(HALF_LENGTH).toBeCloseTo(TEAM.halfLength, 6);
    for (const c of withToys)
      for (const z of c.toys) {
        const lane = Math.max(...z.lanes);
        expect(z.wait - HALF_LENGTH - (lane + z.half)).toBeGreaterThan(0.4); // toes to the line, elbows clear
        expect(z.line).toBeLessThan(c.z0);
        expect(z.clear).toBeLessThan(Math.min(...z.lanes) - z.half - TEAM.halfLength);
        expect(z.amp).toBeLessThan(ENDLESS_HALF);
      }
  });

  it('always leaves an opening from the line, soon enough: at a walk on Easy and Normal, at least at a run on Hard', () => {
    const slow: string[] = [];
    for (const c of withToys)
      for (const z of c.toys)
        for (const d of levels) {
          const speed = d === 'hard' ? T.player.sprintSpeed * 0.9 : undefined;
          let wait = 0, longest = 0, openings = 0;
          for (let t = 0; t < 16; t += 0.1) {
            if (toysClear(c.movers.filter((m) => m.name.startsWith(`${z.name} `)), t, SHIPPED_TOYS.pace[z.what][d], 0, z.wait, z.clear, speed)) (openings++, (wait = 0));
            else longest = Math.max(longest, (wait += 0.1));
          }
          if (!openings || longest > T.machines.crossing.maxWait) slow.push(`chunk ${c.index} ${z.what} ${d}: ${openings} openings, wait ${longest.toFixed(1)} s`);
        }
    expect(slow.slice(0, 5)).toEqual([]);
  }, 120_000);

  it('knows when a toy arrives, and that one on its way out has to turn round first', () => {
    const [d] = generateChunk(1, 30, ['truck'], 0).movers;
    for (let t = 0; t < 14; t += 0.13) {
      const { p, v } = moverPose(d!, t, 1);
      const eta = toyArrives(d!, t, 1, 0);
      const there = Math.abs(p.x) <= toyHalf(d!)[0] + TEAM.halfWidth;
      if (there) expect(eta).toBe(0);
      else if (Math.sign(p.x) === Math.sign(v.x)) expect(eta).toBeNull();
      else {
        expect(eta).toBeGreaterThan(0);
        expect(Math.abs(moverPose(d!, t + eta!, 1).p.x)).toBeLessThanOrEqual(toyHalf(d!)[0] + TEAM.halfWidth);
      }
    }
  });

  it('counts one run from turning point to turning point, at every pace', () => {
    const [d] = generateChunk(3, 30, ['balls'], 0.5).movers;
    for (const pace of [0.72, 1]) {
      let pass = toyPass(d!, 0, pace);
      let dir = Math.sign(moverPose(d!, 0, pace).v.x);
      for (let t = 0; t < 20; t += 0.02) {
        const n = toyPass(d!, t, pace);
        const now = Math.sign(moverPose(d!, t, pace).v.x);
        if (n !== pass) expect(now).toBe(-dir);
        else expect(now).toBe(dir);
        [pass, dir] = [n, now];
      }
    }
  });
});

const fake = (c: ReturnType<typeof generateChunk>, x = 0) => ({ toyPace: { truck: 1, ball: 1 }, toys: SHIPPED_TOYS, chairTrack: { p: { x, y: 1, z: c.toys[0]!.wait } } }) as unknown as Simulation;

describe('what you see', () => {
  const c = generateChunk(1, 30, ['truck'], 0);
  const arrowsAt = (v: ToyVisuals) => {
    const { arrows } = v.live[0]!;
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    return Array.from({ length: arrows.count }, (_, i) => {
      arrows.getMatrixAt(i, m);
      arrows.getColorAt(i, col);
      return { x: m.elements[12]!, size: new THREE.Vector3().setFromMatrixScale(m).x, red: col.r > 0.8 && col.g < 0.3 };
    }).filter((a) => a.size > 0);
  };

  it('three big red arrows run ahead of a toy that is coming, one small one ahead of a toy that leaves', () => {
    const v = new ToyVisuals();
    expect(v.build(c)).not.toBeNull();
    let coming = 0, going = 0;
    for (let t = 0; t < 8; t += 0.1) {
      v.update(t, fake(c));
      const eta = toyArrives(c.movers[0]!, t, 1, 0);
      const pose = moverPose(c.movers[0]!, t, 1);
      const a = arrowsAt(v);
      for (const { x } of a) expect(Math.sign(x - pose.p.x)).toBe(Math.sign(pose.v.x)); // always ahead of it
      if (eta !== null && eta > 0.2 && eta < 1) {
        coming++;
        expect(a.length).toBe(3);
        expect(a.every((q) => q.red)).toBe(true);
      } else if (eta === null) {
        going += a.length;
        expect(a.length).toBeLessThanOrEqual(1);
        expect(a.some((q) => q.red)).toBe(false);
      }
    }
    expect(coming).toBeGreaterThan(5);
    expect(going).toBeGreaterThan(5);
    v.dispose();
  });

  it('costs two draw calls a lane, and nothing is left behind', () => {
    const v = new ToyVisuals();
    let meshes = 0;
    v.build(c)!.traverse((o) => (o as THREE.Mesh).isMesh && meshes++);
    expect(meshes).toBe(2);
    let freed = 0;
    (v.live[0]!.group.children[0] as THREE.Mesh).geometry.addEventListener('dispose', () => freed++);
    v.release(c.index);
    expect(v.live).toHaveLength(0);
    expect(freed).toBe(1);
    expect(v.build(generateChunk(1, 30, ['hurdle']))).toBeNull();
    v.dispose();
  });

  it('a toy that hit somebody goes up and over, and comes down exactly where it really is', () => {
    for (const still of [false, true]) {
      const v = new ToyVisuals();
      const o = new THREE.Object3D();
      const d = c.movers[0]!;
      const real = (t: number) => moverPose(d, t, 1).p;
      v.place(o, d, real(0), 5, 1 / 60, still);
      v.leap(d.name, 1, still);
      let top = 0, turned = 0;
      for (let i = 1; i < 90; i++) {
        v.place(o, d, real(i / 60), moverPose(d, i / 60, 1).v.x, 1 / 60, still);
        top = Math.max(top, o.position.y);
        turned = Math.max(turned, Math.abs(o.rotation.z));
      }
      expect(top).toBeGreaterThan(1.9); // over Grandma's head
      expect(turned > 1).toBe(!still); // the somersault is for those who like things moving
      expect(o.position.x).toBeCloseTo(real(89 / 60).x, 6);
      expect(o.position.y).toBeCloseTo(0.45, 6);
      expect(o.scale.toArray()).toEqual([1, 1, 1]);
      v.dispose();
    }
  });

  it('without the marks nothing is painted (development builds only)', () => {
    const v = new ToyVisuals();
    v.build(c);
    v.update(1, { ...fake(c), toys: { ...SHIPPED_TOYS, cues: false } } as unknown as Simulation);
    expect(v.live[0]!.group.visible).toBe(false);
    v.dispose();
  });
});

it('a section without toys has no lane', () => expect(toyZone('x', [])).toBeNull());
