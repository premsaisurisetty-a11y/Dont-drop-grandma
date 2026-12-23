import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { kbOf, parseAsset } from '../support/glb';
import { AssetManager } from '../../src/rendering/AssetManager';
import { ASSET_SPECS } from '../../src/rendering/assets';
import {
  PaintCache,
  VEHICLE_BOX,
  VEHICLE_MODELS,
  VEHICLE_PALETTE,
  VehicleAnimator,
  WHEEL_RADIUS,
  laneYaw,
  makeContactShadow,
  vehiclePaint,
  type VehicleModel,
} from '../../src/rendering/VehicleVisuals';
import { generateChunk } from '../../src/maps/Endless';
import { NEIGHBORHOOD_ROADS } from '../../src/maps/Neighborhood';
import { moverPose } from '../../src/maps/Movers';
import type { MoverDef } from '../../src/maps/GrandmaHouse';

/** Every traffic definition the game can produce: story roads + a long stretch of endless chunks. */
function allTraffic(): MoverDef[] {
  const out: MoverDef[] = NEIGHBORHOOD_ROADS.flatMap((r) => r.cars);
  for (const seed of [1, 42, 9001])
    for (let i = 0; i < 160; i++) out.push(...generateChunk(seed, i).movers.filter((m) => (VEHICLE_MODELS as readonly string[]).includes(m.model)));
  return out;
}

function manager(fail: string[] = []): { am: AssetManager; loads: Map<string, number> } {
  const loads = new Map<string, number>();
  const am = new AssetManager(ASSET_SPECS, async (url) => {
    const id = ASSET_SPECS.find((s) => s.url === url)!.id;
    loads.set(id, (loads.get(id) ?? 0) + 1);
    if (fail.includes(id)) throw new Error(`blocked ${id}`);
    return parseAsset(id);
  });
  return { am, loads };
}

async function loaded(fail: string[] = []) {
  const m = manager(fail);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await m.am.preload([...VEHICLE_MODELS]);
  warn.mockRestore();
  return m;
}

function materialsOf(o: THREE.Object3D): THREE.Material[] {
  const out: THREE.Material[] = [];
  o.traverse((c) => {
    const m = (c as THREE.Mesh).material;
    if (m) out.push(...(Array.isArray(m) ? m : [m]));
  });
  return out;
}

describe('vehicle GLBs', () => {
  for (const id of VEHICLE_MODELS) {
    it(`${id}: matches its collision box, wheels on the ground, nose +X, within budget`, async () => {
      const gltf = await parseAsset(id);
      const root = gltf.scene.getObjectByName(id)!;
      expect(root, `root "${id}"`).toBeTruthy();
      root.updateMatrixWorld(true);
      const [hx, hy, hz] = VEHICLE_BOX[id];
      const box = new THREE.Box3().setFromObject(root);
      // length and width fill the collider (it reads as the thing that hits you)
      expect(box.max.x).toBeGreaterThan(hx - 0.08);
      expect(box.min.x).toBeLessThan(-hx + 0.08);
      expect(box.max.x).toBeLessThan(hx + 0.1);
      expect(box.min.x).toBeGreaterThan(-hx - 0.1);
      expect(Math.max(box.max.z, -box.min.z)).toBeLessThan(hz + 0.1);
      expect(Math.max(box.max.z, -box.min.z)).toBeGreaterThan(hz * 0.8);
      // wheels on the ground at y = -half-height
      expect(box.min.y).toBeGreaterThan(-hy - 0.015);
      expect(box.min.y).toBeLessThan(-hy + 0.015);
      // height: car and lorry up to the top of the box; the bike rider's helmet rises above it
      if (id === 'bike') expect(box.max.y).toBeLessThan(hy + 0.5);
      else expect(box.max.y).toBeLessThan(hy + 0.06);
      // nose +X: front wheels ahead of the centre, rear wheels behind
      const front = root.getObjectByName(`${id}_wheel_front`)!;
      const rear = root.getObjectByName(`${id}_wheel_rear`)!;
      expect(front.position.x).toBeGreaterThan(0.3);
      expect(rear.position.x).toBeLessThan(-0.3);
      // wheel nodes sit on their axle: geometry centred on the node, radius as the code expects
      for (const w of [front, rear]) {
        const wb = new THREE.Box3().setFromObject(w);
        const c = wb.getCenter(new THREE.Vector3());
        const wp = w.getWorldPosition(new THREE.Vector3());
        expect(Math.abs(c.x - wp.x)).toBeLessThan(0.01);
        expect(Math.abs(c.y - wp.y)).toBeLessThan(0.01);
        expect((wb.max.y - wb.min.y) / 2).toBeCloseTo(WHEEL_RADIUS[id], 1);
        expect(wb.min.y).toBeCloseTo(-hy, 1);
      }
      let tris = 0;
      let prims = 0;
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        prims++;
        tris += m.geometry.index!.count / 3;
      });
      const mats = new Set(materialsOf(root).map((m) => m.name));
      expect(tris).toBeLessThanOrEqual(3000);
      expect(mats.size).toBeLessThanOrEqual(6);
      expect([...mats]).toContain('DDG_VehiclePaint');
      expect([...mats]).toContain('DDG_VehicleLights');
      expect(prims, 'draw calls per vehicle').toBeLessThanOrEqual(12);
      expect(kbOf(id)).toBeLessThanOrEqual(100);
      if (id === 'bike') expect(root.getObjectByName('bike_rider')).toBeTruthy();
      if (id === 'lorry') expect([...mats]).toContain('DDG_LorryBrand');
    });
  }

  it('the paint material is white in the file (the game sets the colour)', async () => {
    for (const id of VEHICLE_MODELS) {
      const root = (await parseAsset(id)).scene;
      const paint = materialsOf(root).find((m) => m.name === 'DDG_VehiclePaint') as THREE.MeshStandardMaterial;
      expect(paint.color.getHex()).toBe(0xffffff);
    }
  });

  it('lights glow: head- and tail-lights use an emissive material', async () => {
    for (const id of VEHICLE_MODELS) {
      const lights = materialsOf((await parseAsset(id)).scene).find((m) => m.name === 'DDG_VehicleLights') as THREE.MeshStandardMaterial;
      expect(lights.emissiveMap ?? lights.emissive.getHex()).toBeTruthy();
    }
  });
});

