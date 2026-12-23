import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { parseAsset } from '../support/glb';
import { TUNING as T } from '../../src/config/tuning';
import { gripLook, mixColor } from '../../src/rendering/ChairFeedback';

/** Chair colliders from Simulation.buildChair: [hx, hy, hz, x, y, z] */
const COLLIDERS = {
  poleL: [0.04, 0.04, 1.25, -0.55, 0, 0],
  poleR: [0.04, 0.04, 1.25, 0.55, 0, 0],
  seat: [0.42, 0.06, 0.42, 0, 0.04, 0.1],
  backrest: [0.42, 0.4, 0.05, 0, 0.5, 0.5],
} as const;
const MESHES = ['chair_frame', 'seat_cushion', 'backrest', 'armrest_L', 'armrest_R', 'pole_L', 'pole_R', 'grip_FL', 'grip_FR', 'grip_RL', 'grip_RR'];
const SEAT_POINT = new THREE.Vector3(0, 0.1, 0.12); // Simulation.grandmaSeatPose with no slide

async function chair() {
  const gltf = await parseAsset('chair');
  const root = gltf.scene.getObjectByName('chair')!;
  root.updateMatrixWorld(true);
  return root;
}
const box = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);

describe('chair GLB matches the physics chair', () => {
  it('has every named part, each grip its own mesh', async () => {
    const root = await chair();
    for (const n of MESHES) {
      // multi-material parts (wood + brass) load as a group of meshes; grips must be single meshes
      const o = root.getObjectByName(n)!;
      expect(o, n).toBeTruthy();
      if (n.startsWith('grip_')) expect((o as THREE.Mesh).isMesh, n).toBe(true);
      else expect((o as THREE.Mesh).isMesh || o.children.some((c) => (c as THREE.Mesh).isMesh), n).toBe(true);
    }
    expect(new Set(T.chair.handles.map((h) => `grip_${h.id}`))).toEqual(new Set(MESHES.filter((m) => m.startsWith('grip_'))));
  });

  it('grips sit exactly on the simulation handle points', async () => {
    const root = await chair();
    for (const h of T.chair.handles) {
      const c = box(root.getObjectByName(`grip_${h.id}`)!).getCenter(new THREE.Vector3());
      expect(Math.abs(c.x - h.x), `${h.id} x`).toBeLessThan(0.01);
      expect(Math.abs(c.y), `${h.id} y`).toBeLessThan(0.01);
      expect(Math.abs(c.z - h.z), `${h.id} z`).toBeLessThan(0.015);
    }
  });

  it('poles match the pole colliders (position, length, thickness)', async () => {
    const root = await chair();
    for (const [name, c] of [['pole_L', COLLIDERS.poleL], ['pole_R', COLLIDERS.poleR]] as const) {
      const b = box(root.getObjectByName(name)!);
      const ctr = b.getCenter(new THREE.Vector3());
      expect(Math.abs(ctr.x - c[3])).toBeLessThan(0.005);
      expect(Math.abs(ctr.y)).toBeLessThan(0.005);
      expect(b.max.z).toBeGreaterThan(c[2] - 0.01);
      expect(b.min.z).toBeLessThan(-c[2] + 0.01);
      expect(b.max.y - b.min.y).toBeLessThan(0.1); // ≈ the 0.08 m collider (+ brass bands)
    }
  });

  it('stays inside the collision envelope (no big visual overhangs) and rests on the floor', async () => {
    const root = await chair();
    const b = box(root);
    // collider AABB: x ±0.59, y -0.39 … 0.90, z ±1.25 (grip wraps/caps may poke out ≤ 2 cm)
    expect(b.max.x).toBeLessThanOrEqual(0.61);
    expect(b.min.x).toBeGreaterThanOrEqual(-0.61);
    expect(b.max.y).toBeLessThanOrEqual(0.9);
    expect(b.max.z).toBeLessThanOrEqual(1.27);
    expect(b.min.z).toBeGreaterThanOrEqual(-1.27);
    expect(b.min.y).toBeCloseTo(-T.chair.restHeight, 2); // legs touch the floor exactly like the colliders
    // the backrest fills its collider's outline
    const back = box(root.getObjectByName('backrest')!);
    const [hx, hy, hz, , y, z] = COLLIDERS.backrest;
    expect(back.min.z).toBeGreaterThanOrEqual(z - hz - 0.01);
    expect(back.max.z).toBeLessThanOrEqual(z + hz + 0.01);
    expect(back.max.y).toBeLessThanOrEqual(y + hy + 0.005);
    expect(back.max.y).toBeGreaterThan(y + hy - 0.03);
    expect(back.max.x - back.min.x).toBeGreaterThan(2 * hx - 0.05);
  });

  it('the cushion is where Grandma sits', async () => {
    const root = await chair();
    const c = box(root.getObjectByName('seat_cushion')!);
    expect(c.max.y).toBeGreaterThan(SEAT_POINT.y - 0.005);
    expect(c.max.y).toBeLessThan(SEAT_POINT.y + 0.015);
    expect(c.containsPoint(new THREE.Vector3(0, c.max.y - 0.001, SEAT_POINT.z))).toBe(true);
    const [hx, , hz, , , z] = COLLIDERS.seat;
    expect(c.max.x).toBeLessThanOrEqual(hx);
    expect(c.max.z).toBeLessThanOrEqual(z + hz);
  });

  it('uses a few shared DDG_ materials', async () => {
    const root = await chair();
    const mats = new Set<string>();
    root.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (m) for (const x of Array.isArray(m) ? m : [m]) mats.add(x.name);
    });
    expect([...mats].every((n) => n.startsWith('DDG_'))).toBe(true);
    expect(mats.size).toBeLessThanOrEqual(4);
  });
});

