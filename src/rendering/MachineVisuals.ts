import * as THREE from 'three';
import { TUNING } from '../config/tuning';
import type { ChunkDef } from '../maps/Endless';
import { SWEEP_RADIUS, beltState, beltTravel, beltTurnsIn, cannonState, hammerAngle, jetLine, jetOffset, type BeltDef, type CannonDef, type HammerDef } from '../maps/Machines';
import type { Simulation } from '../sim/Simulation';
import type { AssetManager, AssetSpec } from './AssetManager';
import type { Effects } from './Effects';
import { AMBER, CORAL, CREAM, decal, flat } from './ground';

/**
 * Draws the Endless machines: foam hammers, conveyor belts, water cannons. Visual only.
 *
 * Every pose comes from the shared hazard clock through src/maps/Machines.ts, the same functions the physics
 * uses, so what you see is what hits you, on every player's screen. Geometry and materials belong to the three
 * GLB kits (or to the procedural stand-ins below) and are shared by every machine; a chunk that streams out
 * frees only what was made for it (belt planes and their scrolling material, instance buffers).
 */
const M = TUNING.machines;
export const MACHINE_KITS = ['hammer', 'conveyor', 'water_cannon'] as const;

/** node name → kit, and its size in metres (x, y, z), checked against the GLBs in tests/unit/machines.test.ts */
export const MACHINE_NODES = {
  hammer_base: ['hammer', [1.27, 0.86, 1.27]],
  hammer_turret: ['hammer', [0.66, 0.47, 0.66]],
  hammer_arm: ['hammer', [3.7, 1.03, 1.61]],
  hammer_gantry: ['hammer', [8, 4.73, 1.8]],
  foam_barrier: ['hammer', [1.2, 1.1, 0.44]],
  belt_surface: ['conveyor', [1, 0, 1]],
  belt_roller: ['conveyor', [3.2, 0.23, 0.23]],
  belt_rail: ['conveyor', [0.31, 1, 1.1]],
  belt_sign: ['conveyor', [0.48, 2.49, 0.48]],
  belt_arrow: ['conveyor', [1.28, 0.84, 0.13]],
  belt_lamp: ['conveyor', [0.23, 0.2, 0.23]],
  hydrant_body: ['water_cannon', [0.81, 1.3, 1.05]],
  hydrant_nozzle: ['water_cannon', [0.87, 0.58, 0.58]],
  hydrant_valve: ['water_cannon', [0.2, 0.4, 0.4]],
  hydrant_needle: ['water_cannon', [0.05, 0.13, 0.03]],
  hydrant_lamp: ['water_cannon', [0.26, 0.22, 0.26]],
  water_jet: ['water_cannon', [1, 0.89, 0.91]],
  water_splash: ['water_cannon', [0.54, 1.12, 1.18]],
} as const satisfies Record<string, readonly [(typeof MACHINE_KITS)[number], readonly [number, number, number]]>;
export type MachineNode = keyof typeof MACHINE_NODES;

export function machineKitSpecs(urlOf: (id: string) => string | undefined): AssetSpec[] {
  const budget = { hammer: { triangles: 4800, kb: 70 }, conveyor: { triangles: 1000, kb: 45 }, water_cannon: { triangles: 3700, kb: 60 } };
  return MACHINE_KITS.map((id) => ({
    id,
    kind: 'kit' as const,
    url: urlOf(id),
    fallback: () => new THREE.Group(),
    size: [0, 0, 0] as [number, number, number],
    budget: budget[id],
    castShadow: false, // set per node below: small parts cast none
    receiveShadow: false,
  }));
}

const CASTS = new Set<MachineNode>(['hammer_base', 'hammer_arm', 'hammer_gantry', 'hydrant_body', 'foam_barrier', 'belt_rail']);
/** The mouth of the nozzle, m from the hydrant's axis. */
const MOUTH = 0.55;
const TILE = 1.1; // m of belt per picture of rubber
const ARROW_Y = 1.62;

interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  local: THREE.Matrix4;
}

/** One chunk's machines: the group to add to the scene and what moves in it. */
interface Built {
  group: THREE.Group;
  update(t: number, dt: number, sim: Simulation, fx: Effects | null, still: boolean): void;
  dispose(): void;
}

