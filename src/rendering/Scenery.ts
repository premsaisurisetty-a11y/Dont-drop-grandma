import * as THREE from 'three';
import type { AssetManager, AssetSpec } from './AssetManager';
import { KIT_IDS, PROPS, type KitId, type Placement, type PropId } from '../maps/Scenery';

/**
 * Draws the environment kits (env_house / env_street / env_town / env_signs .glb).
 *
 * - Each kit is ONE download holding one node per prop; the kit is parsed once and every prop's
 *   geometry is taken from it (never re-downloaded or copied per chunk).
 * - Placements are drawn as one THREE.InstancedMesh per (prop, material) per batch: 40 fence
 *   modules are one draw call, not 40 meshes. Batches are per story section / per Endless chunk,
 *   so frustum culling still works and a streamed-out chunk frees only its instance buffers.
 * - All kits share four materials by name (DDG_EnvAtlas / Paint / Glow / Signs): the first loaded
 *   copy of each is reused for every prop, so the whole environment uses four materials.
 * - DDG_EnvPaint parts take a per-instance colour (InstancedMesh.instanceColor).
 * - Fallback: a prop whose kit is missing is drawn as a plain box of its table size (tests, broken
 *   files). The renderer only switches to kit scenery once every kit has loaded; until then (or if
 *   one fails) it keeps the original procedural scenery.
 */
export interface PropPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** the part's transform inside the prop node (quantised kits carry a dequantisation scale/offset) */
  local: THREE.Matrix4;
  tinted: boolean;
}

/** AssetManager specs for the four kits (kind 'kit': loaded once, never instanced whole). */
export function kitSpecs(urlOf: (id: string) => string | undefined): AssetSpec[] {
  const budget: Record<KitId, number> = { env_house: 110, env_street: 45, env_town: 120, env_signs: 80 };
  return KIT_IDS.map((id) => ({
    id,
    kind: 'kit' as const,
    url: urlOf(id),
    fallback: () => new THREE.Group(),
    size: [0, 0, 0] as [number, number, number],
    budget: { triangles: 10000, kb: budget[id] },
    castShadow: false,
    receiveShadow: true,
  }));
}

const FALLBACK_COLOURS: Record<KitId, number> = { env_house: 0xc9a27a, env_street: 0x9aa0aa, env_town: 0xb9c99a, env_signs: 0xe8dcc0 };
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _c = new THREE.Color();

export class SceneryKit {
  private parts = new Map<PropId, PropPart[]>();
  private fallback = new Map<PropId, PropPart[]>();
  private materials = new Map<string, THREE.Material>();
  private fallbackMaterials = new Map<KitId, THREE.MeshStandardMaterial>();
  private boxGeometry = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);

  constructor(private assets: AssetManager | null) {}

  /** Every kit loaded: the renderer can draw kit scenery. */
  get ready(): boolean {
    return !!this.assets && KIT_IDS.every((id) => this.assets!.isReady(id));
  }

  /** The parts (geometry + shared material + local matrix) of one prop. */
  partsOf(prop: PropId): PropPart[] {
    const hit = this.parts.get(prop);
    if (hit) return hit;
    const def = PROPS[prop];
    const scene = this.assets?.isReady(def.kit) ? this.assets.loadedScene(def.kit) : null;
    const node = scene?.getObjectByName(prop);
    if (!node) return this.fallbackParts(prop);
    node.updateWorldMatrix(true, true);
    const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
    const out: PropPart[] = [];
    node.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = this.canonical(mesh.material as THREE.Material);
      out.push({ geometry: mesh.geometry, material: mat, local: new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld), tinted: mat.name === 'DDG_EnvPaint' });
    });
    this.parts.set(prop, out);
    return out;
  }

  private canonical(m: THREE.Material): THREE.Material {
    const hit = this.materials.get(m.name);
    if (hit) return hit;
    if (m.name === 'DDG_EnvPaint') (m as THREE.MeshStandardMaterial).color.set(0xffffff);
    this.materials.set(m.name, m);
    return m;
  }

  /** A box the size of the prop (origin at the bottom centre) in a flat kit colour. */
  fallbackParts(prop: PropId): PropPart[] {
    const hit = this.fallback.get(prop);
    if (hit) return hit;
    const def = PROPS[prop];
    let mat = this.fallbackMaterials.get(def.kit);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color: FALLBACK_COLOURS[def.kit], roughness: 0.9, name: `fallback_${def.kit}` });
      this.fallbackMaterials.set(def.kit, mat);
    }
    const parts = [{ geometry: this.boxGeometry, material: mat, local: new THREE.Matrix4().makeScale(...def.size), tinted: def.tint }];
    this.fallback.set(prop, parts);
    return parts;
  }

  /** Triangles of one prop (all parts). */
  trianglesOf(prop: PropId): number {
    let n = 0;
    for (const p of this.partsOf(prop)) n += (p.geometry.index ? p.geometry.index.count : p.geometry.attributes.position!.count) / 3;
    return n;
  }

  /** Materials in use (for tests/debug): kit materials + fallback ones. */
  get materialCount(): number {
    return this.materials.size + this.fallbackMaterials.size;
  }

  /** Free the fallback resources (kit geometry/materials belong to the AssetManager cache). */
  dispose(): void {
    this.boxGeometry.dispose();
    for (const m of this.fallbackMaterials.values()) m.dispose();
    this.parts.clear();
    this.fallback.clear();
    this.materials.clear();
    this.fallbackMaterials.clear();
  }
}

