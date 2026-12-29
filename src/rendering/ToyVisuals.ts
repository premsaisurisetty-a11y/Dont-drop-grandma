import * as THREE from 'three';
import type { MoverDef } from '../maps/GrandmaHouse';
import type { ChunkDef } from '../maps/Endless';
import { moverPose } from '../maps/Movers';
import { isToy, toyArrives, toyHalf, type ToyZone } from '../maps/Toys';
import type { Simulation } from '../sim/Simulation';
import { AMBER, CORAL, CREAM, decal, flat, type Quad } from './ground';

/**
 * What goes with the toy truck and the beach balls of Endless: their lanes and the line to wait at, painted on the ground,
 * arrows that run ahead of each toy, and the leap over the team after a hit. Visual only: the hits are in
 * src/sim/ToyForces.ts, and every pose comes from the shared clock, so all players see the same.
 *
 * Three arrows, big and red: it is coming at you. One small yellow arrow: it is on its way out. The arrows move only
 * because the toy does, so there is nothing to switch off for reduced motion.
 */
const ARROWS = 3;
const LEAP = 0.95; // s
const HOP = 0.45;

interface Lane {
  group: THREE.Group;
  arrows: THREE.InstancedMesh;
  toys: MoverDef[];
  zone: ToyZone;
}
interface Leap {
  t: number;
  x: number | null;
  /** how high (m), and how long it takes */
  high: number;
  last: number;
  flip: boolean;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

/** Everything painted for one lane, centred on x = 0; z is relative to the line to wait at. */
export function laneQuads(zone: ToyZone, halfLength: number): Quad[] {
  const quads: Quad[] = [];
  const bar = (x0: number, x1: number, z: number, h: number, c: number) => quads.push({ p: [[x0, z - h], [x1, z - h], [x1, z + h], [x0, z + h]], c });
  const X = zone.amp + halfLength;
  const lanes = zone.lanes.map((z) => z - zone.line);
  const edge = zone.half + 0.36;
  // dashes along both sides of the lane(s)
  const n = Math.round(X / 0.55);
  for (const z of [Math.max(...lanes) + edge, Math.min(...lanes) - edge]) for (let i = -n; i < n; i++) if (i % 2 === 0) bar((i * X) / n, ((i + 1) * X) / n, z, 0.05, CREAM);
  for (const z of lanes) {
    if (zone.what === 'truck') for (const s of [-0.42, 0.42]) bar(-X, X, z + s, 0.055, 0x8d7159); // two tyre tracks
    else
      for (let x = -zone.amp; x <= zone.amp + 0.01; x += zone.amp / 6) {
        // where a ball bounces: a row of dots
        const r = 0.17;
        quads.push({ p: Array.from({ length: 10 }, (_, k): [number, number] => [x + r * Math.cos((k / 10) * Math.PI * 2), z + r * Math.sin((k / 10) * Math.PI * 2)]), c: 0xffffff });
      }
  }
  // the line to wait at: solid, in two colours
  for (let i = 0; i < 8; i++) bar(-2 + i * 0.5, -1.5 + i * 0.5, 0, 0.09, i % 2 ? CREAM : CORAL);
  return quads;
}

export class ToyVisuals {
  private lanes = new Map<number, Lane[]>();
  private leaps = new Map<string, Leap>();
  private shared: { arrow: THREE.BufferGeometry; paint: THREE.Material; red: THREE.Material } | null = null;
  private grounds = new Map<string, THREE.BufferGeometry>();

  /** For tests: arrows and marks of the loaded lanes. */
  get live(): Lane[] {
    return [...this.lanes.values()].flat();
  }

  private common() {
    if (!this.shared) {
      // a fat chevron pointing along +x
      const arrow = decal([
        { p: [[-0.22, -0.42], [0.02, -0.42], [0.3, 0], [0.06, 0]], c: 0xffffff },
        { p: [[0.06, 0], [0.3, 0], [0.02, 0.42], [-0.22, 0.42]], c: 0xffffff },
      ]);
      this.shared = { arrow, paint: flat({ vertexColors: true, side: THREE.DoubleSide, opacity: 0.7 }), red: flat({ side: THREE.DoubleSide, opacity: 0.92 }, -3) };
    }
    return this.shared;
  }

  build(c: ChunkDef): THREE.Group | null {
    this.release(c.index);
    if (!c.toys.length) return null;
    const S = this.common();
    const root = new THREE.Group();
    root.name = `chunk ${c.index} toys`;
    const list: Lane[] = [];
    for (const zone of c.toys) {
      const toys = c.movers.filter((m) => isToy(m) && m.name.startsWith(`${zone.name} `));
      let g = this.grounds.get(zone.what);
      if (!g) this.grounds.set(zone.what, (g = decal(laneQuads(zone, toyHalf(toys[0]!)[0]))));
      const paint = new THREE.Mesh(g, S.paint);
      paint.position.set(0, 0.026, zone.line);
      const arrows = new THREE.InstancedMesh(S.arrow, S.red, toys.length * ARROWS);
      arrows.frustumCulled = false;
      for (const o of [paint, arrows]) {
        o.renderOrder = 1;
        o.userData.sharedResources = true;
      }
      const group = new THREE.Group();
      group.add(paint, arrows);
      root.add(group);
      list.push({ group, arrows, toys, zone });
    }
    this.lanes.set(c.index, list);
    return root;
  }

