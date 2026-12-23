import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { kbOf, parseAsset } from '../support/glb';
import { AssetManager } from '../../src/rendering/AssetManager';
import { ASSET_SPECS } from '../../src/rendering/assets';
import { SceneryKit, batchStats, buildBatch, disposeBatch } from '../../src/rendering/Scenery';
import { KIT_IDS, PROPS, chunkScenery, storyScenery, storySection, type Placement, type PropId } from '../../src/maps/Scenery';
import { GRANDMA_HOUSE, type StaticBox } from '../../src/maps/GrandmaHouse';
import { ENDLESS_HALF, generateChunk, type ChunkDef } from '../../src/maps/Endless';
import { NEIGHBORHOOD } from '../../src/maps/Neighborhood';

/**
 * Environment kits (art/blender/environment): dimensions, modular placement, fallback,
 * deterministic variation, chunk streaming, resource cleanup and collision compatibility.
 */

function tris(o: THREE.Object3D): number {
  let n = 0;
  o.traverse((m) => {
    const g = (m as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if ((m as THREE.Mesh).isMesh && g) n += (g.index ? g.index.count : g.attributes.position!.count) / 3;
  });
  return n;
}

function boxOfNode(node: THREE.Object3D): THREE.Box3 {
  node.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
  const box = new THREE.Box3();
  node.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.computeBoundingBox();
    box.union(m.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)));
  });
  return box;
}

function manager(fail: string[] = []) {
  const loads = new Map<string, number>();
  const am = new AssetManager(ASSET_SPECS, async (url) => {
    const id = ASSET_SPECS.find((s) => s.url === url)!.id;
    loads.set(id, (loads.get(id) ?? 0) + 1);
    if (fail.includes(id)) throw new Error(`blocked ${id}`);
    return parseAsset(id);
  });
  return { am, loads };
}

async function loadedKit(fail: string[] = []) {
  const m = manager(fail);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await m.am.preload([...KIT_IDS]);
  warn.mockRestore();
  return { ...m, kit: new SceneryKit(m.am) };
}

const SEEDS = [1, 42, 4242, 9001];
const chunksOf = (seed: number, n = 60): ChunkDef[] => Array.from({ length: n }, (_, i) => generateChunk(seed, i));

describe('environment kit GLBs', () => {
  for (const kit of KIT_IDS) {
    it(`${kit}: one node per prop with the table size, shared DDG_Env materials, within budget`, async () => {
      const spec = ASSET_SPECS.find((s) => s.id === kit)!;
      expect(spec.kind).toBe('kit');
      expect(spec.url, `${kit}.glb is registered`).toBeTruthy();
      const gltf = await parseAsset(kit);
      const root = gltf.scene.getObjectByName(kit);
      expect(root, `root node "${kit}"`).toBeTruthy();
      const ids = (Object.keys(PROPS) as PropId[]).filter((p) => PROPS[p].kit === kit);
      expect(ids.length).toBeGreaterThan(5);
      for (const id of ids) {
        const node = root!.getObjectByName(id);
        expect(node, `${kit} has a "${id}" node`).toBeTruthy();
        const size = boxOfNode(node!).getSize(new THREE.Vector3());
        const want = PROPS[id].size;
        for (const [a, b] of [[size.x, want[0]], [size.y, want[1]], [size.z, want[2]]] as const) expect(Math.abs(a - b), `${id} size ${size.toArray().map((v) => v.toFixed(3))} vs ${want}`).toBeLessThan(Math.max(0.02, b * 0.02));
        const mats = new Set<string>();
        node!.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.Material | undefined;
          if (m) mats.add(m.name);
        });
        for (const m of mats) expect(['DDG_EnvAtlas', 'DDG_EnvPaint', 'DDG_EnvGlow', 'DDG_EnvSigns'], `${id} material ${m}`).toContain(m);
        // tint flag <=> the prop has a paint part (else the instance colour would be lost, or paint left white)
        expect(PROPS[id].tint, `${id} tint flag`).toBe(mats.has('DDG_EnvPaint'));
        expect(tris(node!), `${id} triangles`).toBeLessThanOrEqual(id === 'bingo_hall' ? 2000 : 1500);
      }
      expect(tris(root!)).toBeLessThanOrEqual(spec.budget!.triangles);
      expect(kbOf(kit)).toBeLessThanOrEqual(spec.budget!.kb);
      // only env_signs carries the sign/painting texture (downloaded once)
      const usesSigns = gltf.parser.json.materials.some((m: { name: string }) => m.name === 'DDG_EnvSigns');
      expect(usesSigns).toBe(kit === 'env_signs');
    });
  }

  it('floor props stand on the ground (nothing sunk into the floor)', async () => {
    for (const kit of KIT_IDS) {
      const root = (await parseAsset(kit)).scene.getObjectByName(kit)!;
      for (const id of (Object.keys(PROPS) as PropId[]).filter((p) => PROPS[p].kit === kit)) {
        const min = boxOfNode(root.getObjectByName(id)!).min.y;
        expect(min, `${id} bottom ${min.toFixed(3)}`).toBeGreaterThan(-0.035);
      }
    }
  });
});

