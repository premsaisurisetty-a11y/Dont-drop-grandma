import * as THREE from 'three';

/**
 * PLACEHOLDER MODELS — built from primitives for the prototype.
 * Replace with original GLB assets from Blender in Phase 5 (see docs/ASSET_MANIFEST.md).
 */

const mat = (color: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0, flatShading: false, ...extra });

function mesh(geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}

export interface PlayerModel {
  root: THREE.Group;
  body: THREE.Group;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
}

export function makePlayer(color: number, radius: number, halfHeight: number): PlayerModel {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const skin = mat(color);
  body.add(mesh(new THREE.CapsuleGeometry(radius, halfHeight * 2, 6, 14), skin));
  // belly patch
  body.add(mesh(new THREE.SphereGeometry(radius * 0.72, 14, 10), mat(0xfff2df), 0, -0.1, -radius * 0.42));
  // googly eyes looking forward (-Z)
  const white = mat(0xffffff, { roughness: 0.3 });
  const black = mat(0x1b1b1b, { roughness: 0.2 });
  for (const s of [-1, 1]) {
    body.add(mesh(new THREE.SphereGeometry(0.11, 14, 10), white, s * 0.12, halfHeight * 0.75, -radius * 0.82));
    body.add(mesh(new THREE.SphereGeometry(0.05, 10, 8), black, s * 0.12, halfHeight * 0.75, -radius * 0.82 - 0.09));
  }
  // tuft of hair
  body.add(mesh(new THREE.ConeGeometry(0.08, 0.22, 8), mat(color, { roughness: 0.9 }), 0.05, halfHeight + radius + 0.05, 0));
  const arm = () => {
    const g = new THREE.Group();
    g.add(mesh(new THREE.CapsuleGeometry(0.07, 0.32, 4, 8), skin, 0, -0.18, 0));
    return g;
  };
  const armL = arm();
  const armR = arm();
  armL.position.set(-radius - 0.02, 0.15, 0);
  armR.position.set(radius + 0.02, 0.15, 0);
  body.add(armL, armR);
  return { root, body, armL, armR };
}

export function makeChair(): THREE.Group {
  const g = new THREE.Group();
  const wood = mat(0xa0632e, { roughness: 0.6 });
  const brass = mat(0xd9b44a, { metalness: 0.6, roughness: 0.35 });
  const cushion = mat(0xf27fa5, { roughness: 0.9 });
  for (const x of [-0.55, 0.55]) {
    const pole = mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.5, 10), wood, x, 0, 0);
    pole.rotation.x = Math.PI / 2;
    g.add(pole);
    // brass handle caps = carrying positions
    for (const z of [-1.2, 1.2]) g.add(mesh(new THREE.SphereGeometry(0.075, 12, 10), brass, x, 0, z));
  }
  g.add(mesh(new THREE.BoxGeometry(0.84, 0.12, 0.84), wood, 0, 0.04, 0.1));
  g.add(mesh(new THREE.BoxGeometry(0.78, 0.1, 0.78), cushion, 0, 0.14, 0.1));
  g.add(mesh(new THREE.BoxGeometry(0.84, 0.8, 0.1), wood, 0, 0.5, 0.5));
  g.add(mesh(new THREE.BoxGeometry(0.7, 0.6, 0.06), cushion, 0, 0.52, 0.43));
  // little crown decoration on the backrest
  for (const x of [-0.3, 0, 0.3]) g.add(mesh(new THREE.ConeGeometry(0.06, 0.16, 6), brass, x, 0.98, 0.5));
  for (const [x, z] of [
    [-0.36, -0.26],
    [0.36, -0.26],
    [-0.36, 0.46],
    [0.36, 0.46],
  ] as const)
    g.add(mesh(new THREE.BoxGeometry(0.08, 0.38, 0.08), wood, x, -0.2, z));
  // cross-bars from poles to seat
  for (const z of [-0.26, 0.46]) g.add(mesh(new THREE.BoxGeometry(1.1, 0.05, 0.05), wood, 0, 0, z));
  return g;
}

export interface GrandmaModel {
  root: THREE.Group;
  browL: THREE.Object3D;
  browR: THREE.Object3D;
  mouth: THREE.Mesh;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  head: THREE.Group;
  wig: THREE.Group;
  zzz: THREE.Mesh;
}

