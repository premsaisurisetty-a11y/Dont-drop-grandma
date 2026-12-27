import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Loads Blender-exported GLB models for the RENDERER ONLY (the simulation never sees them).
 *
 * - Every asset has a procedural fallback, so the game always renders: before a model has
 *   loaded, when a file is missing or broken, and in tests.
 * - Files are fetched once and cached; each `instance()` is a cheap clone that shares
 *   geometry and materials (skinned models are cloned with their own skeleton).
 * - Animation clips from the GLB are played through a per-instance AnimationMixer that the
 *   renderer advances with `update(dt)`.
 * - Characters that share one skeleton can take their clips from an animation-only asset
 *   (`animationsFrom`), so a clip set is downloaded once and reused by every character.
 */

export interface AssetSpec {
  /** Unique id. Must equal the name of the root object in Blender. */
  id: string;
  /**
   * 'animations' = a clip library (skeleton + clips, no meshes): never instanced or size-checked.
   * 'kit' = a modular environment kit: one node per prop, read with loadedScene() (src/rendering/Scenery.ts).
   */
  kind?: 'model' | 'animations' | 'kit';
  /** Take animation clips from this (animation-only) asset instead of the model's own file. */
  animationsFrom?: string;
  /** URL of the .glb (from the asset registry). Missing = always use the fallback. */
  url?: string;
  /** Procedural stand-in with the same origin, facing and size. */
  fallback: () => THREE.Object3D;
  /** Expected size in metres (game axes x, y-up, z) — checked by tests/unit/assets.test.ts. */
  size: [number, number, number];
  /** Size of the procedural fallback, when it is a different design (defaults to `size`). */
  fallbackSize?: [number, number, number];
  /** Clips the GLB must contain (checked by tests). */
  clips?: string[];
  /** Shape keys (morph targets) the GLB must contain (checked by tests). */
  morphs?: string[];
  /** Triangle budget and file-size budget in KB (checked by tests). */
  budget?: { triangles: number; kb: number };
  /** Tolerance for the size check (metres). */
  tolerance?: number;
  /** Clip to start automatically on every instance (looped). */
  autoplay?: string;
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Mesh or material names whose shadow falls inside a bigger part's anyway: not drawn a second time for it. */
  noShadow?: string[];
}

export interface AssetInstance {
  object: THREE.Object3D;
  /** true when this is the procedural fallback, not the GLB. */
  fallback: boolean;
  mixer: THREE.AnimationMixer | null;
  clips: THREE.AnimationClip[];
  /** Start a clip by name (looped by default). Returns false when the asset has no such clip. */
  play(name: string, loop?: boolean): boolean;
}

interface Loaded {
  gltf: GLTF;
  skinned: boolean;
}

export type GltfParser = (url: string, onProgress?: (loaded: number, total: number) => void) => Promise<GLTF>;

type Status = 'idle' | 'loading' | 'ready' | 'failed';

export class AssetManager {
  private specs = new Map<string, AssetSpec>();
  private cache = new Map<string, Loaded>();
  private pending = new Map<string, Promise<Loaded | null>>();
  private status = new Map<string, Status>();
  private bytes = new Map<string, { loaded: number; total: number }>();
  private live = new Set<AssetInstance>();
  readonly errors = new Map<string, string>();
  private parse: GltfParser;

  constructor(specs: AssetSpec[], parser?: GltfParser) {
    for (const s of specs) this.register(s);
    this.parse = parser ?? AssetManager.gltfParser();
  }

  /** Default parser: GLTFLoader with Meshopt support (Blender's exporter and gltfpack can both write it). */
  static gltfParser(): GltfParser {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    return (url, onProgress) =>
      new Promise<GLTF>((resolve, reject) =>
        loader.load(url, resolve, (e) => onProgress?.(e.loaded, e.lengthComputable ? e.total : 0), reject),
      );
  }

  register(spec: AssetSpec): void {
    this.specs.set(spec.id, spec);
    this.status.set(spec.id, spec.url ? 'idle' : 'failed');
  }

  spec(id: string): AssetSpec {
    const s = this.specs.get(id);
    if (!s) throw new Error(`Unknown asset "${id}"`);
    return s;
  }

  isReady(id: string): boolean {
    return this.status.get(id) === 'ready';
  }

  /** Ready to swap in: the model and, if it borrows clips, its clip library too. */
  isUsable(id: string): boolean {
    const from = this.spec(id).animationsFrom;
    return this.isReady(id) && (!from || this.isReady(from));
  }

  /** The parsed scene of a loaded asset (shared, never modify or add it to the scene), or null. */
  loadedScene(id: string): THREE.Object3D | null {
    const loaded = this.cache.get(id);
    return loaded ? (loaded.gltf.scene.getObjectByName(id) ?? loaded.gltf.scene) : null;
  }

  /** Load state of an asset (debug overlay, tests). */
  statusOf(id: string): 'idle' | 'loading' | 'ready' | 'failed' {
    return this.status.get(id) ?? 'failed';
  }

  /** The loaded clips of an asset (empty until it has loaded). */
  clipsOf(id: string): THREE.AnimationClip[] {
    return this.cache.get(id)?.gltf.animations ?? [];
  }

