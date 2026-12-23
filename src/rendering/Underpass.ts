import * as THREE from 'three';
import type { ChunkDef } from '../maps/Endless';
import type { MoverDef, StaticBox } from '../maps/GrandmaHouse';
import { UNDERPASS_DEPTH, laneDip } from './VehicleVisuals';

/**
 * Main Road underpasses, drawn as real tunnel entrances (visual only; colliders are unchanged).
 *
 * Main Road vehicles dive UNDERPASS_DEPTH below the road at both ends of their lane, under the two
 * underpass portals. The ground and road surfaces are cut open under each portal and a ramp is drawn
 * along exactly that dive curve, between concrete side walls, down to a dark tunnel mouth. Vehicles
 * are posed on the ramp (laneRampPose), so they drive down into the tunnel and climb out of it
 * instead of rising through flat asphalt.
 */
export interface Trench {
  x0: number;
  x1: number;
  /** the open side (towards the road between the portals) and the tunnel side */
  zInner: number;
  zOuter: number;
}

/** Trenches of a chunk: one under each underpass roof, between the portal's walls. */
export function chunkTrenches(c: ChunkDef): { trench: Trench; lane: MoverDef | null }[] {
  const out: { trench: Trench; lane: MoverDef | null }[] = [];
  const lanes = c.movers.filter((m) => m.motion.type === 'lane');
  for (const b of c.boxes) {
    const tag = / underpass (top|bottom) roof$/.exec(b.name);
    if (!tag) continue;
    const wall = c.boxes.find((w) => w.name === b.name.replace(/roof$/, 'wall'));
    const x0 = wall ? wall.pos[0] + wall.half[0] : b.pos[0] - b.half[0];
    const x1 = b.pos[0] + b.half[0] - 0.25; // the kit portal's far wall stands at the roof edge
    const top = tag[1] === 'top';
    const zInner = top ? b.pos[2] - b.half[2] : b.pos[2] + b.half[2];
    const zOuter = top ? b.pos[2] + b.half[2] : b.pos[2] - b.half[2];
    const lane = lanes.find((m) => m.motion.type === 'lane' && Math.min(m.motion.zStart, m.motion.zEnd) - 4 < b.pos[2] && b.pos[2] < Math.max(m.motion.zStart, m.motion.zEnd) + 4) ?? null;
    out.push({ trench: { x0, x1, zInner, zOuter }, lane });
  }
  return out;
}

/** Flat ground boxes (grass, paving, road decals) with the trench openings cut out of their footprint. */
export function cutOpenings(b: StaticBox, holes: Trench[]): StaticBox[] {
  const flat = b.kind === 'grass' || ((b.kind === 'paving' || b.kind === 'decor') && b.half[1] <= 0.02 && b.pos[1] < 0.1);
  if (!flat) return [b];
  const [cx, cy, cz] = b.pos;
  const [hx, hy, hz] = b.half;
  let pieces: [number, number, number, number][] = [[cx - hx, cx + hx, cz - hz, cz + hz]];
  for (const h of holes) {
    const hz0 = Math.min(h.zInner, h.zOuter);
    const hz1 = Math.max(h.zInner, h.zOuter);
    const next: [number, number, number, number][] = [];
    for (const [x0, x1, z0, z1] of pieces) {
      if (h.x1 <= x0 || h.x0 >= x1 || hz1 <= z0 || hz0 >= z1) {
        next.push([x0, x1, z0, z1]);
        continue;
      }
      if (z0 < hz0) next.push([x0, x1, z0, hz0]);
      if (z1 > hz1) next.push([x0, x1, hz1, z1]);
      const a = Math.max(z0, hz0);
      const c = Math.min(z1, hz1);
      if (x0 < h.x0) next.push([x0, h.x0, a, c]);
      if (x1 > h.x1) next.push([h.x1, x1, a, c]);
    }
    pieces = next;
  }
  if (pieces.length === 1 && pieces[0]![1] - pieces[0]![0] === 2 * hx && pieces[0]![3] - pieces[0]![2] === 2 * hz) return [b];
  return pieces
    .filter(([x0, x1, z0, z1]) => x1 - x0 > 0.005 && z1 - z0 > 0.005)
    .map(([x0, x1, z0, z1], i) => ({ ...b, name: `${b.name} part ${i}`, pos: [(x0 + x1) / 2, cy, (z0 + z1) / 2] as [number, number, number], half: [(x1 - x0) / 2, hy, (z1 - z0) / 2] as [number, number, number] }));
}

const ROAD = new THREE.Color(0x3c4049);
const WALL = new THREE.Color(0x9a958b);
const DARK = new THREE.Color(0x08090c);
const _c = new THREE.Color();

/** The ramp, side walls and dark tunnel mouth of one trench (one draw call per material). */
export function buildTrench(t: Trench, lane: MoverDef | null, segments = 14): THREE.Group {
  const dip = (z: number) => (lane && lane.motion.type === 'lane' ? laneDip(lane.motion, z) : -UNDERPASS_DEPTH * ((z - t.zInner) / (t.zOuter - t.zInner)) ** 2);
  const shade = (base: THREE.Color, y: number) => _c.copy(base).lerp(DARK, Math.min(1, -y / (UNDERPASS_DEPTH + 0.4)) * 0.85);
  const floor: number[] = [];
  const floorCol: number[] = [];
  const walls: number[] = [];
  const wallCol: number[] = [];
  const quad = (out: number[], col: number[], a: number[], b: number[], c: number[], d: number[], ca: THREE.Color, cb: THREE.Color, cc: THREE.Color, cd: THREE.Color) => {
    out.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (const k of [ca, cb, cc, ca, cc, cd]) col.push(k.r, k.g, k.b);
  };
  for (let i = 0; i < segments; i++) {
    const za = t.zInner + ((t.zOuter - t.zInner) * i) / segments;
    const zb = t.zInner + ((t.zOuter - t.zInner) * (i + 1)) / segments;
    const ya = dip(za) + 0.015;
    const yb = dip(zb) + 0.015;
    const ca = shade(ROAD, ya).clone();
    const cb = shade(ROAD, yb).clone();
    quad(floor, floorCol, [t.x0, ya, za], [t.x1, ya, za], [t.x1, yb, zb], [t.x0, yb, zb], ca, ca, cb, cb);
    const wa = shade(WALL, ya).clone();
    const wb = shade(WALL, yb).clone();
    const w0 = shade(WALL, 0).clone();
    quad(walls, wallCol, [t.x0, ya, za], [t.x0, yb, zb], [t.x0, 0, zb], [t.x0, 0, za], wa, wb, w0, w0);
    quad(walls, wallCol, [t.x1, yb, zb], [t.x1, ya, za], [t.x1, 0, za], [t.x1, 0, zb], wb, wa, w0, w0);
  }
  const g = new THREE.Group();
  g.name = 'underpass trench';
  const mesh = (pos: number[], col: number[], rough: number) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, side: THREE.DoubleSide }));
    m.receiveShadow = true;
    return m;
  };
  g.add(mesh(floor, floorCol, 0.9), mesh(walls, wallCol, 0.95));
  // the tunnel carries on underground: a dark mouth at the outer end, from the ramp floor up to the ground
  const mouth = new THREE.Mesh(new THREE.PlaneGeometry(t.x1 - t.x0, UNDERPASS_DEPTH + 0.2), new THREE.MeshBasicMaterial({ color: DARK, side: THREE.DoubleSide }));
  mouth.position.set((t.x0 + t.x1) / 2, -(UNDERPASS_DEPTH + 0.2) / 2, t.zOuter);
  g.add(mouth);
  return g;
}