describe('modular placement fits the existing colliders exactly', () => {
  /** footprint (x/z extent) of a placement in world space */
  const foot = (p: Placement) => {
    const s = PROPS[p.prop].size;
    const hx = (s[0] * p.sx) / 2;
    const hz = (s[2] * p.sz) / 2;
    const c = Math.abs(Math.cos(p.rotY));
    const sn = Math.abs(Math.sin(p.rotY));
    return { x0: p.x - (hx * c + hz * sn), x1: p.x + (hx * c + hz * sn), z0: p.z - (hx * sn + hz * c), z1: p.z + (hx * sn + hz * c) };
  };
  const covers = (list: Placement[], b: StaticBox, axis: 'x' | 'z', label: string) => {
    expect(list.length, `${label}: modules`).toBeGreaterThan(0);
    const lo = Math.min(...list.map((p) => (axis === 'x' ? foot(p).x0 : foot(p).z0)));
    const hi = Math.max(...list.map((p) => (axis === 'x' ? foot(p).x1 : foot(p).z1)));
    const i = axis === 'x' ? 0 : 2;
    expect(Math.abs(lo - (b.pos[i] - b.half[i])), `${label} starts at the collider edge`).toBeLessThan(0.04);
    expect(Math.abs(hi - (b.pos[i] + b.half[i])), `${label} ends at the collider edge`).toBeLessThan(0.04);
  };
  const within = (p: Placement, b: StaticBox, slack: number) => {
    const f = foot(p);
    return f.x0 >= b.pos[0] - b.half[0] - slack && f.x1 <= b.pos[0] + b.half[0] + slack && f.z0 >= b.pos[2] - b.half[2] - slack && f.z1 <= b.pos[2] + b.half[2] + slack;
  };
  const story = storyScenery(GRANDMA_HOUSE);
  const box = (n: string) => GRANDMA_HOUSE.boxes.find((b) => b.name === n)!;

  it('story: sofa, bookcases, kitchen counters, knitting baskets, planters, stalls, fences', () => {
    const P = story.placements;
    covers(P.filter((p) => p.prop.startsWith('sofa_')), box('sofa'), 'x', 'sofa');
    covers(P.filter((p) => p.prop === 'bookcase'), box('shelf'), 'x', 'bookcases');
    for (const n of ['counterL', 'counterR']) {
      const mods = P.filter((p) => p.prop.startsWith('kitchen_') && within(p, box(n), 0.05));
      covers(mods, box(n), 'z', n);
      expect(mods.length).toBe(Math.round(box(n).half[2] * 2));
    }
    covers(P.filter((p) => p.prop === 'knitting_basket'), box('baskets'), 'x', 'baskets');
    for (const b of GRANDMA_HOUSE.boxes.filter((b) => b.kind === 'planter')) {
      const pb = P.find((p) => p.prop === 'planter_box' && Math.abs(p.x - b.pos[0]) < 0.01 && Math.abs(p.z - b.pos[2]) < 0.01)!;
      expect([pb.sx, pb.sy, pb.sz]).toEqual([b.half[0] * 2, b.half[1] * 2, b.half[2] * 2]);
    }
    for (const b of GRANDMA_HOUSE.boxes.filter((b) => b.kind === 'stall')) covers(P.filter((p) => p.prop === 'stall_counter' && within(p, b, 0.05)), b, 'x', b.name);
    for (const b of GRANDMA_HOUSE.boxes.filter((b) => b.kind === 'fence')) covers(P.filter((p) => p.prop === 'picket_fence' && Math.abs(p.x - b.pos[0]) < 0.01 && within(p, b, 0.1)), b, 'z', b.name);
    // the Bingo Hall front sits on the old end wall's face
    const hall = P.find((p) => p.prop === 'bingo_hall')!;
    expect(hall.z).toBe(NEIGHBORHOOD.endZ);
    const wall = box('bingo hall end');
    expect(Math.abs(wall.pos[2] + wall.half[2] - hall.z)).toBeLessThan(0.01);
  });

  it('endless: every stall, planter, hurdle, fence, kerb and roadworks barrier is covered by its modules', () => {
    for (const seed of SEEDS) {
      for (const c of chunksOf(seed, 40)) {
        const P = chunkScenery(seed, c).placements;
        for (const b of c.boxes) {
          if (b.kind === 'stall') covers(P.filter((p) => p.prop === 'stall_counter' && within(p, b, 0.05)), b, 'x', `${seed}/${c.index} ${b.name}`);
          if (b.kind === 'hurdle') covers(P.filter((p) => p.prop === 'knitting_basket' && Math.abs(p.z - b.pos[2]) < 0.01), b, 'x', `${seed}/${c.index} ${b.name}`);
          if (b.kind === 'fence') covers(P.filter((p) => (p.prop === 'picket_fence' || p.prop === 'hedge') && Math.sign(p.x) === Math.sign(b.pos[0]) && Math.abs(p.x) > 9 && within(p, b, 0.6)), b, 'z', `${seed}/${c.index} ${b.name}`);
          if (/ kerb$/.test(b.name)) covers(P.filter((p) => p.prop === 'kerb' && Math.abs(p.x - b.pos[0]) < 0.01), b, 'z', `${seed}/${c.index} kerb`);
          if (/ underpass (top|bottom) roof$/.test(b.name)) expect(P.some((p) => p.prop === 'underpass_portal' && p.x === b.pos[0] && p.z === b.pos[2])).toBe(true);
        }
      }
    }
  });
});

