import * as THREE from 'three';
import { TUNING as T } from '../config/tuning';
import type { ChunkDef } from '../maps/Endless';
import { FERRY, TRAMP, ferryAt, type FerryDef, type SeesawDef, type TrampDef } from '../maps/Platforms';
import type { Simulation } from '../sim/Simulation';
import type { AssetManager, AssetSpec } from './AssetManager';
import { CORAL, CREAM, decal, flat } from './ground';

/**
 * Seesaws, trampolines, moving bridges and the duck pond (art/blender/platforms). Visual only: what a platform is doing is
 * read from `sim.platforms`, on the host and on guests alike, and drawn between two steps (or two snapshots) like everybody's
 * position, so feet and planks move together.
 */
const P = T.platforms;
export const PLATFORM_KITS = ['seesaw', 'trampoline', 'moving_bridge'] as const;

/** node name → kit, size (m), middle of its box, stand-in colour; the first three are checked against the GLBs in tests/unit/platforms.test.ts */
type V3 = readonly [number, number, number];
export const PLATFORM_NODES = {
  seesaw_plank: ['seesaw', [4.2, 0.44, 1], [0, 0.02, 0], 0xb9824d],
  seesaw_end: ['seesaw', [4.2, 0.44, 1.12], [0, 0.02, -0.53], 0xffc93c],
  seesaw_arrows: ['seesaw', [1.9, 0, 2.36], [0, 0.01, 0.07], 0xff8a2a],
  seesaw_stand: ['seesaw', [4.5, 0.73, 1.96], [0, -0.5, 0], 0x6a4fb0],
  seesaw_dial: ['seesaw', [1.24, 2.31, 0.52], [0, -0.6, 0], 0xfff3dc],
  seesaw_needle: ['seesaw', [0.16, 0.58, 0.09], [0, 0.21, 0.08], 0x2b2530],
  rocker_deck: ['seesaw', [4.8, 0.44, 6.2], [0, 0.02, 0], 0xb9824d],
  rocker_stand: ['seesaw', [3.96, 0.46, 5.4], [0, -0.4, 0], 0x6a4fb0],
  ramp: ['seesaw', [4.8, 0.51, 1], [0, -0.01, 0], 0xb9824d],
  tramp_frame: ['trampoline', [5.45, 1.97, 5.45], [0, -0.75, 0], 0xff5f93],
  tramp_bed: ['trampoline', [3.96, 1, 3.96], [0, -0.5, 0], 0x6a4fb0],
  tramp_lamp: ['trampoline', [0.26, 0.23, 0.26], [0, 0.17, 0], 0xffb02e],
  tramp_pad: ['trampoline', [5.2, 0.25, 4.8], [0, -0.11, 0], 0x2fa39a],
  duck: ['trampoline', [0.39, 0.46, 0.63], [0, 0.16, 0], 0xffc93c],
  bridge_deck: ['moving_bridge', [4.4, 0.36, 5], [0, -0.17, 0], 0xaeb6c2],
  bridge_rail: ['moving_bridge', [0.15, 1, 4.93], [0, 0.43, 0], 0xffc93c],
  bridge_wheel: ['moving_bridge', [0.26, 0.58, 0.58], [0, 0, 0], 0xe0453a],
  bridge_track: ['moving_bridge', [0.64, 1.33, 1], [0, -0.67, 0], 0x737c8a],
  bridge_post: ['moving_bridge', [0.54, 2.28, 0.44], [0, 1.14, 0], 0xe0453a],
  bridge_arm: ['moving_bridge', [4.59, 0.19, 0.13], [2.01, 0, 0.15], 0xe0453a],
  bridge_signal: ['moving_bridge', [0.36, 0.4, 0], [0, 2, 0.05], 0xffb02e],
  bridge_goal: ['moving_bridge', [1.34, 3.05, 0.48], [0.43, 1.52, 0], 0x2fa39a],
  bridge_mast: ['moving_bridge', [0.48, 4.35, 0.48], [0, 0.97, 0], 0x6a4fb0],
} as const satisfies Record<string, readonly [(typeof PLATFORM_KITS)[number], V3, V3, number]>;
export type PlatformNode = keyof typeof PLATFORM_NODES;