describe('chair + Grandma fit together', () => {
  it('seated Grandma clears the backrest, armrests and poles', async () => {
    const root = await chair();
    const gm = (await parseAsset('grandma')).scene.getObjectByName('grandma')!;
    gm.position.copy(SEAT_POINT);
    gm.updateMatrixWorld(true);
    const g = box(gm);
    const back = box(root.getObjectByName('backrest')!);
    expect(g.max.z).toBeLessThan(back.min.z); // her back, wig and bun are in front of the backrest
    for (const side of ['armrest_L', 'armrest_R']) {
      const arm = box(root.getObjectByName(side)!);
      for (const part of ['arms', 'body_upper', 'handbag']) expect(arm.intersectsBox(box(gm.getObjectByName(part)!)), `${side} vs ${part}`).toBe(false);
    }
    expect(g.max.x).toBeLessThan(0.55 - 0.04); // inside the poles
    // only her lap meets the cushion (she sinks into it); nothing reaches below the wooden seat
    expect(g.min.y).toBeGreaterThan(-T.chair.restHeight);
  });
});

describe('grip feedback', () => {
  const base = { holderColor: null, grip: 1, grabbable: false, emergency: false, t: 0, lowGrip: T.feedback.lowGrip };
  it('free, grabbable, held, low grip and emergency each look different', () => {
    expect(gripLook(base).state).toBe('free');
    expect(gripLook(base).color).toBe(0xffffff);
    expect(gripLook({ ...base, grabbable: true }).state).toBe('grabbable');
    const held = gripLook({ ...base, holderColor: 0x3c7ee6 });
    expect(held.state).toBe('held');
    expect(held.color).toBe(mixColor(0xffffff, 0x3c7ee6, 0.7));
    expect(gripLook({ ...base, holderColor: 0x3c7ee6, grip: 0.1 }).state).toBe('lowGrip');
    expect(gripLook({ ...base, holderColor: 0x3c7ee6, emergency: true }).state).toBe('emergency');
    // low grip is the most urgent signal for that player
    expect(gripLook({ ...base, holderColor: 0x3c7ee6, grip: 0.1, emergency: true }).state).toBe('lowGrip');
    // an empty grip never shows a player colour, even in an emergency
    expect(gripLook({ ...base, emergency: true }).color).toBe(0xffffff);
  });
});