  /** Fetch + parse one asset (cached; concurrent calls share one request). Never rejects. */
  load(id: string): Promise<Loaded | null> {
    const spec = this.spec(id);
    const hit = this.cache.get(id);
    if (hit) return Promise.resolve(hit);
    const inFlight = this.pending.get(id);
    if (inFlight) return inFlight;
    if (!spec.url) return Promise.resolve(null);
    this.status.set(id, 'loading');
    const p = this.parse(spec.url, (loaded, total) => this.bytes.set(id, { loaded, total }))
      .then((gltf) => {
        const root = gltf.scene.getObjectByName(id) ?? gltf.scene;
        let skinned = false;
        root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned = true;
          m.castShadow = (spec.castShadow ?? true) && !spec.noShadow?.some((n) => n === m.name || n === (m.material as THREE.Material).name);
          m.receiveShadow = spec.receiveShadow ?? false;
        });
        const loaded: Loaded = { gltf, skinned };
        this.cache.set(id, loaded);
        this.status.set(id, 'ready');
        return loaded;
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        this.errors.set(id, msg);
        this.status.set(id, 'failed');
        console.warn(`[assets] "${id}" failed to load, using the procedural fallback:`, msg);
        return null;
      })
      .finally(() => this.pending.delete(id));
    this.pending.set(id, p);
    return p;
  }

  /**
   * Load several assets. onProgress gets 0..1 (by bytes where known, else by file count).
   * Resolves when every asset is ready or has fallen back; `timeoutMs` caps the wait so a slow
   * network never blocks the game (late models still finish loading in the background).
   */
  async preload(ids: string[] = [...this.specs.keys()], onProgress?: (fraction: number) => void, timeoutMs = 10000): Promise<void> {
    const todo = ids.filter((id) => this.specs.get(id)?.url);
    if (todo.length === 0) return onProgress?.(1);
    let done = 0;
    const report = () => {
      let frac = done / todo.length;
      const sized = todo.map((id) => this.bytes.get(id)).filter((b): b is { loaded: number; total: number } => !!b && b.total > 0);
      if (sized.length === todo.length) frac = sized.reduce((a, b) => a + b.loaded, 0) / sized.reduce((a, b) => a + b.total, 0);
      onProgress?.(Math.min(1, frac));
    };
    const all = Promise.all(
      todo.map((id) =>
        this.load(id).then(() => {
          done++;
          report();
        }),
      ),
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => (timer = setTimeout(resolve, timeoutMs)));
    await Promise.race([all, timeout]);
    clearTimeout(timer);
    onProgress?.(1);
  }

  /** A new, independent copy of the asset — the GLB if it has loaded, otherwise the fallback. */
  instance(id: string): AssetInstance {
    const spec = this.spec(id);
    const loaded = this.cache.get(id);
    let object: THREE.Object3D;
    let clips: THREE.AnimationClip[] = [];
    if (loaded) {
      const src = loaded.gltf.scene.getObjectByName(id) ?? loaded.gltf.scene;
      object = loaded.skinned ? cloneSkinned(src) : src.clone(true);
      object.position.set(0, 0, 0); // the root's pose belongs to the game, not the file
      object.quaternion.identity();
      object.scale.set(1, 1, 1);
      clips = spec.animationsFrom ? this.clipsOf(spec.animationsFrom) : loaded.gltf.animations;
    } else {
      object = spec.fallback();
    }
    object.userData.assetId = id;
    const mixer = clips.length ? new THREE.AnimationMixer(object) : null;
    const inst: AssetInstance = {
      object,
      fallback: !loaded,
      mixer,
      clips,
      play(name, loop = true) {
        const clip = clips.find((c) => c.name === name);
        if (!clip || !mixer) return false;
        const action = mixer.clipAction(clip);
        action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
        action.clampWhenFinished = !loop;
        action.reset().play();
        return true;
      },
    };
    if (spec.autoplay) inst.play(spec.autoplay);
    this.live.add(inst);
    return inst;
  }

  /** Advance every live instance's animations. */
  update(dt: number): void {
    for (const inst of this.live) inst.mixer?.update(dt);
  }

  /**
   * Forget an instance. Geometry/materials of GLB instances are shared with the cache, so they
   * are only freed by dispose(); fallback meshes are owned by the instance and freed now.
   */
  release(inst: AssetInstance): void {
    if (!this.live.delete(inst)) return;
    inst.mixer?.stopAllAction();
    if (inst.mixer) inst.mixer.uncacheRoot(inst.object);
    inst.object.removeFromParent();
    // a cloned character has its own skeleton, whose bone texture lives on the GPU and is nobody else's
    inst.object.traverse((o) => (o as THREE.SkinnedMesh).isSkinnedMesh && (o as THREE.SkinnedMesh).skeleton.dispose());
    if (inst.fallback) disposeObject(inst.object);
  }

  /** Free everything (GPU buffers, textures, cache). */
  dispose(): void {
    for (const inst of [...this.live]) this.release(inst);
    for (const { gltf } of this.cache.values()) disposeObject(gltf.scene);
    this.cache.clear();
    for (const id of this.specs.keys()) this.status.set(id, this.specs.get(id)!.url ? 'idle' : 'failed');
  }

  /** How many live instances exist (debug / tests). */
  get liveCount(): number {
    return this.live.size;
  }
}

/** Dispose geometries, materials and their textures under an object. */
export function disposeObject(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry?.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      if (!mat) continue;
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
      mat.dispose();
    }
  });
}