export function platformKitSpecs(urlOf: (id: string) => string | undefined): AssetSpec[] {
  const budget = { seesaw: { triangles: 4000, kb: 50 }, trampoline: { triangles: 5600, kb: 46 }, moving_bridge: { triangles: 2400, kb: 28 } };
  return PLATFORM_KITS.map((id) => ({
    id, kind: 'kit' as const, url: urlOf(id), fallback: () => new THREE.Group(), size: [0, 0, 0] as [number, number, number],
    budget: budget[id], castShadow: false, receiveShadow: false,
  }));
}

const CASTS = new Set<PlatformNode>(['seesaw_plank', 'seesaw_end', 'seesaw_dial', 'rocker_deck', 'tramp_frame', 'bridge_deck', 'bridge_rail', 'bridge_goal', 'bridge_mast', 'bridge_arm']);
const CATCHES = new Set<PlatformNode>(['seesaw_plank', 'seesaw_end', 'rocker_deck', 'ramp', 'tramp_bed', 'tramp_frame', 'tramp_pad', 'bridge_deck']);
export const WATER_Y = -0.66;
const TRACK_Y = -0.55;
const GO = 0x3ddc84;
const WAIT = 0xff5a3c;

interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  local: THREE.Matrix4;
}
interface Built {
  group: THREE.Group;
  update: (alpha: number, t: number, dt: number, sim: Simulation, still: boolean) => void;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
const toward = (from: number, to: number, dt: number, rate: number) => from + (to - from) * (1 - Math.exp(-dt * rate));

export class PlatformVisuals {
  private built = new Map<number, Built>();
  private parts = new Map<PlatformNode, Part[]>();
  private canonical = new Map<string, THREE.Material>();
  private standIns: { dispose(): void }[] = [];
  private fromKit = false;
  private shared: { water: THREE.Material; bank: THREE.Material; foam: THREE.BufferGeometry; paint: THREE.Material; lamp: THREE.MeshBasicMaterial; go: THREE.MeshBasicMaterial; wait: THREE.MeshBasicMaterial; unit: THREE.BufferGeometry; box: THREE.BufferGeometry } | null = null;

  constructor(private assets: AssetManager | null) {}

  private get ready(): boolean {
    return !!this.assets && PLATFORM_KITS.every((id) => this.assets!.isReady(id));
  }
  /** True when the models arrived after some platforms had been built with the stand-ins. */
  get stale(): boolean {
    return this.ready && !this.fromKit && this.parts.size > 0;
  }
  get liveCount(): number {
    return this.built.size;
  }

  // ───────────────────────────── parts ─────────────────────────────