/** Matrix of one placement (position, turn about Y, non-uniform module scale). */
export function placementMatrix(p: Placement, out = new THREE.Matrix4()): THREE.Matrix4 {
  _q.setFromAxisAngle(_up, p.rotY);
  return out.compose(_p.set(p.x, p.y, p.z), _q, _s.set(p.sx, p.sy, p.sz));
}

/**
 * Build one batch: a Group with one InstancedMesh per (prop, part). Geometry and materials are the
 * kit's (shared); only the instance buffers belong to the batch (freed by disposeBatch).
 */
export function buildBatch(kit: SceneryKit, placements: Placement[], name = 'scenery'): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  group.userData.sceneryBatch = true;
  const byProp = new Map<PropId, Placement[]>();
  for (const p of placements) {
    const list = byProp.get(p.prop);
    if (list) list.push(p);
    else byProp.set(p.prop, [p]);
  }
  for (const [prop, list] of byProp) {
    const def = PROPS[prop];
    for (const part of kit.partsOf(prop)) {
      const mesh = new THREE.InstancedMesh(part.geometry, part.material, list.length);
      mesh.name = `${prop}`;
      mesh.userData.sharedResources = true;
      mesh.userData.size = Math.max(...def.size) * Math.max(...list.map((p) => Math.max(p.sx, p.sy, p.sz)));
      mesh.castShadow = def.cast;
      mesh.receiveShadow = true;
      list.forEach((p, i) => {
        mesh.setMatrixAt(i, placementMatrix(p, _m).multiply(part.local));
        if (part.tinted) mesh.setColorAt(i, _c.setHex(p.tint));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.computeBoundingBox();
      group.add(mesh);
    }
  }
  return group;
}

/** Free a batch's instance buffers (never the shared kit geometry/materials). */
export function disposeBatch(group: THREE.Object3D): void {
  group.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
  });
  group.removeFromParent();
}

/** Counters for tests and the perf script. */
export function batchStats(root: THREE.Object3D): { batches: number; instancedMeshes: number; instances: number; triangles: number } {
  let batches = 0;
  let instancedMeshes = 0;
  let instances = 0;
  let triangles = 0;
  root.traverse((o) => {
    if (o.userData.sceneryBatch) batches++;
    const m = o as THREE.InstancedMesh;
    if (m.isInstancedMesh && m.userData.sharedResources) {
      instancedMeshes++;
      instances += m.count;
      const g = m.geometry;
      triangles += ((g.index ? g.index.count : g.attributes.position!.count) / 3) * m.count;
    }
  });
  return { batches, instancedMeshes, instances, triangles };
}