describe('collision compatibility: decoration never stands in the walkable area', () => {
  /**
   * A placement inside the walkable corridor is fine only if it is flat (markings), overhead,
   * on a wall, inside a collider's footprint (it draws that collider), or it replaces something
   * that already stood there (the crossing signal poles, the old trees, the roadworks sign).
   */
  const S = (p: Placement) => PROPS[p.prop].size;
  const foot = (p: Placement) => {
    const s = S(p);
    const hx = (s[0] * p.sx) / 2;
    const hz = (s[2] * p.sz) / 2;
    const c = Math.abs(Math.cos(p.rotY));
    const sn = Math.abs(Math.sin(p.rotY));
    return { x0: p.x - (hx * c + hz * sn), x1: p.x + (hx * c + hz * sn), z0: p.z - (hx * sn + hz * c), z1: p.z + (hx * sn + hz * c) };
  };
  /** inside a collider's footprint, or inside the footprint of the (decor) box this kit piece replaces */
  const inside = (p: Placement, boxes: StaticBox[], slack: number, replaced: Set<string> = new Set()) =>
    boxes.some((b) => (b.collide !== false || replaced.has(b.name)) && b.kind !== 'grass' && b.kind !== 'floor' && (() => {
      const f = foot(p);
      return f.x0 >= b.pos[0] - b.half[0] - slack && f.x1 <= b.pos[0] + b.half[0] + slack && f.z0 >= b.pos[2] - b.half[2] - slack && f.z1 <= b.pos[2] + b.half[2] + slack;
    })());
  const flat = (p: Placement) => S(p)[1] * p.sy <= 0.05;
  const overhead = (p: Placement) => p.y >= 2.4;
  const ALWAYS_OK = new Set<PropId>(['traffic_signal', 'door_post', 'door_lintel', 'stall_post', 'stall_canopy', 'goods_flowers', 'goods_cookies', 'goods_veg', 'counter_clutter', 'planter_plants', 'bunting', 'sign_roadworks', 'cone']);

  it('story house: furniture against walls / in colliders, free-standing pieces far from the carrying line', () => {
    const plan = storyScenery(GRANDMA_HOUSE);
    const runner = GRANDMA_HOUSE.livingRoom.runner;
    const distToRunner = (x: number, z: number) => {
      let d = Infinity;
      for (let i = 1; i < runner.length; i++) {
        const [ax, az] = runner[i - 1]!;
        const [bx, bz] = runner[i]!;
        const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
        d = Math.min(d, Math.hypot(x - (ax + t * (bx - ax)), z - (az + t * (bz - az))));
      }
      return d;
    };
    for (const p of plan.placements.filter((p) => p.z > -74 && p.z < 4.3)) {
      if (ALWAYS_OK.has(p.prop) || flat(p) || overhead(p) || inside(p, GRANDMA_HOUSE.boxes, 0.06)) continue;
      const f = foot(p);
      const onWall = f.x0 <= -5.55 || f.x1 >= 5.55 || f.z1 >= 3.55;
      if (onWall) continue;
      // anything else must be well clear of the line the team carries along
      const clear = p.z > -16 ? distToRunner(p.x, p.z) : Math.abs(p.x);
      expect(clear, `${p.prop} at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`).toBeGreaterThan(3.5);
    }
  });

  it('story outdoors + Endless: only flat markings, overhead bunting, colliders and the old fixtures inside the corridor', () => {
    const check = (placements: Placement[], boxes: StaticBox[], half: number, label: string, replaced: Set<string>) => {
      for (const p of placements) {
        const f = foot(p);
        if (f.x1 <= -half || f.x0 >= half) continue; // outside the fences
        if (ALWAYS_OK.has(p.prop) || flat(p) || overhead(p) || inside(p, boxes, 0.2, replaced)) continue;
        // the trees that already stood inside the story fences (procedural before, same spots now)
        if (p.prop === 'tree_round' && Math.abs(p.x) >= 7) continue;
        // the Bingo Hall's front is the old end wall: only its 12 cm entrance step and the canopy (y > 3.1) reach into the plaza
        // (its origin is the front face: it is checked against the end wall in the modular-placement test above)
        if ((p.prop === 'bingo_hall' || p.prop === 'bingo_signage') && p.z === NEIGHBORHOOD.endZ && p.x === 0) continue;
        // fences/hedges run along the boundary collider
        if ((p.prop === 'picket_fence' || p.prop === 'hedge') && Math.abs(p.x) >= half - 0.25) continue;
        throw new Error(`${label}: ${p.prop} stands in the walkable corridor at (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`);
      }
    };
    const story = storyScenery(GRANDMA_HOUSE);
    check(story.placements.filter((p) => p.z <= -74), GRANDMA_HOUSE.boxes, 9.2, 'story', story.replaces);
    for (const seed of SEEDS)
      for (const c of chunksOf(seed, 80)) {
        const plan = chunkScenery(seed, c);
        check(plan.placements, c.boxes, ENDLESS_HALF + 0.2, `seed ${seed} chunk ${c.index}`, plan.replaces);
      }
  });

  it('nothing is placed on a crossing road band (houses, shops, huts keep clear of traffic)', () => {
    const big = new Set<PropId>(['house_cottage', 'house_tall', 'shopfront', 'beach_hut', 'fountain', 'picnic_table']);
    for (const seed of SEEDS)
      for (const c of chunksOf(seed, 80))
        for (const p of chunkScenery(seed, c).placements.filter((p) => big.has(p.prop)))
          for (const r of c.roads) expect(Math.abs(p.z - r.z), `${p.prop} near the road at ${r.z}`).toBeGreaterThan(3.25 + 2.5);
  });
});

