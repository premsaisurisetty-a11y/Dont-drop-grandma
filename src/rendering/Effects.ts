import * as THREE from 'three';

/**
 * Small cartoon particles: running dust, bumps, sweat, crumbs, confetti. Visual only; nothing here is
 * read by the simulation.
 *
 * Everything lives in two fixed pools (one draw call each, none while a pool is empty) backed by typed
 * arrays, so a busy moment costs no allocations and can never grow past the cap: when a pool is full
 * the oldest particle makes room. Particles shrink away instead of fading, so there is no blending.
 */
export const EFFECT_CAP = { full: 80, low: 30 } as const; // per pool

const DUST = [0xf3e3c3, 0xe6d2ab];
const SWEAT = [0x9fdcff, 0xcdeeff];
const CRUMB = [0xd99a4e, 0xb87333, 0x6b3f22];
const BUMP = [0xfff2c9, 0xffc93c, 0xf2644f];
const CONFETTI = [0xffc93c, 0xf2644f, 0x7b4fa3, 0xcdb4ea, 0x3fae6a, 0xfff7ea];

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();

/** One pool of identical shapes. */
class Pool {
  readonly mesh: THREE.InstancedMesh;
  /** live particles are always 0..count-1 */
  count = 0;
  cap: number = EFFECT_CAP.full;
  private next = 0;
  private readonly d: Float32Array; // px py pz vx vy vz size life max gravity drag spin

  constructor(geometry: THREE.BufferGeometry, private flat: boolean) {
    const n = EFFECT_CAP.full;
    this.d = new Float32Array(n * 12);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: flat ? THREE.DoubleSide : THREE.FrontSide, toneMapped: false });
    this.mesh = new THREE.InstancedMesh(geometry, mat, n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, _c.setHex(0xffffff)); // creates the colour buffer up front
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, gravity: number, drag: number, color: number): void {
    let i = this.count;
    if (i < this.cap) this.count++;
    else {
      this.next = (this.next + 1) % this.cap;
      i = this.next;
    }
    const d = this.d;
    const o = i * 12;
    d[o] = x; d[o + 1] = y; d[o + 2] = z;
    d[o + 3] = vx; d[o + 4] = vy; d[o + 5] = vz;
    d[o + 6] = size; d[o + 7] = life; d[o + 8] = life;
    d[o + 9] = gravity; d[o + 10] = drag; d[o + 11] = Math.random() * 6.28;
    this.mesh.setColorAt(i, _c.setHex(color));
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number): void {
    if (this.count > this.cap) this.count = this.cap;
    const d = this.d;
    for (let i = 0; i < this.count; i++) {
      const o = i * 12;
      d[o + 7]! -= dt;
      if (d[o + 7]! <= 0) {
        // the last live one takes this place
        const last = --this.count;
        if (last !== i) {
          d.copyWithin(o, last * 12, last * 12 + 12);
          this.mesh.getColorAt(last, _c);
          this.mesh.setColorAt(i, _c);
          this.mesh.instanceColor!.needsUpdate = true;
          i--;
        }
        continue;
      }
      const k = Math.max(0, 1 - d[o + 10]! * dt);
      d[o + 3]! *= k;
      d[o + 5]! *= k;
      d[o + 4] = d[o + 4]! * k - d[o + 9]! * dt;
      d[o]! += d[o + 3]! * dt;
      d[o + 1] = Math.max(0.03, d[o + 1]! + d[o + 4]! * dt);
      d[o + 2]! += d[o + 5]! * dt;
      const left = d[o + 7]! / d[o + 8]!;
      const s = d[o + 6]! * Math.min(1, left * (this.flat ? 5 : 1.7)) * Math.min(1, (1 - left) * 9 + 0.35);
      const spin = d[o + 11]! + (this.flat ? left * 14 : left * 3);
      _q.setFromEuler(_e.set(this.flat ? spin : 0, spin * 0.7, 0));
      _m.compose(_p.set(d[o]!, d[o + 1]!, d[o + 2]!), _q, _s.setScalar(s));
      this.mesh.setMatrixAt(i, _m);
    }
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    if (this.count) this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    this.count = 0;
  }
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = (list: number[]) => list[(Math.random() * list.length) | 0]!;