  partsOf(name: PlatformNode): Part[] {
    if (this.ready !== this.fromKit) {
      this.parts.clear();
      this.fromKit = this.ready;
      for (const r of this.standIns.splice(0)) r.dispose();
    }
    const hit = this.parts.get(name);
    if (hit) return hit;
    const out: Part[] = [];
    const [kit, size, mid, color] = PLATFORM_NODES[name];
    const node = this.fromKit ? this.assets!.loadedScene(kit)?.getObjectByName(name) : null;
    if (node) {
      node.updateWorldMatrix(true, true);
      const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
      node.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mat = m.material as THREE.Material; // the three files carry the same material: keep one
        if (!this.canonical.has(mat.name)) this.canonical.set(mat.name, mat);
        out.push({ geometry: m.geometry, material: this.canonical.get(mat.name)!, local: new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld) });
      });
    } else {
      // a plain block of the same size in the same place, until the model is there or if it never comes
      const geometry = new THREE.BoxGeometry(...size.map((v) => Math.max(v, 0.01)) as [number, number, number]).translate(...(mid as [number, number, number]));
      const material = new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
      this.standIns.push(geometry, material);
      out.push({ geometry, material, local: new THREE.Matrix4() });
    }
    this.parts.set(name, out);
    return out;
  }

  private dress(o: THREE.Object3D, name: PlatformNode): void {
    o.name = name;
    o.castShadow = CASTS.has(name);
    o.receiveShadow = CATCHES.has(name);
    o.userData.sharedResources = true;
  }

  private one(name: PlatformNode, m = new THREE.Matrix4(), material?: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    m.decompose(g.position, g.quaternion, g.scale);
    for (const p of this.partsOf(name)) {
      const mesh = new THREE.Mesh(p.geometry, material ?? p.material);
      p.local.decompose(mesh.position, mesh.quaternion, mesh.scale);
      this.dress(mesh, name);
      g.add(mesh);
    }
    return g;
  }

  /** Many copies in one draw call. `set` moves one of them later. */
  private many(name: PlatformNode, places: THREE.Matrix4[], material?: THREE.Material): { group: THREE.Group; set: (i: number, m: THREE.Matrix4) => void; done: () => void; meshes: THREE.InstancedMesh[] } {
    const group = new THREE.Group();
    const parts = this.partsOf(name);
    const meshes = parts.map((p) => {
      const m = new THREE.InstancedMesh(p.geometry, material ?? p.material, places.length);
      this.dress(m, name);
      group.add(m);
      return m;
    });
    const set = (i: number, m: THREE.Matrix4) => meshes.forEach((x, k) => x.setMatrixAt(i, _m.multiplyMatrices(m, parts[k]!.local)));
    const done = () => meshes.forEach((x) => (x.instanceMatrix.needsUpdate = true));
    places.forEach((m, i) => set(i, m));
    meshes.forEach((x) => x.computeBoundingSphere());
    return { group, set, done, meshes };
  }

  private common() {
    if (this.shared) return this.shared;
    // foam where the water meets the bank: scallops, one metre
    const scallops = Array.from({ length: 4 }, (_, i) => ({ p: Array.from({ length: 8 }, (_, k): [number, number] => [(i + 0.5) / 4 + Math.cos((k / 7) * Math.PI) * 0.13, Math.sin((k / 7) * Math.PI) * 0.1]), c: 0xffffff }));
    this.shared = {
      water: new THREE.MeshStandardMaterial({ color: 0x4ab4ee, roughness: 0.18, metalness: 0.05, transparent: true, opacity: 0.9 }),
      bank: new THREE.MeshStandardMaterial({ color: 0xa9774a, roughness: 1, side: THREE.DoubleSide }),
      foam: decal(scallops),
      paint: flat({ vertexColors: true, side: THREE.DoubleSide, opacity: 0.75 }),
      lamp: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
      go: new THREE.MeshBasicMaterial({ color: GO, toneMapped: false, side: THREE.DoubleSide }),
      wait: new THREE.MeshBasicMaterial({ color: WAIT, toneMapped: false, side: THREE.DoubleSide }),
      unit: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      box: new THREE.PlaneGeometry(1, 1),
    };
    return this.shared;
  }

  // ───────────────────────────── chunks ─────────────────────────────

  build(c: ChunkDef): THREE.Group | null {
    this.release(c.index);
    const { defs, ponds } = c.platforms;
    if (!defs.length) return null;
    const group = new THREE.Group();
    group.name = `chunk ${c.index} platforms`;
    const updates: Built['update'][] = [];
    for (const pond of ponds) updates.push(this.pond(group, pond, c));
    for (const b of c.boxes) {
      if (b.kind !== 'machine') continue;
      const [hx, hy, hz] = b.half;
      const rx = b.rotX ?? 0;
      const top = [b.pos[1] + hy * Math.cos(rx), b.pos[2] + hy * Math.sin(rx)] as const;
      if (/ ramp (up|down)$/.test(b.name)) group.add(this.one('ramp', at(b.pos[0], top[0], top[1], rx, 0, 0, hx / 2.4, 1, hz * 2)));
      else if (b.name.endsWith('landing pad')) group.add(this.one('tramp_pad', at(b.pos[0], top[0], b.pos[2], 0, 0, 0, hx / 2.6, 1, hz / 2.4)));
    }
    defs.forEach((d, n) => {
      const id = c.index * 4 + n;
      updates.push(d.type === 'seesaw' ? this.seesaw(group, d, id) : d.type === 'tramp' ? this.tramp(group, d, id) : this.ferry(group, d, id));
    });
    this.built.set(c.index, { group, update: (...a) => updates.forEach((f) => f(...a)) });
    return group;
  }

  private pond(root: THREE.Group, pond: { z0: number; z1: number }, c: ChunkDef): Built['update'] {
    const S = this.common();
    const len = pond.z0 - pond.z1;
    const mid = (pond.z0 + pond.z1) / 2;
    const X = 9;
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, place: THREE.Matrix4) => {
      const o = new THREE.Mesh(g, m);
      place.decompose(o.position, o.quaternion, o.scale);
      o.userData.sharedResources = true;
      root.add(o);
      return o;
    };
    mesh(S.unit, S.water, at(0, WATER_Y, mid, 0, 0, 0, X * 2, 1, len)).receiveShadow = true;
    const depth = 1.3;
    const E = 0.015; // just in front of the cut ground, or the two flicker
    const walls = new THREE.InstancedMesh(S.box, S.bank, 4);
    walls.userData.sharedResources = true;
    [at(0, -depth / 2 - 0.02, pond.z0 - E, 0, 0, 0, X * 2, depth, 1), at(0, -depth / 2 - 0.02, pond.z1 + E, 0, 0, 0, X * 2, depth, 1), at(X - E, -depth / 2 - 0.02, mid, 0, Math.PI / 2, 0, len, depth, 1), at(E - X, -depth / 2 - 0.02, mid, 0, Math.PI / 2, 0, len, depth, 1)].forEach((m, i) => walls.setMatrixAt(i, m));
    walls.computeBoundingSphere();
    const n = Math.floor(X * 2);
    const foam = new THREE.InstancedMesh(S.foam, S.paint, n * 2);
    foam.userData.sharedResources = true;
    foam.renderOrder = 1;
    for (let i = 0; i < n; i++) {
      foam.setMatrixAt(i, at(-X + i, WATER_Y + 0.02, pond.z1 + 0.02));
      foam.setMatrixAt(n + i, at(-X + i + 1, WATER_Y + 0.02, pond.z0 - 0.02, 0, Math.PI, 0));
    }
    foam.computeBoundingSphere();
    root.add(walls, foam);
    // ducks keep to the sides, where nothing sails
    const spots = Array.from({ length: 4 }, (_, i) => {
      const h = Math.abs(Math.sin((c.index * 12.9 + i * 78.2) * 3.7)) % 1;
      const s = i % 2 ? 1 : -1;
      return { x: s * (6.7 + h * 1.4), z: pond.z0 - 0.7 - (len - 1.4) * ((i >> 1) * 0.5 + h * 0.45), turn: h * 6.28 };
    });
    const ducks = this.many('duck', spots.map((d) => at(d.x, WATER_Y, d.z, 0, d.turn)));
    root.add(ducks.group);
    return (_a, t, _dt, _sim, still) => {
      if (still) return;
      spots.forEach((d, i) => ducks.set(i, at(d.x + Math.sin(t * 0.4 + d.turn) * 0.25, WATER_Y + Math.sin(t * 1.7 + d.turn) * 0.03, d.z + Math.cos(t * 0.4 + d.turn) * 0.25, 0, d.turn + Math.sin(t * 0.5 + i) * 0.5, Math.sin(t * 1.7 + d.turn) * 0.07)));
      ducks.done();
    };
  }

  private seesaw(root: THREE.Group, d: SeesawDef, id: number): Built['update'] {
    const moving = new THREE.Group();
    moving.position.set(d.x, d.height, d.z);
    if (d.axis === 'pitch') {
      const reach = d.hz - 1;
      moving.add(
        this.one('seesaw_plank', at(0, 0, 0, 0, 0, 0, 1, 1, reach * 2)),
        this.many('seesaw_end', [at(0, 0, -reach), at(0, 0, reach, 0, Math.PI, 0)]).group,
        this.one('seesaw_arrows'),
      );
      root.add(this.one('seesaw_stand', at(d.x, d.height, d.z)));
    } else {
      moving.add(this.one('rocker_deck', at(0, 0, 0, 0, 0, 0, d.hx / 2.4, 1, d.hz / 3.1)));
      root.add(this.one('rocker_stand', at(d.x, d.height, d.z)));
    }
    root.add(moving);
    const dial = at(d.x + d.hx + 0.95, 1.75, d.z);
    const needle = this.one('seesaw_needle', dial);
    root.add(this.one('seesaw_dial', dial), needle);
    return (alpha, _t, _dt, sim) => {
      const r = sim.platforms.list.find((x) => x.id === id);
      if (!r) return;
      const a = r.prevA + (r.state.a - r.prevA) * alpha;
      if (d.axis === 'pitch') moving.rotation.x = a;
      else moving.rotation.z = a;
      needle.rotation.z = (a / d.max) * 1.15;
    };
  }

  private tramp(root: THREE.Group, d: TrampDef, id: number): Built['update'] {
    const k = d.hx / 2.4;
    root.add(this.one('tramp_frame', at(d.x, d.height, d.z, 0, 0, 0, k, 1, k)));
    // the arrow on the fabric points to where you will come down
    const aim = Math.atan2(-(d.to.x - d.x), -(d.to.z - d.z));
    const bed = this.one('tramp_bed', at(d.x, d.height - 0.004, d.z, 0, 0, 0, k, 0.05, k));
    root.add(bed);
    const lamps = this.many('tramp_lamp', [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([x, z]) => at(d.x + x! * 2.46 * k, d.height, d.z + z! * 2.46 * k)), this.common().lamp);
    root.add(lamps.group);
    if (Math.abs(aim) > 0.05) root.add(this.route(d));
    let lit = -1;
    return (alpha, _t, _dt, sim) => {
      const r = sim.platforms.list.find((x) => x.id === id);
      if (!r) return;
      const a = r.prevA + (r.state.a - r.prevA) * alpha;
      bed.scale.y = Math.max(0.03, a * P.tramp.sink);
      // four lamps come on one after the other: the last one is the throw
      const on = r.state.phase === TRAMP.charging ? 1 + Math.floor((r.state.t / d.charge) * 4) : r.state.phase === TRAMP.spent && sim.platforms.airborne ? 4 : 0;
      if (on === lit) return;
      lit = on;
      for (const m of lamps.meshes) {
        for (let i = 0; i < 4; i++) m.setColorAt(i, _c.setHex(i < on ? 0xffc23c : 0x6b4a2a));
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    };
  }

  /** Dots on the water from the angled trampoline to its landing mat. */
  private route(d: TrampDef): THREE.Mesh {
    const quads = [];
    for (let i = 1; i < 7; i++) {
      const u = 0.32 + (i / 7) * 0.36;
      const [x, z] = [d.x + (d.to.x - d.x) * u, d.z + (d.to.z - d.z) * u];
      quads.push({ p: Array.from({ length: 10 }, (_, k): [number, number] => [x + 0.16 * Math.cos((k / 10) * Math.PI * 2), z + 0.16 * Math.sin((k / 10) * Math.PI * 2)]), c: i % 2 ? CREAM : CORAL });
    }
    const m = new THREE.Mesh(decal(quads), this.common().paint);
    m.position.y = WATER_Y + 0.03;
    m.renderOrder = 2;
    m.userData.sharedMaterial = true;
    return m;
  }

  private ferry(root: THREE.Group, d: FerryDef, id: number): Built['update'] {
    const S = this.common();
    const F = P.ferry;
    const [a0, b0] = [d.stops[0]!, d.stops[d.stops.length - 1]!];
    const lift = d.stops.some((s) => s.y > a0.y + 0.3);
    const deck = new THREE.Group();
    deck.add(this.one('bridge_deck'), this.many('bridge_rail', [-1, 1].map((s) => at(s * (d.hx - 0.06), 0, 0))).group);
    root.add(deck);
    const wheels = lift ? null : this.many('bridge_wheel', [0, 1, 2, 3].map(() => new THREE.Matrix4()));
    if (wheels) deck.add(wheels.group);
    // rails to roll on, or columns to climb
    if (lift) root.add(this.many('bridge_mast', [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => at(a0.x + x! * (d.hx + 0.3), 0, a0.z + z! * 1.5))).group);
    else {
      const rails: THREE.Matrix4[] = [];
      for (let i = 0; i + 1 < d.stops.length; i++) {
        const [p, q] = [d.stops[i]!, d.stops[i + 1]!];
        if (Math.abs(p.z - q.z) > 0.1) for (let z = p.z + 2; z > q.z - 2.4; z -= 1) for (const s of [-1, 1]) rails.push(at(p.x + s * 1.6, TRACK_Y, z));
        else for (let x = Math.min(p.x, q.x) - 1.9; x < Math.max(p.x, q.x) + 2.4; x += 1) for (const s of [-1, 1]) rails.push(at(x, TRACK_Y, p.z + s * 1.9, 0, Math.PI / 2, 0));
      }
      root.add(this.many('bridge_track', rails).group);
    }
    // near bank: a crossing gate with a signal; the other gates rise out of the floor
    const post = [a0.x - d.hx - 0.2, 0, a0.z + d.hz + 0.15] as const;
    const arm = this.one('bridge_arm', at(post[0], F.gate, post[2]));
    const signal = new THREE.Group();
    signal.position.set(post[0], 2, post[2]);
    // an arrow when you may go, a bar when you may not: not only another colour
    const stop = new THREE.Mesh(S.box, S.wait);
    stop.scale.set(0.38, 0.11, 1);
    stop.position.z = 0.045;
    stop.userData.sharedResources = true;
    const lights = [stop, this.one('bridge_signal', at(0, -2, 0), S.go)];
    signal.add(...lights);
    root.add(this.one('bridge_post', at(...post)), arm, signal);
    const flags = [-1, 1].map((s) => at(b0.x + s * (d.hx + 0.55), b0.y - F.top, b0.z - d.hz - 0.5, 0, s < 0 ? Math.PI : 0));
    root.add(this.many('bridge_goal', flags).group);
    const bars = this.many('bridge_arm', [0, 1, 2].map(() => new THREE.Matrix4()));
    for (const m of bars.meshes) m.frustumCulled = false;
    root.add(bars.group);
    const open = { near: 1, far: 0 };
    let rolled = 0;
    let turn = 0;
    let last: { x: number; y: number; z: number } | null = null;
    return (alpha, _t, dt, sim, still) => {
      const r = sim.platforms.list.find((x) => x.id === id);
      if (!r) return;
      const p = ferryAt(d, r.prevA + (r.state.a - r.prevA) * alpha);
      deck.position.set(p.x, p.y, p.z);
      const rate = still ? 60 : 9;
      open.near = toward(open.near, r.state.phase === FERRY.boarding ? 1 : 0, dt, rate);
      open.far = toward(open.far, r.state.phase === FERRY.arrived ? 1 : 0, dt, rate);
      arm.rotation.z = open.near * 1.35;
      const go = r.state.phase === FERRY.boarding;
      lights[0]!.visible = !go;
      lights[1]!.visible = go;
      const bar = (i: number, x: number, y: number, z: number, o: number) => bars.set(i, at(x - d.hx + 0.05, y + F.gate - o * 0.62, z - 0.14, 0, 0, 0, 0.97, 1, 1));
      bar(0, p.x, p.y, p.z + d.hz - 0.06, open.near);
      bar(1, p.x, p.y, p.z - d.hz + 0.06, open.far);
      bar(2, b0.x, b0.y, b0.z - d.hz - 0.15, open.far);
      bars.done();
      if (wheels) {
        const [dx, dz] = last ? [p.x - last.x, p.z - last.z] : [0, 0];
        const sideways = Math.abs(dx) > Math.abs(dz) + 1e-5 ? 1 : Math.abs(dz) > 1e-5 ? 0 : turn > 0.5 ? 1 : 0;
        turn = toward(turn, sideways, dt, 7);
        rolled += (sideways ? -dx : dz) / 0.24;
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([x, z], i) => wheels.set(i, at(x! * 1.6, TRACK_Y + 0.24 - F.top, z! * 1.9, 0, (turn * Math.PI) / 2, 0).multiply(new THREE.Matrix4().makeRotationX(rolled))));
        wheels.done();
      }
      last = p;
    };
  }

  // ───────────────────────────── every frame ─────────────────────────────

  update(alpha: number, t: number, dt: number, sim: Simulation, still: boolean): void {
    for (const [i, b] of this.built) if (Math.abs(sim.chunks.get(i)!.z0 - 12 - sim.chairTrack.p.z) < 60) b.update(alpha, t, dt, sim, still);
  }

  release(index: number): void {
    const b = this.built.get(index);
    if (!b) return;
    this.built.delete(index);
    b.group.removeFromParent();
    b.group.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      else if (o.userData.sharedMaterial) (o as THREE.Mesh).geometry.dispose();
    });
  }
  clear(): void {
    for (const i of [...this.built.keys()]) this.release(i);
  }
  dispose(): void {
    this.clear();
    for (const r of this.standIns.splice(0)) r.dispose();
    for (const r of Object.values(this.shared ?? {})) r.dispose();
    this.parts.clear();
    this.shared = null;
  }
}
