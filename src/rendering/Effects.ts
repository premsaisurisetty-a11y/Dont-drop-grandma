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
/** water has a pool of its own, so a soaking never pushes out the dust or the confetti */
export const WATER_CAP = { full: 150, low: 40 } as const;

const DUST = [0xf3e3c3, 0xe6d2ab];
const SWEAT = [0x9fdcff, 0xcdeeff];
const WATER = [0x8fd6ff, 0xc9efff, 0xffffff, 0x58b8f0];
const STAR = [0xffc93c, 0xfff2c9, 0xf2644f];
const CRUMB = [0xd99a4e, 0xb87333, 0x6b3f22];
const BUMP = [0xfff2c9, 0xffc93c, 0xf2644f];
const CONFETTI = [0xffc93c, 0xf2644f, 0x7b4fa3, 0xcdb4ea, 0x3fae6a, 0xfff7ea];

const POW_TIME = 0.42;
const DIZZY = 4; // stars per head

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
  cap: number;
  private next = 0;
  private readonly d: Float32Array; // px py pz vx vy vz size life max gravity drag spin

  constructor(geometry: THREE.BufferGeometry, private flat: boolean, n: number = EFFECT_CAP.full) {
    this.cap = n;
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

/** A star with `points` rays, flat, facing +Z. */
function starGeometry(points: number, inner: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 ? inner : 1;
    s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  return new THREE.ShapeGeometry(s);
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = (list: number[]) => list[(Math.random() * list.length) | 0]!;

export class Effects {
  readonly root = new THREE.Group();
  readonly blobs = new Pool(new THREE.IcosahedronGeometry(1, 1), false);
  readonly flats = new Pool(new THREE.PlaneGeometry(1, 0.6), true);
  readonly water = new Pool(new THREE.IcosahedronGeometry(1, 1), false, WATER_CAP.full);
  /** the comic-book star that flashes where something soft hit something softer */
  readonly pows: { mesh: THREE.Group; t: number; size: number }[] = [];
  /** little stars going round the head of whoever has just been knocked silly: one draw call for everybody */
  readonly dizzy: THREE.InstancedMesh;
  private turn = 0;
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
    const front = (color: number) => new THREE.MeshBasicMaterial({ color, toneMapped: false, depthTest: false, transparent: true, side: THREE.DoubleSide });
    const spikes = starGeometry(9, 0.62);
    const [edge, fill, core] = [front(0x2b1840), front(0xf2644f), front(0xffc93c)];
    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      for (const [m, s, z] of [[edge, 1.16, 0], [fill, 1, 0.01], [core, 0.62, 0.02]] as const) {
        const mesh = new THREE.Mesh(spikes, m);
        mesh.scale.setScalar(s);
        mesh.position.z = z;
        mesh.renderOrder = 6 + z * 100;
        g.add(mesh);
      }
      g.visible = false;
      this.pows.push({ mesh: g, t: 0, size: 1 });
      this.root.add(g);
    }
    this.dizzy = new THREE.InstancedMesh(starGeometry(5, 0.45), new THREE.MeshBasicMaterial({ color: 0xffc93c, side: THREE.DoubleSide, toneMapped: false }), DIZZY * 4);
    this.dizzy.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dizzy.frustumCulled = false;
    this.dizzy.visible = false;
    this.root.add(this.blobs.mesh, this.flats.mesh, this.water.mesh, this.ring, this.dizzy);
  }

  setLow(low: boolean): void {
    this.low = low;
    this.blobs.cap = this.flats.cap = low ? EFFECT_CAP.low : EFFECT_CAP.full;
    this.water.cap = low ? WATER_CAP.low : WATER_CAP.full;
  }

  get active(): number {
    return this.blobs.count + this.flats.count + this.water.count;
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

  /** drops thrown up where water lands, mostly back and to the sides of the jet (dx, dz = its direction) */
  splash(x: number, y: number, z: number, dx: number, dz: number, amount: number): void {
    for (let i = this.n(amount); i > 0; i--)
      this.blobs.add(x + rnd(-0.15, 0.15), y + rnd(-0.1, 0.3), z + rnd(-0.15, 0.15), -dx * rnd(0.2, 1.4) - dz * rnd(-1.6, 1.6), rnd(0.8, 2.6), -dz * rnd(0.2, 1.4) + dx * rnd(-1.6, 1.6), rnd(0.035, 0.075), rnd(0.3, 0.5), 8, 0.8, pick(SWEAT));
  }

  /** BONK: a star that pops up and is gone, with a few sparks. `power` 0..1.6. With reduced motion the star just shows. */
  pow(x: number, y: number, z: number, power: number): void {
    const p = this.pows.reduce((a, b) => (a.t <= b.t ? a : b));
    p.t = POW_TIME;
    p.size = 0.46 + 0.3 * power;
    p.mesh.position.set(x, y, z);
    p.mesh.rotation.z = Math.random() * 0.6 - 0.3;
    for (let i = this.n(Math.round(5 + 6 * power)); i > 0; i--) {
      const a = (i / 8) * Math.PI * 2 + rnd(0, 0.6);
      const v = rnd(2, 3.6) * (0.7 + 0.5 * power);
      this.blobs.add(x, y, z, Math.cos(a) * v, Math.sin(a) * v * 0.7 + 1.2, rnd(-0.8, 0.8), rnd(0.045, 0.09), rnd(0.35, 0.6), 7, 1.6, pick(STAR));
    }
  }

  /** The moment a jet hits somebody: a crown of water, thrown back at the nozzle, up and to both sides. */
  soak(x: number, y: number, z: number, dx: number, dz: number, power: number): void {
    for (let i = this.n(Math.round(42 * power)); i > 0; i--) {
      const side = rnd(-1, 1);
      const back = rnd(0.2, 1.1);
      const v = rnd(1.8, 4.2) * (0.7 + 0.35 * power);
      this.water.add(x + rnd(-0.18, 0.18), y + rnd(-0.35, 0.45), z + rnd(-0.18, 0.18), (-dx * back - dz * side) * v, rnd(1.5, 5) * (0.75 + 0.25 * power), (-dz * back + dx * side) * v, rnd(0.07, 0.19), rnd(0.5, 0.95), 10, 0.7, pick(WATER));
    }
  }

  /** while the jet keeps hitting: a steady fan off the body and some of it carrying on behind */
  spray(x: number, y: number, z: number, dx: number, dz: number, amount: number): void {
    for (let i = this.n(amount); i > 0; i--) {
      const side = rnd(-1, 1);
      const on = Math.random() < 0.35 ? rnd(0.6, 1.6) : -rnd(0.1, 0.8);
      this.water.add(x + rnd(-0.2, 0.2), y + rnd(-0.3, 0.4), z + rnd(-0.2, 0.2), (dx * on - dz * side) * 2.4, rnd(0.8, 3.2), (dz * on + dx * side) * 2.4, rnd(0.06, 0.14), rnd(0.35, 0.7), 9, 0.8, pick(WATER));
    }
  }

  /** somebody wet: a drop now and then */
  drip(x: number, y: number, z: number): void {
    if (this.n(1)) this.water.add(x + rnd(-0.24, 0.24), y + rnd(-0.1, 0.3), z + rnd(-0.24, 0.24), rnd(-0.2, 0.2), 0, rnd(-0.2, 0.2), rnd(0.03, 0.05), rnd(0.4, 0.6), 7, 0.3, pick(WATER));
  }

  /** Stars round these heads (x, y, z of each) for as long as this keeps being called. */
  setDizzy(heads: readonly { x: number; y: number; z: number }[], dt: number): void {
    this.dizzy.visible = heads.length > 0;
    if (!heads.length) return;
    if (!this.still) this.turn += dt * 5;
    let k = 0;
    for (const h of heads.slice(0, 4))
      for (let i = 0; i < DIZZY; i++) {
        const a = this.turn + (i / DIZZY) * Math.PI * 2;
        _q.setFromEuler(_e.set(0, 0, a));
        this.dizzy.setMatrixAt(k++, _m.compose(_p.set(h.x + Math.cos(a) * 0.36, h.y + Math.sin(a * 2) * 0.05, h.z + Math.sin(a) * 0.36), _q, _s.setScalar(0.1)));
      }
    this.dizzy.count = k;
    this.dizzy.instanceMatrix.needsUpdate = true;
  }

  /** The stars are flat: turn them to whoever is looking. */
  face(camera: THREE.Quaternion): void {
    for (const p of this.pows) if (p.t > 0) p.mesh.quaternion.copy(camera);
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
    this.water.update(dt);
    for (const p of this.pows) {
      p.t = Math.max(0, p.t - dt);
      const age = POW_TIME - p.t;
      // out quickly, a moment to read it, away quickly
      const s = this.still ? 1 : age < 0.09 ? 0.3 + (0.95 * age) / 0.09 : age < 0.15 ? 1.25 - (0.25 * (age - 0.09)) / 0.06 : Math.min(1, p.t / 0.14);
      p.mesh.visible = p.t > 0;
      p.mesh.scale.setScalar(Math.max(0.01, p.size * s));
    }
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
    this.water.clear();
    for (const p of this.pows) (p.t = 0), (p.mesh.visible = false);
    this.dizzy.visible = false;
    this.ringT = 0;
    this.ring.visible = false;
  }
}