describe('deterministic variation (multiplayer: every client derives the same scenery)', () => {
  it('same seed + chunk -> identical placements; the obstacle generator is untouched', () => {
    for (const seed of SEEDS) {
      for (const i of [0, 1, 5, 17, 33]) {
        const a = generateChunk(seed, i);
        const before = JSON.stringify(a);
        const p1 = chunkScenery(seed, a);
        const p2 = chunkScenery(seed, generateChunk(seed, i));
        expect(p1.placements).toEqual(p2.placements);
        expect([...p1.replaces]).toEqual([...p2.replaces]);
        expect(JSON.stringify(a)).toBe(before); // scenery never mutates the chunk
        expect(JSON.stringify(generateChunk(seed, i))).toBe(before);
      }
    }
    expect(JSON.stringify(storyScenery(GRANDMA_HOUSE))).toBe(JSON.stringify(storyScenery(GRANDMA_HOUSE)));
  });

  it('different seeds give different decoration; every tint is a real colour', () => {
    const a = chunksOf(1, 20).flatMap((c) => chunkScenery(1, c).placements);
    const b = chunksOf(2, 20).flatMap((c) => chunkScenery(2, c).placements);
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(b));
    for (const p of [...a, ...b, ...storyScenery(GRANDMA_HOUSE).placements]) {
      expect(Number.isInteger(p.tint) && p.tint >= 0 && p.tint <= 0xffffff, `${p.prop} tint`).toBe(true);
      for (const v of [p.x, p.y, p.z, p.rotY, p.sx, p.sy, p.sz]) expect(Number.isFinite(v)).toBe(true);
    }
  });

  it('every theme gets its own decoration', () => {
    const byTheme = new Map<string, Set<string>>();
    for (const c of chunksOf(7, 120)) {
      const set = byTheme.get(c.theme.name) ?? new Set<string>();
      for (const p of chunkScenery(7, c).placements) set.add(p.prop);
      byTheme.set(c.theme.name, set);
    }
    expect(byTheme.get('Garden Lane')!.has('house_cottage')).toBe(true);
    expect(byTheme.get('Market Lane')!.has('shopfront')).toBe(true);
    expect(byTheme.get('Pocket Park')!.has('hedge')).toBe(true);
    expect([...(byTheme.get('Seaside Walk') ?? new Set())].some((p) => p === 'beach_hut' || p === 'parasol')).toBe(true);
  });
});