describe('vehicle paint palette', () => {
  it('every traffic colour maps to a bright palette colour, the same everywhere', () => {
    const defs = allTraffic();
    expect(defs.length).toBeGreaterThan(100);
    const palette = new Set<number>(Object.values(VEHICLE_PALETTE));
    const luma = (h: number) => 0.299 * ((h >> 16) & 255) + 0.587 * ((h >> 8) & 255) + 0.114 * (h & 255);
    for (const d of defs) {
      const p = vehiclePaint(d.color);
      expect(palette.has(p)).toBe(true);
      expect(vehiclePaint(d.color)).toBe(p); // deterministic: same input, same colour (clients agree)
      // readable against the asphalt (0x484e5c / 0x3c4049): clearly lighter
      expect(luma(p) - luma(0x484e5c)).toBeGreaterThan(30);
    }
    // the near-black bike and grey/black inputs no longer vanish on the road
    expect(vehiclePaint(0x222222)).toBe(VEHICLE_PALETTE.sky);
    expect(vehiclePaint(0x808080)).toBe(VEHICLE_PALETTE.sky);
    // the existing map colours keep their character
    expect(vehiclePaint(0xb94c3e)).toBe(VEHICLE_PALETTE.tomato);
    expect(vehiclePaint(0x348b83)).toBe(VEHICLE_PALETTE.teal);
    expect(vehiclePaint(0xe3a33b)).toBe(VEHICLE_PALETTE.sunflower);
  });

  it('the endless generator is untouched: same seed, same traffic (colours, speeds, gaps)', () => {
    const a = JSON.stringify(generateChunk(7, 12).movers);
    const b = JSON.stringify(generateChunk(7, 12).movers);
    expect(a).toBe(b);
  });
});

describe('orientation (both directions, crossings and Main Road lanes)', () => {
  it('the model nose points along the travel direction', () => {
    const nose = new THREE.Vector3();
    for (const d of allTraffic()) {
      const pose = moverPose(d, 3.3);
      const q = new THREE.Quaternion(pose.q.x, pose.q.y, pose.q.z, pose.q.w);
      if (d.motion.type === 'lane') {
        if (pose.p.y < -1) continue; // parked out of sight
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), laneYaw(d.motion.zStart, d.motion.zEnd));
      }
      nose.set(1, 0, 0).applyQuaternion(q);
      const v = new THREE.Vector3(pose.v.x, pose.v.y, pose.v.z);
      expect(nose.dot(v.normalize()), d.name).toBeGreaterThan(0.99);
    }
  });
});

