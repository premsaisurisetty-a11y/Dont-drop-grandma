import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { kbOf, parseAsset } from '../support/glb';
import { AssetManager, type AssetSpec } from '../../src/rendering/AssetManager';
import { ASSET_SPECS } from '../../src/rendering/assets';

function triangles(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (!(o as THREE.Mesh).isMesh || !g) return;
    n += (g.index ? g.index.count : g.attributes.position!.count) / 3;
  });
  return n;
}

function sizeOf(o: THREE.Object3D): THREE.Vector3 {
  o.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
}

describe('Blender assets match the game specs', () => {
  for (const spec of ASSET_SPECS) {
    if (spec.kind === 'kit') continue; // checked prop by prop in tests/unit/environment.test.ts
    if (spec.kind === 'animations') {
      it(`${spec.id}: clip library (skeleton + clips, no meshes) within its budget`, async () => {
        expect(spec.url, `${spec.id}.glb is registered`).toBeTruthy();
        const gltf = await parseAsset(spec.id);
        expect(gltf.scene.getObjectByName(spec.id), `root object named "${spec.id}"`).toBeTruthy();
        for (const clip of spec.clips ?? []) expect(gltf.animations.map((c) => c.name)).toContain(clip);
        expect(triangles(gltf.scene)).toBe(0);
        if (spec.budget) expect(kbOf(spec.id)).toBeLessThanOrEqual(spec.budget.kb);
      });
      continue;
    }
    it(`${spec.id}: procedural fallback has its expected size`, () => {
      const s = sizeOf(spec.fallback());
      const want = spec.fallbackSize ?? spec.size;
      const tol = spec.tolerance ?? 0.03;
      expect(Math.abs(s.x - want[0])).toBeLessThan(tol + 0.01);
      expect(Math.abs(s.y - want[1])).toBeLessThan(tol + 0.01);
      expect(Math.abs(s.z - want[2])).toBeLessThan(tol + 0.01);
    });

    it(`${spec.id}: GLB root, size, orientation and animations`, async () => {
      expect(spec.url, `${spec.id}.glb is registered`).toBeTruthy();
      const gltf = await parseAsset(spec.id);
      const root = gltf.scene.getObjectByName(spec.id);
      expect(root, `root object named "${spec.id}"`).toBeTruthy();
      expect(root!.position.length()).toBeLessThan(1e-5);
      expect(root!.scale.x).toBeCloseTo(1, 5);
      const s = sizeOf(root!);
      const tol = spec.tolerance ?? 0.03;
      expect(Math.abs(s.x - spec.size[0])).toBeLessThan(tol);
      expect(Math.abs(s.y - spec.size[1])).toBeLessThan(tol);
      expect(Math.abs(s.z - spec.size[2])).toBeLessThan(tol);
      if (spec.autoplay) expect(gltf.animations.map((c) => c.name)).toContain(spec.autoplay);
      for (const clip of spec.clips ?? []) expect(gltf.animations.map((c) => c.name)).toContain(clip);
      if (spec.morphs) {
        const names = new Set<string>();
        root!.traverse((o) => Object.keys((o as THREE.Mesh).morphTargetDictionary ?? {}).forEach((k) => names.add(k)));
        for (const m of spec.morphs) expect(names.has(m), `shape key ${m}`).toBe(true);
      }
      if (spec.budget) {
        expect(triangles(root!)).toBeLessThanOrEqual(spec.budget.triangles);
        expect(kbOf(spec.id)).toBeLessThanOrEqual(spec.budget.kb);
      }
      // every material comes from the shared palette
      root!.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m) expect(m.name.startsWith('DDG_')).toBe(true);
      });
    });
  }

  it('cookie: pivot at the centre, chips on the +Z face (Blender -Y), spins about +Y', async () => {
    const gltf = await parseAsset('cookie');
    const root = gltf.scene.getObjectByName('cookie')!;
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const c = box.getCenter(new THREE.Vector3());
    expect(Math.abs(c.x)).toBeLessThan(0.02);
    expect(Math.abs(c.y)).toBeLessThan(0.02);
    const chips = new THREE.Box3().setFromObject(root.getObjectByName('cookie_chips')!);
    expect(chips.max.z).toBeGreaterThan(0.045); // front chips poke out of the +Z face
    const idle = gltf.animations.find((a) => a.name === 'Idle')!;
    expect(idle.duration).toBeCloseTo(3, 1);
    expect(idle.tracks.some((t) => t.name.endsWith('.quaternion'))).toBe(true);
  });
});