const std = (color: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });
export class MachineVisuals {
  private parts = new Map<MachineNode, Part[]>();
  private fromKit = false;
  private built = new Map<number, Built>();
  private standIns: { dispose(): void }[] = [];
  /** resources made here and shared by all machines: freed by dispose() */
  private own: { dispose(): void }[] = [];
  private canonical = new Map<string, THREE.Material>();
  private shared: {
    ring: THREE.BufferGeometry; ringArrows: THREE.BufferGeometry; strip: THREE.BufferGeometry; lane: THREE.BufferGeometry; unit: THREE.BufferGeometry; patch: THREE.BufferGeometry;
    paint: THREE.Material; warn: THREE.Material; wet: THREE.Material; lampOff: THREE.Material; count: THREE.Material;
  } | null = null;

  constructor(private assets: AssetManager | null) {}

  /** Every kit loaded: machines built from now on use the Blender models. */
  get ready(): boolean {
    return !!this.assets && MACHINE_KITS.every((id) => this.assets!.isReady(id));
  }
  /** True when the models arrived after some machines had been built with the stand-ins. */
  get stale(): boolean {
    return this.ready && !this.fromKit && this.parts.size > 0;
  }

  /** Counters for tests and the debug overlay. */
  get liveCount(): number {
    return this.built.size;
  }

  // ───────────────────────────── building blocks ─────────────────────────────