  update(t: number, sim: Simulation): void {
    const team = sim.chairTrack.p;
    for (const lanes of this.lanes.values())
      for (const { group, arrows, toys, zone } of lanes) {
        const near = Math.abs(zone.line - team.z) < 34;
        group.visible = sim.toys.cues;
        arrows.visible = near;
        if (!near || !group.visible) continue;
        const pace = sim.toyPace[zone.what];
        toys.forEach((d, k) => {
          const { p, v } = moverPose(d, t, pace);
          const m = d.motion;
          const top = m.type === 'sweepX' ? m.amp * m.omega * pace : 1;
          const eta = toyArrives(d, t, pace, team.x);
          const inward = eta !== null;
          const soon = inward && eta < 1.4;
          const go = Math.abs(v.x) / top; // they fold up where it turns round, and open again the other way
          const dir = Math.sign(v.x) || 1;
          _q.setFromAxisAngle(UP, dir > 0 ? 0 : Math.PI);
          _c.setHex(soon ? CORAL : AMBER);
          for (let i = 0; i < ARROWS; i++) {
            const x = p.x + dir * (toyHalf(d)[0] + 0.45 + i * 0.62);
            const show = go > 0.15 && Math.abs(x) < zone.amp + toyHalf(d)[0] && (inward || i === 0);
            const size = show ? Math.min(1, go * 1.6) * (soon ? 1.15 : inward ? 0.95 : 0.7) : 0;
            _m.compose(_p.set(x, 0.045, p.z), _q, _s.set(size, 1, size));
            arrows.setMatrixAt(k * ARROWS + i, _m);
            arrows.setColorAt(k * ARROWS + i, _c);
          }
        });
        arrows.instanceMatrix.needsUpdate = true;
        if (arrows.instanceColor) arrows.instanceColor.needsUpdate = true;
      }
  }

  /** It has hit somebody: squashed for a moment, then up and over their heads. */
  leap(name: string, power: number, still: boolean): void {
    const big = power >= 0.5;
    this.leaps.set(name, { t: 0, x: null, high: big ? (still ? 1.7 : 2.1) : 0.45, last: big ? LEAP : HOP, flip: big && !still });
  }

  /** Puts a toy where it should be seen. `obj.position` still holds last frame's place; `real` is where it is now. */
  place(obj: THREE.Object3D, d: MoverDef, real: { x: number; y: number; z: number }, vx: number, dt: number, still: boolean): void {
    const dir = Math.sign(vx) || 1;
    const ball = d.toy === 'ball';
    const leap = this.leaps.get(d.name);
    let x = real.x;
    let y = real.y;
    let spin = 0;
    let squash = 0;
    if (leap) {
      leap.x ??= obj.position.x;
      leap.t += dt;
      const u = leap.t / leap.last;
      if (u >= 1) this.leaps.delete(d.name);
      else {
        const e = u * u * (3 - 2 * u);
        x = leap.x + (real.x - leap.x) * e;
        y += leap.high * Math.sin(Math.PI * Math.min(1, u * 1.02)) ** 0.75;
        if (leap.flip) spin = e * Math.PI * 2;
        if (!still) squash = Math.max(0, 1 - leap.t / 0.16) * 0.4 + Math.max(0, 1 - Math.abs(leap.last - leap.t) / 0.1) * 0.25;
      }
    } else if (ball && !still) y += Math.abs(Math.sin((x / 2.6) * Math.PI)) * 0.26; // light as air: it bounces along
    obj.position.set(x, y, real.z);
    obj.scale.set(1 - squash, 1 + squash * 0.7, 1 + squash * 0.3);
    if (ball) obj.rotation.set(0, 0, -x / 0.45 - dir * spin);
    else obj.rotation.set(0, dir > 0 ? 0 : Math.PI, -spin);
  }

  /** a new start: nothing is in the air */
  calmDown(): void {
    this.leaps.clear();
  }
  leaping(name: string): boolean {
    return this.leaps.has(name);
  }

  release(index: number): void {
    for (const l of this.lanes.get(index) ?? []) {
      l.group.removeFromParent();
      l.arrows.dispose();
    }
    this.lanes.delete(index);
    // lanes of one kind share their paint: it goes with the last of them
    const used = new Set(this.live.map((l) => l.zone.what as string));
    for (const [what, g] of this.grounds)
      if (!used.has(what)) {
        g.dispose();
        this.grounds.delete(what);
      }
    if (!this.lanes.size) this.shared?.arrow.dispose(); // three.js sends it to the graphics card again when it is next drawn
  }
  clear(): void {
    for (const i of [...this.lanes.keys()]) this.release(i);
    this.leaps.clear();
  }
  dispose(): void {
    this.clear();
    for (const g of this.grounds.values()) g.dispose();
    this.grounds.clear();
    if (this.shared) for (const r of Object.values(this.shared)) r.dispose();
    this.shared = null;
  }
}