/** A fake GLTF with one named root, a mesh and an optional clip. */
function fakeGltf(id: string, withClip = true): GLTF {
  const scene = new THREE.Group();
  const root = new THREE.Group();
  root.name = id;
  root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()));
  scene.add(root);
  const clip = new THREE.AnimationClip('Idle', 1, [new THREE.NumberKeyframeTrack('.position[y]', [0, 1], [0, 1])]);
  return { scene, scenes: [scene], animations: withClip ? [clip] : [], cameras: [], asset: {}, parser: null as never, userData: {} };
}

const spec = (id: string, over: Partial<AssetSpec> = {}): AssetSpec => ({
  id,
  url: `/${id}.glb`,
  fallback: () => new THREE.Mesh(new THREE.SphereGeometry(0.5), new THREE.MeshBasicMaterial()),
  size: [1, 1, 1],
  ...over,
});

describe('AssetManager', () => {
  it('caches: one request per file, shared by concurrent and later loads', async () => {
    const parser = vi.fn(async (url: string) => fakeGltf(url.slice(1, -4)));
    const am = new AssetManager([spec('box')], parser);
    await Promise.all([am.load('box'), am.load('box')]);
    await am.load('box');
    expect(parser).toHaveBeenCalledTimes(1);
    expect(am.isReady('box')).toBe(true);
  });

  it('falls back to the procedural model before loading, on errors and without a file', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const am = new AssetManager([spec('broken'), spec('nofile', { url: undefined })], async () => {
      throw new Error('404');
    });
    expect(am.instance('broken').fallback).toBe(true); // not loaded yet
    await am.preload();
    const inst = am.instance('broken');
    expect(inst.fallback).toBe(true);
    expect((inst.object as THREE.Mesh).geometry).toBeInstanceOf(THREE.SphereGeometry);
    expect(am.errors.get('broken')).toBe('404');
    expect(am.instance('nofile').fallback).toBe(true);
    warn.mockRestore();
  });

  it('reports progress to 1 and never waits longer than the timeout', async () => {
    const am = new AssetManager([spec('slow'), spec('fast')], (url) =>
      url.includes('slow') ? new Promise<GLTF>(() => {}) : Promise.resolve(fakeGltf('fast')),
    );
    const seen: number[] = [];
    const t0 = Date.now();
    await am.preload(undefined, (f) => seen.push(f), 150);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(seen.at(-1)).toBe(1);
    expect(am.isReady('fast')).toBe(true);
    expect(am.isReady('slow')).toBe(false);
  });

  it('instances are independent clones that share geometry, with their own animation mixer', async () => {
    const am = new AssetManager([spec('box', { autoplay: 'Idle' })], async () => fakeGltf('box'));
    await am.load('box');
    const a = am.instance('box');
    const b = am.instance('box');
    expect(a.fallback).toBe(false);
    expect(a.object).not.toBe(b.object);
    a.object.position.set(5, 0, 0);
    expect(b.object.position.x).toBe(0);
    const meshA = a.object.children[0] as THREE.Mesh;
    const meshB = b.object.children[0] as THREE.Mesh;
    expect(meshA.geometry).toBe(meshB.geometry);
    expect(a.mixer).not.toBe(b.mixer);
    am.update(0.5);
    expect(a.object.position.y).toBeCloseTo(0.5, 3); // autoplayed Idle clip moved it
    expect(a.play('Missing')).toBe(false);
  });

  it('release frees fallback meshes; dispose frees the cache', async () => {
    const am = new AssetManager([spec('box'), spec('fb', { url: undefined })], async () => fakeGltf('box'));
    await am.load('box');
    const fb = am.instance('fb');
    const geo = (fb.object as THREE.Mesh).geometry;
    const disposed = vi.fn();
    geo.addEventListener('dispose', disposed);
    am.release(fb);
    expect(disposed).toHaveBeenCalled();
    const inst = am.instance('box');
    const shared = (inst.object.children[0] as THREE.Mesh).geometry;
    const sharedDisposed = vi.fn();
    shared.addEventListener('dispose', sharedDisposed);
    am.release(inst);
    expect(sharedDisposed).not.toHaveBeenCalled(); // still cached for the next instance
    am.dispose();
    expect(sharedDisposed).toHaveBeenCalled();
    expect(am.liveCount).toBe(0);
    expect(am.isReady('box')).toBe(false);
  });
});