describe('VehicleAnimator (visual only)', () => {
  it('wheels roll with the real speed, the body bobs a little, the rider leans', async () => {
    const { am } = await loaded();
    const cache = new PaintCache();
    for (const id of VEHICLE_MODELS) {
      const inst = am.instance(id);
      const anim = new VehicleAnimator(inst.object, id, VEHICLE_PALETTE.teal, cache, 0.3);
      expect(anim.wheels.length).toBe(id === 'lorry' ? 3 : 2);
      const body = inst.object.getObjectByName(`${id}_body`)!;
      const rest = body.position.y;
      const speed = 6;
      let maxBob = 0;
      for (let i = 0; i < 120; i++) {
        anim.update(1 / 60, speed);
        maxBob = Math.max(maxBob, Math.abs(body.position.y - rest));
      }
      // 2 s at 6 m/s = 12 m; wheel angle = -12 / r
      expect(anim.distance).toBeCloseTo(12, 5);
      for (const w of anim.wheels) expect(w.rotation.z).toBeCloseTo(-12 / WHEEL_RADIUS[id], 5);
      expect(maxBob).toBeGreaterThan(0.001);
      expect(maxBob).toBeLessThan(0.03);
      if (id === 'bike') expect(anim.rider!.rotation.z).toBeLessThan(-0.05); // leaning forward into the bars
      // standing still: wheels stop
      const before = anim.wheels[0]!.rotation.z;
      anim.update(0.5, 0);
      expect(anim.wheels[0]!.rotation.z).toBe(before);
      am.release(inst);
    }
  });

  it('paint: one shared material per model + colour, isolated from the cached GLB', async () => {
    const { am } = await loaded();
    const cache = new PaintCache();
    const a = new VehicleAnimator(am.instance('car').object, 'car', VEHICLE_PALETTE.tomato, cache);
    const b = new VehicleAnimator(am.instance('car').object, 'car', VEHICLE_PALETTE.tomato, cache);
    const c = new VehicleAnimator(am.instance('car').object, 'car', VEHICLE_PALETTE.cobalt, cache);
    expect(a.paint).toBe(b.paint);
    expect(a.paint).not.toBe(c.paint);
    expect(a.paint!.color.getHex()).toBe(VEHICLE_PALETTE.tomato);
    expect(c.paint!.color.getHex()).toBe(VEHICLE_PALETTE.cobalt);
    // geometry is shared between instances (no duplication per colour)
    const geo = (o: THREE.Object3D) => (o.getObjectByName('car_body') as THREE.Mesh).geometry ?? (o.getObjectByName('car_body')!.children[0] as THREE.Mesh).geometry;
    expect(geo(a.root)).toBe(geo(c.root));
    // the cached original stays white
    const fresh = am.instance('car');
    expect((materialsOf(fresh.object).find((m) => m.name === 'DDG_VehiclePaint') as THREE.MeshStandardMaterial).color.getHex()).toBe(0xffffff);
    const spy = vi.spyOn(a.paint!, 'dispose');
    expect(cache.size).toBe(2);
    cache.dispose();
    expect(spy).toHaveBeenCalled();
  });
});

describe('streaming, fallback and disposal', () => {
  it('many vehicles from one download: instancing never reloads the GLB', async () => {
    const { am, loads } = await loaded();
    const insts = [];
    for (let i = 0; i < 30; i++) insts.push(am.instance(VEHICLE_MODELS[i % 3]!));
    for (const id of VEHICLE_MODELS) expect(loads.get(id)).toBe(1);
    // releasing a GLB clone leaves the shared geometry alone (other vehicles still use it)
    const shared = (insts[0]!.object.getObjectByName('car_body') as THREE.Mesh);
    const g = shared.isMesh ? shared.geometry : (shared.children[0] as THREE.Mesh).geometry;
    const spy = vi.spyOn(g, 'dispose');
    for (const inst of insts) am.release(inst);
    expect(spy).not.toHaveBeenCalled();
    expect(am.liveCount).toBe(0);
  });

  it('procedural vehicles stand in when a GLB fails to load', async () => {
    const { am } = await loaded(['lorry']);
    expect(am.isReady('lorry')).toBe(false);
    expect(am.instance('lorry').fallback).toBe(true);
    expect(am.instance('car').fallback).toBe(false);
  });

  it('contact shadows share one geometry, texture and material', () => {
    const a = makeContactShadow('car');
    const b = makeContactShadow('lorry');
    expect(a.geometry).toBe(b.geometry);
    expect(a.material).toBe(b.material);
    expect(a.userData.shared).toBe(true);
    for (const id of VEHICLE_MODELS as readonly VehicleModel[]) {
      const s = makeContactShadow(id);
      expect(s.position.y).toBeCloseTo(-VEHICLE_BOX[id][1] + 0.025, 5); // on the road under the wheels
    }
  });
});