  partsOf(name: MachineNode): Part[] {
    if (this.ready !== this.fromKit) {
      this.parts.clear();
      this.fromKit = this.ready;
      for (const r of this.standIns.splice(0)) r.dispose(); // the renderer clears the course before it rebuilds
    }
    const hit = this.parts.get(name);
    if (hit) return hit;
    const out: Part[] = [];
    const node = this.fromKit ? this.assets!.loadedScene(MACHINE_NODES[name][0])?.getObjectByName(name) : null;
    if (node) {
      node.updateWorldMatrix(true, true);
      const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
      node.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        // the three files carry the same few materials: keep one of each
        const mat = m.material as THREE.Material;
        if (!this.canonical.has(mat.name)) this.canonical.set(mat.name, mat);
        out.push({ geometry: m.geometry, material: this.canonical.get(mat.name)!, local: new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld) });
      });
    } else out.push(...this.standIn(name));
    this.parts.set(name, out);
    return out;
  }

  /** Plain shapes with the same origins and sizes, for the moment before a model arrives or if one never does. */
  private standIn(name: MachineNode): Part[] {
    const made: { g: THREE.BufferGeometry; c: number; x?: number; y?: number; z?: number }[] = [];
    const H = M.hammer;
    const cyl = (r: number, h: number, n = 14) => new THREE.CylinderGeometry(r, r, h, n);
    switch (name) {
      case 'hammer_base': made.push({ g: new THREE.CylinderGeometry(0.38, H.hubRadius, 0.86, 18), c: 0x6a4fb0, y: 0.43 }); break;
      case 'hammer_turret': made.push({ g: cyl(0.33, 0.4), c: 0x2fa39a }); break;
      case 'hammer_arm':
        made.push({ g: cyl(H.handleRadius, H.reach - H.headRadius).rotateZ(Math.PI / 2), c: 0xffc93c, x: (H.reach - H.headRadius) / 2 }, { g: cyl(H.headRadius, H.headHalf * 2, 18).rotateX(Math.PI / 2), c: 0xff5f93, x: H.reach });
        break;
      case 'hammer_gantry':
        made.push({ g: new THREE.BoxGeometry(7.9, 0.34, 0.34), c: 0xffc93c, y: H.swing.pivotY }, { g: new THREE.BoxGeometry(0.4, 4.3, 0.5), c: 0x6a4fb0, x: -3.75, y: 2.15 }, { g: new THREE.BoxGeometry(0.4, 4.3, 0.5), c: 0x6a4fb0, x: 3.75, y: 2.15 });
        break;
      case 'foam_barrier': made.push({ g: new THREE.BoxGeometry(1.18, 1.1, 0.4), c: 0xffc93c, y: 0.55 }); break;
      case 'belt_surface': made.push({ g: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), c: 0x3b3e4a }); break;
      case 'belt_roller': made.push({ g: cyl(0.115, 3.2, 10).rotateZ(Math.PI / 2), c: 0xaeb6c2 }); break;
      case 'belt_rail': made.push({ g: new THREE.BoxGeometry(0.3, 1, 1.1), c: 0xffc93c, y: 0.5 }); break;
      case 'belt_sign': made.push({ g: cyl(0.05, 2.49, 8), c: 0xaeb6c2, y: 1.245 }); break;
      case 'belt_arrow': made.push({ g: new THREE.ConeGeometry(0.42, 1.2, 3).rotateZ(-Math.PI / 2).scale(1, 1, 0.15), c: 0xffc93c, z: 0.1 }); break;
      case 'belt_lamp': made.push({ g: new THREE.SphereGeometry(0.11, 10, 8), c: 0xffb02e, y: 2.58 }); break;
      case 'hydrant_body': made.push({ g: cyl(0.33, 0.85), c: 0xe0453a, y: 0.43 }); break;
      case 'hydrant_nozzle': made.push({ g: new THREE.CylinderGeometry(0.29, 0.16, 0.6, 14).rotateZ(-Math.PI / 2), c: 0xd9b44a, x: 0.32 }); break;
      case 'hydrant_valve': made.push({ g: new THREE.TorusGeometry(0.17, 0.03, 6, 14).rotateY(Math.PI / 2), c: 0x3f8fd8 }); break;
      case 'hydrant_needle': made.push({ g: new THREE.BoxGeometry(0.02, 0.12, 0.02), c: 0xe0453a, y: 0.03 }); break;
      case 'hydrant_lamp': made.push({ g: new THREE.SphereGeometry(0.13, 10, 8), c: 0xff4a3a, y: 1.32 }); break;
      case 'water_jet': made.push({ g: new THREE.CylinderGeometry(0.4, 0.17, 1, 12).rotateZ(-Math.PI / 2), c: 0x4ab4ee, x: 0.5 }); break;
      case 'water_splash': made.push({ g: new THREE.ConeGeometry(0.6, 0.5, 10).rotateZ(-Math.PI / 2), c: 0xa9e2fa, x: -0.2 }); break;
    }
    const lamp = name.endsWith('_lamp');
    return made.map(({ g, c, x = 0, y = 0, z = 0 }) => {
      const material = lamp ? new THREE.MeshBasicMaterial({ color: c }) : std(c);
      if (name === 'belt_surface') (material as THREE.MeshStandardMaterial).map = arrowTexture();
      this.standIns.push(g, material);
      return { geometry: g, material, local: new THREE.Matrix4().makeTranslation(x, y, z) };
    });
  }

  /** A node as a small group of meshes that share the kit's geometry and materials. */
  private node(name: MachineNode): THREE.Group {
    const g = new THREE.Group();
    g.name = name;
    for (const p of this.partsOf(name)) {
      const m = new THREE.Mesh(p.geometry, p.material);
      p.local.decompose(m.position, m.quaternion, m.scale);
      m.userData.sharedResources = true;
      m.castShadow = CASTS.has(name) && !p.material.name.includes('Sticker');
      m.name = name;
      g.add(m);
    }
    return g;
  }

  /** Many copies of a node in one draw call per material. */
  private many(name: MachineNode, at: THREE.Matrix4[]): THREE.InstancedMesh[] {
    return this.partsOf(name).map((p) => {
      const m = new THREE.InstancedMesh(p.geometry, p.material, at.length);
      m.name = name;
      m.userData.sharedResources = true;
      m.castShadow = CASTS.has(name);
      at.forEach((a, i) => m.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(a, p.local)));
      m.computeBoundingSphere();
      return m;
    });
  }

  /** 1, 2 or 3 as seven bars, with a dark edge: readable from the back of the chair, and no picture to download. */
  private digit(n: number): THREE.BufferGeometry {
    const hit = this.digits.get(n);
    if (hit) return hit;
    const [w, h, b] = [0.3, 0.55, 0.15]; // half width, height of a half, thickness
    const bars: Record<string, [number, number, number, number]> = {
      top: [0, h, w, b / 2], mid: [0, 0, w, b / 2], low: [0, -h, w, b / 2],
      ru: [w - b / 2, h / 2, b / 2, h / 2], rl: [w - b / 2, -h / 2, b / 2, h / 2], ll: [-w + b / 2, -h / 2, b / 2, h / 2],
      cu: [0, h / 2, b / 2, h / 2 + b / 2], cl: [0, -h / 2, b / 2, h / 2 + b / 2],
      half: [w * 0.4, 0, w * 0.6, b / 2], // a 3 with a full middle bar reads as an E in a mirror
    };
    const use = n === 1 ? ['cu', 'cl'] : n === 2 ? ['top', 'ru', 'mid', 'll', 'low'] : ['top', 'ru', 'half', 'rl', 'low'];
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const c = new THREE.Color();
    for (const [grow, z, hex] of [[0.07, 0, 0x2b1840], [0, 0.01, AMBER]] as const)
      for (const k of use) {
        const [x, y, hw, hh] = bars[k]!;
        const at = pos.length / 3;
        c.setHex(hex);
        for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          pos.push(x + sx * (hw + grow), y + sy * (hh + grow), z);
          col.push(c.r, c.g, c.b);
        }
        idx.push(at, at + 1, at + 2, at, at + 2, at + 3);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    this.digits.set(n, g);
    this.own.push(g);
    return g;
  }
  private digits = new Map<number, THREE.BufferGeometry>();

  private common() {
    if (this.shared) return this.shared;
    const R = SWEEP_RADIUS;
    const at = (r: number, a: number): [number, number] => [Math.cos(a) * r, -Math.sin(a) * r];
    const N = 44;
    const ring = decal(Array.from({ length: N }, (_, i) => {
      const [a, b] = [(i / N) * Math.PI * 2, ((i + 1) / N) * Math.PI * 2];
      return { p: [at(R - 0.17, a), at(R + 0.05, a), at(R + 0.05, b), at(R - 0.17, b)] as [number, number][], c: i % 2 ? CORAL : CREAM };
    }));
    // four fat arrows on the inside of the circle; they go round with the hammer, pointing the way it turns (+angle)
    const arrows: { p: [number, number][]; c: number }[] = [];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const r = R - 0.75;
      for (let k = 0; k < 4; k++) arrows.push({ p: [at(r - 0.13, a + k * 0.07), at(r + 0.13, a + k * 0.07), at(r + 0.13, a + (k + 1) * 0.07), at(r - 0.13, a + (k + 1) * 0.07)], c: CORAL });
      arrows.push({ p: [at(r - 0.36, a + 0.28), at(r + 0.36, a + 0.28), at(r, a + 0.48)], c: CORAL });
    }
    const S = M.hammer.swing;
    const X = Math.sin(S.amp) * S.length + 0.75;
    const strip: { p: [number, number][]; c: number }[] = [];
    const n = 18;
    for (let i = 0; i < n; i++) {
      const [a, b] = [-X + (2 * X * i) / n, -X + (2 * X * (i + 1)) / n];
      for (const s of [-1, 1]) strip.push({ p: [[a, s * 0.62], [b, s * 0.62], [b, s * 0.8], [a, s * 0.8]], c: (i + (s > 0 ? 1 : 0)) % 2 ? CORAL : CREAM });
    }
    for (const s of [-1, 1]) strip.push({ p: [[s * 0.5, -0.13], [s * 1.5, -0.13], [s * 1.5, 0.13], [s * 0.5, 0.13]], c: CORAL }, { p: [[s * 1.5, -0.36], [s * 2.1, 0], [s * 1.5, 0.36]], c: CORAL });
    // where a jet will land: dashed edges, one metre long, repeated by scale
    const lane: { p: [number, number][]; c: number }[] = [];
    for (let i = 0; i < 12; i++) for (const s of [-1, 1]) lane.push({ p: [[i / 12, s * 0.5], [(i + 0.6) / 12, s * 0.5], [(i + 0.6) / 12, s * 0.62], [i / 12, s * 0.62]], c: 0x3f8fd8 });
    // a wavy-edged puddle, one metre each way
    const rim = 40;
    const edge = (i: number): [number, number] => {
      const a = (i / rim) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const r = 0.5 * (0.93 + 0.07 * Math.sin(a * 7 + 1));
      return [Math.sign(c) * Math.abs(c) ** 0.55 * r, Math.sign(s) * Math.abs(s) ** 0.7 * r];
    };
    const patch = decal(Array.from({ length: rim }, (_, i) => ({ p: [[0, 0], edge(i), edge(i + 1)] as [number, number][], c: 0xffffff })));
    const unit = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0);
    this.shared = {
      ring, ringArrows: decal(arrows), strip: decal(strip), lane: decal(lane), unit, patch,
      paint: flat({ vertexColors: true, side: THREE.DoubleSide, opacity: 0.95 }),
      warn: flat({ color: AMBER, opacity: 0.55 }, -3),
      wet: flat({ color: 0x3d6f94, opacity: 0.38, side: THREE.DoubleSide }, -1),
      lampOff: std(0x5a4a4a, { roughness: 0.4 }),
      count: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false, fog: false }),
    };
    this.own.push(...Object.values(this.shared));
    return this.shared;
  }

  private onGround(geometry: THREE.BufferGeometry, material: THREE.Material, y = 0.03): THREE.Mesh {
    const m = new THREE.Mesh(geometry, material);
    m.position.y = y;
    m.renderOrder = 1;
    m.userData.sharedResources = true;
    return m;
  }

  // ───────────────────────────── chunks ─────────────────────────────

  /** Build the machines of a chunk (null when it has none). The caller adds the group to the scene. */
  build(c: ChunkDef): THREE.Group | null {
    this.release(c.index);
    const { hammers, belts, cannons } = c.machines;
    const barriers = c.boxes.filter((b) => b.kind === 'barrier');
    if (!hammers.length && !belts.length && !cannons.length && !barriers.length) return null;
    const group = new THREE.Group();
    group.name = `chunk ${c.index} machines`;
    const moving: Built['update'][] = [];
    const frees: (() => void)[] = [];
    for (const h of hammers) moving.push(this.hammer(group, h));
    for (const b of belts) moving.push(this.belt(group, b, belts, frees));
    for (const w of cannons) moving.push(this.cannon(group, w));
    if (barriers.length) {
      const at: THREE.Matrix4[] = [];
      for (const b of barriers) {
        const n = Math.max(1, Math.round((b.half[0] * 2) / 1.2));
        const w = (b.half[0] * 2) / n;
        for (let i = 0; i < n; i++) at.push(new THREE.Matrix4().makeTranslation(b.pos[0] - b.half[0] + (i + 0.5) * w, b.pos[1] - 0.55, b.pos[2]).scale(new THREE.Vector3(w / 1.2, 1, 1)));
      }
      group.add(...this.many('foam_barrier', at));
    }
    this.built.set(c.index, {
      group,
      update: (...a) => moving.forEach((f) => f(...a)),
      dispose: () => {
        group.removeFromParent();
        group.traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose());
        frees.forEach((f) => f());
      },
    });
    return group;
  }

  private hammer(group: THREE.Group, d: HammerDef): Built['update'] {
    const S = this.common();
    const H = M.hammer;
    if (d.type === 'swing') {
      const frame = this.node('hammer_gantry');
      frame.position.set(d.x, 0, d.z);
      const strip = this.onGround(S.strip, S.paint);
      strip.position.set(d.x, 0.03, d.z);
      const hang = new THREE.Group();
      hang.position.set(d.x, H.swing.pivotY, d.z);
      const arm = this.node('hammer_arm');
      arm.rotation.set(Math.PI / 2, 0, 0); // the head's faces look along the swing
      const down = new THREE.Group();
      down.rotation.z = -Math.PI / 2;
      down.add(arm);
      hang.add(down);
      group.add(frame, strip, hang);
      return (t, _dt, sim) => void (hang.rotation.z = hammerAngle(d, t, sim.machineScale));
    }
    const base = this.node('hammer_base');
    base.position.set(d.x, 0, d.z);
    const turn = new THREE.Group();
    turn.position.set(d.x, H.height, d.z);
    turn.add(this.node('hammer_turret'));
    for (let i = 0; i < d.heads; i++) {
      const arm = this.node('hammer_arm');
      arm.rotation.y = i * Math.PI;
      turn.add(arm);
    }
    const ring = this.onGround(S.ring, S.paint);
    ring.position.set(d.x, 0.03, d.z);
    const arrows = this.onGround(S.ringArrows, S.paint);
    arrows.position.set(d.x, 0.03, d.z);
    if (d.omega < 0) arrows.scale.z = -1; // mirrored: they point the other way round
    group.add(base, turn, ring, arrows);
    return (t, _dt, sim) => {
      const a = hammerAngle(d, t, sim.machineScale);
      turn.rotation.y = a;
      arrows.rotation.y = a;
    };
  }

  private belt(group: THREE.Group, d: BeltDef, all: BeltDef[], frees: (() => void)[]): Built['update'] {
    const S = this.common();
    const [w, l] = [d.x1 - d.x0, d.z0 - d.z1];
    const speed = Math.hypot(d.vx, d.vz);
    const [fx, fz] = [d.vx / speed, d.vz / speed];
    // our own plane, so the picture can run whichever way the belt does; the rubber itself is the kit's
    const g = new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2);
    const pos = g.attributes.position!;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const [x, z] = [pos.getX(i), pos.getZ(i)];
      uv.setXY(i, (x * -fz + z * fx) / 1.6 + 0.5, -(x * fx + z * fz) / TILE); // the arrow in the picture points to its top (v = 0)
    }
    const mat = this.partsOf('belt_surface')[0]!.material.clone() as THREE.MeshStandardMaterial;
    const map = mat.map ? mat.map.clone() : null; // shares the picture, has its own offset
    if (map) {
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.anisotropy = 4;
      map.needsUpdate = true;
      mat.map = map;
    }
    const top = new THREE.Mesh(g, mat);
    top.position.set((d.x0 + d.x1) / 2, 0.035, (d.z0 + d.z1) / 2);
    top.receiveShadow = true;
    top.userData.sharedResources = true; // freed below, not by the chunk
    frees.push(() => {
      g.dispose();
      map?.dispose();
      mat.dispose();
    });
    group.add(top);

    const rollers: THREE.Group[] = [];
    const n = Math.max(1, Math.round(w / 3.2));
    for (const z of [d.z0, d.z1])
      for (let i = 0; i < n; i++) {
        const r = this.node('belt_roller');
        r.position.set(d.x0 + (i + 0.5) * (w / n), 0, z);
        rollers.push(r);
        group.add(r);
      }
    if (d === all[0]) {
      const [x0, x1] = [Math.min(...all.map((b) => b.x0)), Math.max(...all.map((b) => b.x1))];
      const len = l + 0.5;
      const k = Math.round(len / TILE);
      const at: THREE.Matrix4[] = [];
      for (const s of [-1, 1])
        for (let i = 0; i < k; i++)
          at.push(new THREE.Matrix4().makeRotationY(s > 0 ? Math.PI : 0).setPosition(s < 0 ? x0 - 0.15 : x1 + 0.15, 0, d.z0 + 0.25 - (i + 0.5) * (len / k)).scale(new THREE.Vector3(1, 1, len / k / TILE)));
      group.add(...this.many('belt_rail', at));
    }
    // a sign on each side the belt reaches: the big arrow shows which way it carries you (up = on, down = back)
    const signs: { arrow: THREE.Group; lamp: THREE.Group; on: THREE.Material[] }[] = [];
    for (const s of [-1, 1]) {
      const edge = s < 0 ? d.x0 : d.x1;
      if (Math.abs(edge) < 1) continue; // the middle of a pair of belts
      const [post, arrow, lamp] = [this.node('belt_sign'), this.node('belt_arrow'), this.node('belt_lamp')];
      post.position.set(edge + s * 0.55, 0, d.z0 + 0.62);
      arrow.position.set(post.position.x, ARROW_Y, post.position.z);
      lamp.position.copy(post.position);
      signs.push({ arrow, lamp, on: lamp.children.map((m) => (m as THREE.Mesh).material as THREE.Material) });
      group.add(post, arrow, lamp);
    }
    // "3, 2, 1" at both far corners of a belt that is about to turn round: in view all the way, never in front of Grandma
    const count = d.reverse
      ? [1, 2, 3, 1, 2, 3].map((n, i) => {
          const m = new THREE.Mesh(this.digit(n), S.count);
          m.name = 'belt_countdown';
          m.position.set(i < 3 ? d.x0 - 0.75 : d.x1 + 0.75, 1.75, d.z1 + 0.3);
          m.visible = false;
          m.renderOrder = 4;
          m.userData.sharedResources = true;
          group.add(m);
          return m;
        })
      : [];
    const way = Math.atan2(-fz, fx);
    return (t, _dt, sim, _fx, still) => {
      const left = count.length ? beltTurnsIn(d, t, sim.beltScale) : 0;
      count.forEach((m, i) => {
        m.visible = left > 0 && Math.ceil(left) === (i % 3) + 1;
        const age = 1 - (left % 1);
        if (m.visible) m.scale.setScalar(still ? 1 : age < 0.18 ? 1.5 - (0.5 * age) / 0.18 : 1);
      });
      const s = beltState(d, t, sim.beltScale);
      const run = beltTravel(d, t, sim.beltScale);
      if (map) {
        const dir = s.k < 0 ? -1 : 1; // running backwards: turn the painted arrows round with it
        map.repeat.y = dir;
        map.offset.y = ((dir * run) / TILE) % 1;
      }
      for (const r of rollers) r.rotation.x = fz * (run / 0.115);
      const lit = s.warn > 0 && (still || Math.floor(t * 3.2) % 2 === 0);
      for (const g of signs) {
        g.arrow.rotation.z = way + ((1 - s.k) / 2) * Math.PI;
        g.lamp.children.forEach((m, i) => ((m as THREE.Mesh).material = lit ? g.on[i]! : S.lampOff));
      }
    };
  }

  private cannon(group: THREE.Group, d: CannonDef): Built['update'] {
    const S = this.common();
    const W = M.water;
    const facing = d.dir > 0 ? 0 : Math.PI;
    const body = new THREE.Group();
    body.position.set(d.x, 0, d.z);
    body.rotation.y = facing;
    const [nozzle, valve, needle, lamp] = [this.node('hydrant_nozzle'), this.node('hydrant_valve'), this.node('hydrant_needle'), this.node('hydrant_lamp')];
    nozzle.position.y = W.height;
    valve.position.set(-0.42, 0.42, 0);
    needle.position.set(-0.24, 1.1, 0.357);
    body.add(this.node('hydrant_body'), needle, valve, lamp, nozzle);

    const jet = new THREE.Group();
    const rope = this.node('water_jet');
    const splash = this.node('water_splash');
    // where it breaks on somebody: a second crown of water, bigger the squarer it hits
    const burst = this.node('water_splash');
    burst.visible = false;
    jet.add(rope, splash, burst);
    jet.position.set(d.x, W.height, d.z);
    group.add(body, jet);

    const lanes: THREE.Object3D[] = [];
    for (const a of d.sweep ? [-d.sweep, d.sweep] : [0]) {
      const lane = this.onGround(S.lane, S.paint);
      lane.position.set(d.x, 0.03, d.z);
      lane.rotation.y = d.dir > 0 ? a : Math.PI - a;
      lane.scale.set(W.reach + 0.4, 1, W.wetHalf * 1.5);
      lanes.push(lane);
      group.add(lane);
    }
    const warn = this.onGround(S.unit, S.warn, 0.032);
    warn.position.set(d.x, 0.032, d.z);
    const wet = this.onGround(S.patch, S.wet, 0.022);
    wet.position.set(d.x + d.dir * (W.reach / 2 + 0.4), 0.022, d.z);
    group.add(warn, wet);

    const on = lamp.children.map((m) => (m as THREE.Mesh).material as THREE.Material);
    const heading = (angle: number) => (d.dir > 0 ? angle : Math.PI - angle);
    let shown = 0;
    let drip = 0;
    return (t, dt, sim, fx, still) => {
      const s = cannonState(d, t, sim.machineScale);
      const yaw = heading(s.angle);
      nozzle.rotation.y = yaw - facing;
      const shake = s.phase === 'pressure' && !still ? s.k : 0;
      body.position.x = d.x + Math.sin(t * 47) * 0.018 * shake;
      body.scale.set(1 + 0.05 * shake, 1 + 0.03 * Math.sin(t * 21) * shake, 1 + 0.05 * shake); // swelling up
      const level = s.phase === 'pressure' ? s.k : s.phase === 'spray' ? 1 : s.phase === 'recovery' ? 1 - s.k : 0;
      needle.rotation.z = 2.2 - level * 4.1 + (still ? 0 : Math.sin(t * 31) * 0.08 * level);
      valve.rotation.x = -level * 9;
      const lit = s.phase === 'spray' || (s.phase === 'pressure' && (still || Math.floor(s.k * 5.5) % 2 === 0));
      lamp.children.forEach((m, i) => ((m as THREE.Mesh).material = lit ? on[i]! : S.lampOff));

      // the warning runs out along the ground while the pressure builds
      warn.visible = s.phase === 'pressure';
      warn.rotation.y = yaw;
      warn.scale.set(Math.max(0.01, s.k) * W.reach, 1, W.radius * 2);

      // the jet shoots out quickly and is cut off quickly
      const want = s.power;
      shown = want > shown ? Math.min(want, shown + dt * 6) : Math.max(want, shown - dt * 5);
      jet.visible = shown > 0.02;
      jet.rotation.y = yaw;
      const reach = Math.max(0.05, shown * W.reach);
      const pulse = still ? 1 : 1 + 0.07 * Math.sin(t * 26);
      rope.position.x = MOUTH;
      rope.scale.set(reach, pulse, pulse);
      rope.rotation.x = still ? 0 : t * 7;
      splash.position.x = MOUTH + reach;
      splash.scale.setScalar((still ? 1.2 : 1.15 + 0.2 * Math.sin(t * 19)) * shown);
      splash.rotation.x = still ? 0 : t * 5;
      const first = sim.impact.flair > 0 && jet.visible ? this.firstInJet(sim, d, s.angle, reach) : null;
      burst.visible = !!first;
      if (first) {
        burst.position.set(first.along - 0.25, first.up, 0);
        burst.scale.setScalar((still ? 1.7 : 1.65 + 0.3 * Math.sin(t * 23)) * Math.min(1.3, 0.7 + 0.3 * sim.impact.flair));
        burst.rotation.x = still ? 0 : -t * 8;
      }
      wet.visible = s.wet > 0.02;
      wet.scale.set(W.reach, 1, (W.wetHalf * 2 + W.reach * Math.tan(d.sweep)) * Math.min(1, s.wet * 1.6));

      if (!fx || !jet.visible || still) return;
      drip -= dt;
      if (drip > 0) return;
      drip = 0.07;
      const { dir } = jetLine(d, s.angle);
      const show = sim.impact.flair;
      const spray = (x: number, y: number, z: number, n: number) => (show ? fx.spray(x, y, z, dir.x, dir.z, Math.round(n * (1 + show))) : fx.splash(x, y, z, dir.x, dir.z, n));
      spray(d.x + dir.x * (MOUTH + reach), W.height, d.z + dir.z * (MOUTH + reach), 1);
      // …and off anybody standing in it
      if (first?.chair) spray(first.x, first.y, first.z, 3);
      for (const p of sim.players) {
        const q = p.track.p;
        const along = (q.x - d.x) * dir.x + (q.z - d.z) * dir.z;
        if (along > 0.5 && along < reach && Math.abs((q.x - d.x) * dir.z - (q.z - d.z) * dir.x) < W.radius + 0.35) spray(q.x, q.y + 0.4, q.z, 2);
      }
    };
  }

  /** Whoever the jet meets first (a carrier, or Grandma in her chair), measured along it. */
  private firstInJet(sim: Simulation, d: CannonDef, angle: number, reach: number): { along: number; up: number; x: number; y: number; z: number; chair: boolean } | null {
    const W = M.water;
    let best: ReturnType<MachineVisuals['firstInJet']> = null;
    const see = (p: { x: number; y: number; z: number }, up: number, r: number, chair: boolean) => {
      const o = jetOffset(d, angle, p.x, p.z);
      if (o.along < 0.5 || o.along > reach || o.aside > W.radius + r || (best && best.along <= o.along)) return;
      best = { along: o.along, up: p.y + up - W.height, x: p.x, y: p.y + up, z: p.z, chair };
    };
    for (const p of sim.players) see(p.track.p, 0.25, TUNING.player.radius, false);
    if (!sim.grandma.fallen) see(sim.chairTrack.p, 0.6, 0.35, true);
    return best;
  }

  /** Which way a jet is blowing at this spot right now, or null when it is dry here (from the clock: the same for everybody). */
  jetAt(sim: Simulation, p: { x: number; z: number }): { x: number; z: number } | null {
    const W = M.water;
    for (const d of sim.machines.cannons) {
      const s = cannonState(d, sim.moverTime, sim.machineScale);
      if (s.power <= 0) continue;
      const o = jetOffset(d, s.angle, p.x, p.z);
      if (o.along > 0.3 && o.along < W.reach && o.aside < W.radius + 0.45) return jetLine(d, s.angle).dir;
    }
    return null;
  }

  /** `t` is the hazard clock at the moment being drawn. */
  update(t: number, dt: number, sim: Simulation, fx: Effects | null, still: boolean): void {
    for (const b of this.built.values()) if (b.group.parent?.visible !== false) b.update(t, dt, sim, fx, still);
  }

  release(index: number): void {
    this.built.get(index)?.dispose();
    this.built.delete(index);
  }
  clear(): void {
    for (const i of [...this.built.keys()]) this.release(i);
  }
  dispose(): void {
    this.clear();
    for (const r of this.own) r.dispose();
    for (const r of this.standIns.splice(0)) r.dispose();
    this.own.length = 0;
    this.digits.clear();
    this.parts.clear();
    this.canonical.clear();
    this.shared = null;
  }
}

/** A plain chevron picture for the stand-in belt (the real one is in conveyor.glb). */
let chevron: THREE.DataTexture | null = null;
function arrowTexture(): THREE.DataTexture {
  if (chevron) return chevron;
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const v = y - 5 - Math.abs(x - n / 2) * 0.9; // row 0 is v = 0, where the arrow points
      const on = v > 0 && v < 9 && Math.abs(x - n / 2) < 11;
      data.set(on ? [255, 201, 60, 255] : [255, 255, 255, 255], (y * n + x) * 4);
    }
  chevron = new THREE.DataTexture(data, n, n);
  chevron.colorSpace = THREE.SRGBColorSpace;
  chevron.needsUpdate = true;
  return chevron;
}