describe('runtime: instancing, fallback, streaming and cleanup', () => {
  it('fallback: without the kits every prop is a box of its table size, and batches still build', () => {
    const kit = new SceneryKit(null);
    expect(kit.ready).toBe(false);
    const parts = kit.partsOf('house_cottage');
    expect(parts).toHaveLength(1);
    const size = new THREE.Box3().setFromBufferAttribute(parts[0]!.geometry.attributes.position as THREE.BufferAttribute).applyMatrix4(parts[0]!.local).getSize(new THREE.Vector3());
    expect(size.toArray().map((v) => +v.toFixed(3))).toEqual(PROPS.house_cottage.size);
    const g = buildBatch(kit, storyScenery(GRANDMA_HOUSE).placements.slice(0, 50));
    expect(batchStats(g).instances).toBe(50);
    disposeBatch(g);
    kit.dispose();
  });

  it('a blocked kit is reported as not ready (the renderer keeps the procedural scenery)', async () => {
    const { kit } = await loadedKit(['env_town']);
    expect(kit.ready).toBe(false);
  });

  it('one InstancedMesh per prop part, tints per instance, four shared materials for all kits', async () => {
    const { kit, loads } = await loadedKit();
    expect(kit.ready).toBe(true);
    const plan = storyScenery(GRANDMA_HOUSE);
    const g = buildBatch(kit, plan.placements, 'story');
    const props = new Set(plan.placements.map((p) => p.prop));
    let expected = 0;
    for (const id of props) expected += kit.partsOf(id).length;
    const stats = batchStats(g);
    expect(stats.instancedMeshes).toBe(expected);
    expect(stats.instances).toBe([...props].reduce((n, id) => n + plan.placements.filter((p) => p.prop === id).length * kit.partsOf(id).length, 0));
    expect(kit.materialCount).toBe(4);
    // tints land in instanceColor
    const fence = g.children.find((m) => m.name === 'picket_fence') as THREE.InstancedMesh;
    const c = new THREE.Color();
    fence.getColorAt(0, c);
    expect(c.getHex()).toBe(new THREE.Color(0xf7f4ec).getHex());
    for (const id of KIT_IDS) expect(loads.get(id)).toBe(1);
    disposeBatch(g);
  });

  it('streaming 60 chunks in and out: never re-downloads, frees only instance buffers', async () => {
    const { kit, loads } = await loadedKit();
    const geometries = new Set<THREE.BufferGeometry>();
    for (const id of Object.keys(PROPS) as PropId[]) for (const p of kit.partsOf(id)) geometries.add(p.geometry);
    const disposed = vi.fn();
    for (const g of geometries) g.addEventListener('dispose', disposed);
    let freed = 0;
    for (const c of chunksOf(4242, 60)) {
      const batch = buildBatch(kit, chunkScenery(4242, c).placements, `chunk ${c.index}`);
      batch.traverse((o) => {
        if ((o as THREE.InstancedMesh).isInstancedMesh) o.addEventListener('dispose', () => freed++);
      });
      disposeBatch(batch);
    }
    expect(disposed).not.toHaveBeenCalled(); // kit geometry is shared, never freed by a chunk
    expect(freed).toBeGreaterThan(60);
    for (const id of KIT_IDS) expect(loads.get(id)).toBe(1);
  });

  it('story scenery is split into sections along the route (frustum/distance culling)', () => {
    const sections = new Set(storyScenery(GRANDMA_HOUSE).placements.map((p) => storySection(p.z)));
    expect(sections.size).toBeGreaterThanOrEqual(8);
  });
});