/** Grandma, origin at her seat contact point, facing -Z. */
export function makeGrandma(): GrandmaModel {
  const root = new THREE.Group();
  const skinM = mat(0xf5c8a8);
  const cardigan = mat(0x8a4fc9, { roughness: 0.95 });
  const floral = mat(0xff9fb8, { roughness: 0.95 });
  const grey = mat(0xd9d9de, { roughness: 1 });
  const dark = mat(0x2a1d1d);
  // skirt / lap
  root.add(mesh(new THREE.BoxGeometry(0.5, 0.16, 0.5), floral, 0, 0.08, -0.08));
  // shins + slippers dangling
  for (const s of [-1, 1]) {
    root.add(mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.3, 8), skinM, s * 0.12, -0.05, -0.36));
    root.add(mesh(new THREE.BoxGeometry(0.14, 0.08, 0.24), mat(0x52b8e8), s * 0.12, -0.22, -0.42));
    root.add(mesh(new THREE.SphereGeometry(0.05, 8, 6), mat(0xffffff), s * 0.12, -0.17, -0.53));
  }
  // torso
  root.add(mesh(new THREE.CylinderGeometry(0.2, 0.27, 0.5, 14), cardigan, 0, 0.42, 0.05));
  for (const y of [0.3, 0.42, 0.54]) root.add(mesh(new THREE.SphereGeometry(0.025, 8, 6), mat(0xffe066), 0, y, -0.2));
  // head
  const head = new THREE.Group();
  head.position.set(0, 0.86, 0.02);
  root.add(head);
  head.add(mesh(new THREE.SphereGeometry(0.22, 20, 16), skinM));
  const wig = new THREE.Group();
  head.add(wig);
  const hair = mesh(new THREE.SphereGeometry(0.235, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), grey, 0, 0.02, 0.02);
  wig.add(hair);
  wig.add(mesh(new THREE.SphereGeometry(0.12, 14, 10), grey, 0, 0.2, 0.14)); // bun
  // oversized glasses
  const frame = mat(0x4a2c8a, { roughness: 0.4 });
  const lens = new THREE.MeshStandardMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0.45, roughness: 0.1 });
  for (const s of [-1, 1]) {
    const ring = mesh(new THREE.TorusGeometry(0.085, 0.016, 8, 20), frame, s * 0.095, 0.02, -0.2);
    head.add(ring);
    head.add(mesh(new THREE.CircleGeometry(0.08, 16), lens, s * 0.095, 0.02, -0.205)).rotation.y = Math.PI;
    head.add(mesh(new THREE.SphereGeometry(0.025, 8, 6), dark, s * 0.095, 0.02, -0.215));
  }
  head.add(mesh(new THREE.BoxGeometry(0.04, 0.015, 0.015), frame, 0, 0.03, -0.205));
  const brow = () => mesh(new THREE.BoxGeometry(0.11, 0.025, 0.02), grey);
  const browL = brow();
  const browR = brow();
  browL.position.set(-0.095, 0.13, -0.2);
  browR.position.set(0.095, 0.13, -0.2);
  head.add(browL, browR);
  const mouth = mesh(new THREE.SphereGeometry(0.05, 12, 8), mat(0x8c2b3b), 0, -0.1, -0.19);
  mouth.scale.set(1, 0.4, 0.4);
  head.add(mouth);
  head.add(mesh(new THREE.SphereGeometry(0.035, 8, 6), mat(0xf0a58a), 0, -0.03, -0.22)); // nose
  for (const s of [-1, 1]) head.add(mesh(new THREE.SphereGeometry(0.04, 8, 6), mat(0xff9a9a), s * 0.15, -0.05, -0.15)); // cheeks
  // arms (pivot at shoulder)
  const arm = (s: number) => {
    const g = new THREE.Group();
    g.position.set(s * 0.25, 0.6, 0.03);
    g.add(mesh(new THREE.CapsuleGeometry(0.06, 0.3, 4, 8), cardigan, 0, -0.18, 0));
    g.add(mesh(new THREE.SphereGeometry(0.06, 8, 6), skinM, 0, -0.4, 0));
    root.add(g);
    return g;
  };
  const armL = arm(-1);
  const armR = arm(1);
  // handbag
  root.add(mesh(new THREE.BoxGeometry(0.2, 0.15, 0.08), mat(0xc0392b), 0.18, 0.2, -0.25));
  const zzz = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.012, 6, 12), mat(0xffffff));
  zzz.position.set(0.25, 1.2, 0);
  zzz.visible = false;
  root.add(zzz);
  root.traverse((o) => (o.castShadow = true));
  return { root, browL, browR, mouth, armL, armR, head, wig, zzz };
}

export function makeTruck(half: [number, number, number]): THREE.Group {
  const g = new THREE.Group();
  const [hx, hy, hz] = half;
  g.add(mesh(new THREE.BoxGeometry(hx * 2, hy * 1.2, hz * 2), mat(0xffcf3a), 0, -hy * 0.2, 0));
  g.add(mesh(new THREE.BoxGeometry(hx * 0.8, hy * 0.8, hz * 1.8), mat(0x3a8dde), hx * 0.4, hy * 0.6, 0));
  const wheelM = mat(0x222222);
  for (const x of [-hx * 0.6, hx * 0.6])
    for (const z of [-hz, hz]) {
      const w = mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.12, 14), wheelM, x, -hy + 0.2, z);
      w.rotation.x = Math.PI / 2;
      g.add(w);
    }
  // googly eyes so it reads as a toy
  for (const z of [-0.2, 0.2]) {
    g.add(mesh(new THREE.SphereGeometry(0.1, 10, 8), mat(0xffffff), hx * 0.81, hy * 0.75, z));
    g.add(mesh(new THREE.SphereGeometry(0.045, 8, 6), mat(0x111111), hx * 0.81 + 0.07, hy * 0.75, z));
  }
  return g;
}