export class Effects {
  readonly root = new THREE.Group();
  readonly blobs = new Pool(new THREE.IcosahedronGeometry(1, 1), false);
  readonly flats = new Pool(new THREE.PlaneGeometry(1, 0.6), true);
  /** the gold ring that says "caught her" */
  readonly ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private ringT = 0;
  /** reduced motion: nothing flies about; the catch ring simply shows for a moment */
  still = false;
  private low = false;

  constructor() {
    this.root.name = 'effects';
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffc93c, transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.ring.visible = false;
    this.root.add(this.blobs.mesh, this.flats.mesh, this.ring);
  }

  setLow(low: boolean): void {
    this.low = low;
    this.blobs.cap = this.flats.cap = low ? EFFECT_CAP.low : EFFECT_CAP.full;
  }

  get active(): number {
    return this.blobs.count + this.flats.count;
  }

  private n(full: number): number {
    return this.still ? 0 : this.low ? Math.ceil(full * 0.4) : full;
  }

  /** a puff behind a running foot */
  dust(x: number, y: number, z: number, vx: number, vz: number): void {
    for (let i = this.n(2); i > 0; i--) this.blobs.add(x + rnd(-0.1, 0.1), y + 0.05, z + rnd(-0.1, 0.1), -vx * 0.12 + rnd(-0.3, 0.3), rnd(0.3, 0.7), -vz * 0.12 + rnd(-0.3, 0.3), rnd(0.05, 0.09), rnd(0.3, 0.5), 0.6, 2.5, pick(DUST));
  }

  /** something hit something; `force` 0..1 */
  impact(x: number, y: number, z: number, force: number): void {
    for (let i = this.n(Math.round(5 + 7 * force)); i > 0; i--) {
      const a = Math.random() * Math.PI * 2;
      const v = rnd(1.2, 2.6) * (0.6 + force);
      this.blobs.add(x, y, z, Math.cos(a) * v, rnd(0.8, 2.2), Math.sin(a) * v, rnd(0.04, 0.085), rnd(0.3, 0.55), 6, 2, pick(BUMP));
    }
  }

  /** a tired carrier: one drop off the forehead */
  sweat(x: number, y: number, z: number, side: number): void {
    if (this.n(1)) this.blobs.add(x + side * 0.16, y, z, side * rnd(0.5, 0.9), rnd(1, 1.5), rnd(-0.2, 0.2), 0.042, 0.55, 5.5, 0.5, pick(SWEAT));
  }

  cookie(x: number, y: number, z: number): void {
    for (let i = this.n(11); i > 0; i--) {
      const a = Math.random() * Math.PI * 2;
      this.blobs.add(x, y, z, Math.cos(a) * rnd(0.6, 1.8), rnd(1.4, 2.8), Math.sin(a) * rnd(0.6, 1.8), rnd(0.03, 0.065), rnd(0.35, 0.6), 7, 1, pick(CRUMB));
    }
  }

  /** confetti either side of a point, thrown up and out so it frames the team instead of covering them */
  confetti(x: number, y: number, z: number, amount: number): void {
    for (let i = this.n(amount); i > 0; i--) {
      const side = i % 2 ? 1 : -1;
      this.flats.add(x + side * rnd(1.1, 1.5), y, z + rnd(-0.6, 0.6), side * rnd(0.1, 1.3), rnd(3, 5.4), rnd(-1, 1), rnd(0.075, 0.13), rnd(1.1, 1.9), 4.6, 0.9, pick(CONFETTI));
    }
  }

  caught(x: number, z: number): void {
    this.ringT = 0.55;
    this.ring.position.set(x, 0.05, z);
    this.ring.visible = true;
  }

  update(dt: number): void {
    this.blobs.update(dt);
    this.flats.update(dt);
    if (this.ringT > 0) {
      this.ringT -= dt;
      const k = this.still ? 0.6 : 1 - Math.max(0, this.ringT) / 0.55;
      this.ring.scale.setScalar(1.1 + 1.7 * k);
      this.ring.material.opacity = this.still ? 0.85 : 1 - k * k;
      if (this.ringT <= 0) this.ring.visible = false;
    }
  }

  clear(): void {
    this.blobs.clear();
    this.flats.clear();
    this.ringT = 0;
    this.ring.visible = false;
  }
}
