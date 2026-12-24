import * as THREE from 'three';

/**
 * Visual-only side of the traffic: paint colours, wheel spin, suspension bob, rider lean and a soft
 * contact shadow. Nothing here touches the simulation; it reads the mover's velocity (which clients
 * get from the same deterministic mover clock as the host) and the definition's colour.
 */

export const VEHICLE_MODELS = ['car', 'lorry', 'bike'] as const;
export type VehicleModel = (typeof VEHICLE_MODELS)[number];
export function isVehicle(model: string): model is VehicleModel {
  return (VEHICLE_MODELS as readonly string[]).includes(model);
}

/** Collision half-extents (length along travel, height, width) — must match the maps. */
export const VEHICLE_BOX: Record<VehicleModel, [number, number, number]> = {
  car: [1.72, 0.63, 0.85],
  lorry: [2.6, 1.15, 1.05],
  bike: [0.95, 0.6, 0.35],
};

/** Wheel radius (m) of the Blender models: spin = distance / radius. */
export const WHEEL_RADIUS: Record<VehicleModel, number> = { car: 0.31, lorry: 0.43, bike: 0.29 };

/**
 * The vehicle paint palette: bright, saturated toy colours that stand out against dark asphalt,
 * grass and paving (no greys, blacks or grass greens). Map colours come from the seeded level data,
 * so every client picks the same entry.
 */
export const VEHICLE_PALETTE = {
  tomato: 0xe2533f,
  teal: 0x2fa39a,
  sunflower: 0xf0b23a,
  cobalt: 0x3f6fd8,
  grape: 0x9b5dc8,
  coral: 0xf08a6e,
  sky: 0x4fb6e8,
  cream: 0xf3ebdc,
} as const;
const PALETTE = Object.values(VEHICLE_PALETTE);

/** Map a level colour to the nearest palette colour; greys/blacks (poor contrast on asphalt) go to sky. */
export function vehiclePaint(hex: number): number {
  const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max < 90 || (max - min < 24 && max < 200)) return VEHICLE_PALETTE.sky; // too dark / grey for the road
  let best = PALETTE[0]!, bestD = Infinity;
  for (const p of PALETTE) {
    const d = (r - ((p >> 16) & 255)) ** 2 * 0.3 + (g - ((p >> 8) & 255)) ** 2 * 0.59 + (b - (p & 255)) ** 2 * 0.11;
    if (d < bestD) (bestD = d), (best = p);
  }
  return best;
}

/**
 * One paint material per (vehicle model, colour), cloned from that model's DDG_VehiclePaint: vehicles
 * of the same colour share it (no per-vehicle materials), and the cached GLB material is never touched.
 */
export class PaintCache {
  private mats = new Map<string, THREE.MeshStandardMaterial>();

  get(model: string, hex: number, base: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
    const key = `${model}:${hex}`;
    let m = this.mats.get(key);
    if (!m) {
      m = base.clone();
      m.color.setHex(hex);
      this.mats.set(key, m);
    }
    return m;
  }

  get size(): number {
    return this.mats.size;
  }

  dispose(): void {
    for (const m of this.mats.values()) m.dispose();
    this.mats.clear();
  }
}

/** Soft contact shadow under a vehicle: one shared texture, geometry and material for all of them. */
let blob: { geo: THREE.PlaneGeometry; mat: THREE.MeshBasicMaterial } | null = null;
export function makeContactShadow(model: VehicleModel): THREE.Mesh {
  if (!blob) {
    const n = 64;
    const data = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const dx = (x + 0.5) / n * 2 - 1, dy = (y + 0.5) / n * 2 - 1;
        const d = Math.min(1, Math.hypot(dx, dy));
        const a = Math.round(255 * Math.pow(1 - d, 1.6));
        data.set([0, 0, 0, a], (y * n + x) * 4);
      }
    const tex = new THREE.DataTexture(data, n, n);
    tex.needsUpdate = true;
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    blob = { geo, mat: new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }) };
  }
  const [hx, hy, hz] = VEHICLE_BOX[model];
  const m = new THREE.Mesh(blob.geo, blob.mat);
  m.name = 'contact_shadow';
  m.scale.set(hx * 2.3, 1, hz * 2.6);
  m.position.y = -hy + 0.025;
  m.renderOrder = 1;
  m.userData.shared = true;
  return m;
}

const BOB: Record<VehicleModel, number> = { car: 0.012, lorry: 0.016, bike: 0.007 };

/**
 * Animates one Blender vehicle: wheels roll with the real speed, the body bobs on its springs, the
 * rider leans forward and sways. Model nodes: `<id>_body`, `<id>_wheel_*`, `bike_rider`.
 */
export class VehicleAnimator {
  readonly wheels: THREE.Object3D[] = [];
  readonly body: THREE.Object3D | null;
  readonly rider: THREE.Object3D | null;
  readonly paint: THREE.MeshStandardMaterial | null;
  private bodyRestY: number;
  private riderRest = new THREE.Euler();
  /** distance travelled (m): drives wheel angle and road bumps */
  distance = 0;
  private t = 0;

  constructor(readonly root: THREE.Object3D, readonly model: VehicleModel, paintHex: number, cache: PaintCache, private seed = 0) {
    let paint: THREE.MeshStandardMaterial | null = null;
    root.traverse((o) => {
      if (o.name.includes('_wheel_')) this.wheels.push(o);
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const next = mats.map((m) => {
        if (m.name !== 'DDG_VehiclePaint') return m;
        paint = cache.get(model, paintHex, m as THREE.MeshStandardMaterial);
        return paint;
      });
      mesh.material = Array.isArray(mesh.material) ? next : next[0]!;
    });
    this.paint = paint;
    this.body = root.getObjectByName(`${model}_body`) ?? null;
    this.rider = root.getObjectByName('bike_rider') ?? null;
    this.bodyRestY = this.body?.position.y ?? 0;
    if (this.rider) this.riderRest.copy(this.rider.rotation);
  }

  /** speed in m/s along the vehicle's nose (the renderer turns the model to face its travel). */
  update(dt: number, speed: number): void {
    this.t += dt;
    this.distance += speed * dt;
    const angle = -this.distance / WHEEL_RADIUS[this.model]; // rolling forward along +X = negative turn about Z
    for (const w of this.wheels) w.rotation.z = angle;
    const moving = Math.min(1, speed / 3);
    if (this.body) {
      // springs: small bumps from the road (by distance) + a slow idle wobble
      const bump = Math.sin(this.distance * 2.3 + this.seed) * 0.6 + Math.sin(this.distance * 5.1 + this.seed * 2) * 0.4;
      this.body.position.y = this.bodyRestY + BOB[this.model] * (bump * moving + 0.3 * Math.sin(this.t * 3 + this.seed));
      this.body.rotation.z = 0.006 * moving * Math.sin(this.distance * 1.7 + this.seed);
    }
    if (this.rider) {
      // lean into the bars with speed, a little sway and bob
      this.rider.rotation.set(
        this.riderRest.x + 0.05 * Math.sin(this.t * 1.4 + this.seed),
        this.riderRest.y,
        this.riderRest.z - (0.04 + 0.12 * Math.min(1, speed / 9)),
      );
    }
  }

  dispose(): void {
    this.wheels.length = 0;
  }
}
