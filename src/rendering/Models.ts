import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Original stylized characters and procedural props. Character geometry is
 * independent of the gameplay colliders and hand anchors.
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

const sphereGeometry = new THREE.SphereGeometry(1, 16, 12);

function oval(m: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number): THREE.Mesh {
  const o = mesh(sphereGeometry, m, x, y, z);
  o.scale.set(sx, sy, sz);
  return o;
}

/** Combine static character meshes by material without baking animated pivots. */
function batchCharacterParts(group: THREE.Group): void {
  const byMaterial = new Map<THREE.Material, THREE.Mesh[]>();
  for (const part of group.children) {
    if (!(part instanceof THREE.Mesh) || Array.isArray(part.material)) continue;
    const parts = byMaterial.get(part.material) ?? [];
    parts.push(part);
    byMaterial.set(part.material, parts);
  }
  for (const [material, parts] of byMaterial) {
    if (parts.length < 2) continue;
    const geometry = parts.map((part) => {
      part.updateMatrix();
      const copy = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
      return copy.applyMatrix4(part.matrix);
    });
    const merged = mergeGeometries(geometry);
    for (const part of geometry) part.dispose();
    if (!merged) continue;
    group.remove(...parts);
    group.add(mesh(merged, material));
  }
}

export interface CarrierArm {
  upper: THREE.Mesh;
  forearm: THREE.Mesh;
  hand: THREE.Mesh;
  shoulder: THREE.Vector3;
}

export interface PlayerModel {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  arms: [CarrierArm, CarrierArm];
  legs: [THREE.Group, THREE.Group];
}

const CARRIER_DESIGNS = [
  { skin: 0xb77553, hair: 0x35231d, eyes: 0x3e251d, pants: 0x23344e, shirt: 0xffead2, style: 'jacket' },
  { skin: 0xe5ad7d, hair: 0x69391f, eyes: 0x3b5a5b, pants: 0x213b64, shirt: 0xf1c05d, style: 'beanie' },
  { skin: 0x8b543e, hair: 0x251a24, eyes: 0x301d21, pants: 0x4b4432, shirt: 0xd5ead0, style: 'overalls' },
  { skin: 0xf3caa2, hair: 0x5b3628, eyes: 0x524536, pants: 0x514670, shirt: 0xffedbd, style: 'hoodie' },
] as const;

export function makePlayer(slot: number, color: number): PlayerModel {
  const design = CARRIER_DESIGNS[slot] ?? CARRIER_DESIGNS[0];
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const skin = mat(design.skin);
  const hair = mat(design.hair);
  const main = mat(color);
  const seam = mat(new THREE.Color(color).multiplyScalar(0.64).getHex());
  const shirt = mat(design.shirt);
  const pants = mat(design.pants);
  const sole = mat(0xe7d4b8);
  const white = mat(0xfff7e9);
  const iris = mat(design.eyes);
  const lips = mat(0x69382f);

  const torso = mesh(new THREE.LatheGeometry([
    new THREE.Vector2(0, -0.33), new THREE.Vector2(0.19, -0.31), new THREE.Vector2(0.23, -0.22),
    new THREE.Vector2(0.25, 0.03), new THREE.Vector2(0.255, 0.18), new THREE.Vector2(0.19, 0.27),
    new THREE.Vector2(0.09, 0.30), new THREE.Vector2(0, 0.30),
  ], 18), design.style === 'overalls' ? shirt : main);
  torso.scale.z = 0.69;
  body.add(torso, oval(pants, 0, -0.28, 0.01, 0.2, 0.14, 0.13));
  body.add(oval(skin, 0, 0.285, -0.015, 0.083, 0.13, 0.075));
  if (design.style === 'jacket') {
    body.add(oval(shirt, 0, 0.07, -0.161, 0.085, 0.2, 0.019));
    body.add(oval(seam, 0, -0.265, 0, 0.216, 0.05, 0.145));
    body.add(oval(shirt, 0, 0.085, 0.167, 0.104, 0.095, 0.016));
    body.add(oval(main, 0, 0.085, 0.178, 0.07, 0.062, 0.018));
  } else if (design.style === 'beanie') {
    body.add(oval(seam, 0, -0.08, 0.162, 0.15, 0.17, 0.053));
    body.add(oval(shirt, 0, -0.005, 0.202, 0.119, 0.022, 0.018));
    body.add(oval(shirt, -0.11, 0.13, -0.167, 0.041, 0.029, 0.02));
  } else if (design.style === 'overalls') {
    body.add(oval(main, 0, -0.142, -0.141, 0.19, 0.195, 0.065));
    body.add(oval(main, 0, -0.148, 0.13, 0.19, 0.182, 0.065));
    for (const x of [-0.132, 0.132]) {
      body.add(oval(seam, x, 0.115, -0.128, 0.026, 0.146, 0.04));
      body.add(oval(seam, x, 0.115, 0.122, 0.026, 0.147, 0.036));
      body.add(oval(sole, x, 0.028, -0.181, 0.023, 0.023, 0.014));
    }
  } else {
    body.add(oval(seam, 0, 0.2, 0.116, 0.19, 0.145, 0.115));
    body.add(oval(main, 0, 0.205, 0.157, 0.16, 0.096, 0.09));
    body.add(oval(seam, 0, -0.155, -0.16, 0.145, 0.073, 0.03));
    for (const x of [-0.06, 0.06]) body.add(oval(shirt, x, 0.133, -0.158, 0.012, 0.082, 0.018));
  }
  batchCharacterParts(body);

  const head = new THREE.Group();
  head.position.set(0, 0.47, -0.025);
  body.add(head);
  head.add(oval(skin, 0, 0.025, 0, 0.205, 0.223, 0.185));
  head.add(oval(skin, 0, -0.102, -0.064, 0.151, 0.097, 0.128));
  for (const s of [-1, 1]) {
    head.add(oval(skin, s * 0.201, 0.013, 0.005, 0.042, 0.065, 0.035));
    head.add(oval(white, s * 0.082, 0.028, -0.17, 0.047, 0.041, 0.022));
    head.add(oval(iris, s * 0.081, 0.027, -0.188, 0.022, 0.026, 0.012));
    head.add(oval(white, s * 0.081 - 0.008, 0.036, -0.198, 0.007, 0.007, 0.005));
    const brow = oval(hair, s * 0.082, 0.091, -0.169, 0.045, 0.012, 0.014);
    brow.rotation.z = s * -0.14;
    head.add(brow);
  }
  head.add(oval(skin, 0, -0.029, -0.185, 0.039, 0.042, 0.043));
  head.add(oval(lips, 0, -0.091, -0.181, 0.047, 0.015, 0.016));
  if (design.style === 'beanie') {
    head.add(oval(hair, 0, 0.12, 0.045, 0.202, 0.155, 0.152));
    head.add(oval(main, 0, 0.183, 0.018, 0.221, 0.135, 0.193));
    const rib = mesh(new THREE.TorusGeometry(0.196, 0.025, 6, 24), seam, 0, 0.146, 0.014);
    rib.rotation.x = Math.PI / 2;
    rib.scale.y = 0.87;
    head.add(rib, oval(shirt, 0.105, 0.165, -0.165, 0.039, 0.035, 0.023));
  } else if (design.style === 'overalls') {
    head.add(oval(hair, 0, 0.142, 0.052, 0.218, 0.166, 0.176));
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      head.add(oval(hair, Math.cos(angle) * 0.142, 0.21, Math.sin(angle) * 0.13, 0.081, 0.083, 0.087));
    }
  } else if (design.style === 'hoodie') {
    head.add(oval(hair, 0, 0.131, 0.062, 0.211, 0.148, 0.179));
    for (const s of [-1, 1]) {
      head.add(oval(hair, s * 0.176, 0.228, 0.074, 0.104, 0.116, 0.109));
      head.add(oval(main, s * 0.157, 0.189, 0.02, 0.045, 0.028, 0.039));
    }
    const fringe = oval(hair, -0.047, 0.164, -0.126, 0.15, 0.047, 0.079);
    fringe.rotation.z = -0.2;
    head.add(fringe);
  } else {
    head.add(oval(hair, 0, 0.128, 0.063, 0.208, 0.168, 0.159));
    const quiff = oval(hair, -0.051, 0.2, -0.101, 0.169, 0.102, 0.117);
    quiff.rotation.z = -0.29;
    head.add(quiff);
    head.add(oval(hair, 0.115, 0.172, -0.089, 0.077, 0.053, 0.08));
  }
  batchCharacterParts(head);

  const arm = (side: number): CarrierArm => {
    const upper = mesh(new THREE.CylinderGeometry(0.066, 0.079, 1, 10), design.style === 'jacket' || design.style === 'overalls' ? shirt : main);
    const forearm = mesh(new THREE.CylinderGeometry(0.042, 0.058, 1, 10), skin);
    const hand = oval(skin, 0, 0, 0, 0.051, 0.062, 0.048);
    body.add(upper, forearm, hand);
    return { upper, forearm, hand, shoulder: new THREE.Vector3(side * 0.225, 0.185, 0) };
  };
  const leg = (side: number): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.106, -0.275, 0.025);
    pivot.add(oval(pants, 0, -0.194, 0, 0.094, 0.245, 0.10));
    pivot.add(oval(seam, 0, -0.409, -0.031, 0.105, 0.071, 0.156));
    pivot.add(oval(sole, 0, -0.459, -0.035, 0.108, 0.032, 0.159));
    pivot.add(oval(shirt, 0, -0.366, -0.103, 0.072, 0.028, 0.058));
    body.add(pivot);
    return pivot;
  };
  return { root, body, head, arms: [arm(-1), arm(1)], legs: [leg(-1), leg(1)] };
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
  eyes: THREE.Group;
  zzz: THREE.Mesh;
  slipper: THREE.Group;
}

function grandmaSlipper(): THREE.Group {
  const slipper = new THREE.Group();
  slipper.add(oval(mat(0x256c71), 0, -0.023, 0.003, 0.086, 0.026, 0.145));
  slipper.add(oval(mat(0x63bebb), 0, 0.009, -0.015, 0.082, 0.055, 0.127));
  slipper.add(oval(mat(0xffefdb), 0, 0.067, -0.077, 0.035, 0.031, 0.036));
  return slipper;
}

/** Grandma, origin at her seat contact point, facing -Z. */
export function makeGrandma(): GrandmaModel {
  const root = new THREE.Group();
  const skinM = mat(0xd99b74);
  const cheekM = mat(0xc9776a);
  const cardigan = mat(0x74488b);
  const knit = mat(0x9769a6);
  const floral = mat(0xd05f7a);
  const ivory = mat(0xffe6c7);
  const brass = mat(0xf6bb57);
  const grey = mat(0xd4c7cc);
  const dark = mat(0x3a292b);
  root.add(oval(floral, 0, 0.083, -0.102, 0.288, 0.151, 0.32));
  for (const s of [-1, 1]) {
    root.add(oval(ivory, s * 0.127, -0.083, -0.348, 0.066, 0.149, 0.065));
    const shoe = grandmaSlipper();
    shoe.position.set(s * 0.126, -0.219, -0.427);
    root.add(shoe);
  }
  for (const [x, y, z] of [[-0.12, 0.194, -0.23], [0.095, 0.211, -0.171], [0.145, 0.151, -0.315], [-0.065, 0.116, -0.411]] as const) {
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      root.add(oval(ivory, x + Math.cos(a) * 0.023, y, z + Math.sin(a) * 0.023, 0.019, 0.009, 0.019));
    }
    root.add(oval(brass, x, y + 0.008, z, 0.014, 0.011, 0.014));
  }
  root.add(oval(cardigan, 0, 0.386, 0.035, 0.266, 0.304, 0.205));
  root.add(oval(knit, 0, 0.236, -0.007, 0.241, 0.064, 0.183));
  root.add(oval(ivory, 0, 0.555, -0.13, 0.119, 0.119, 0.029));
  for (const s of [-1, 1]) {
    const lapel = oval(knit, s * 0.084, 0.54, -0.15, 0.034, 0.13, 0.025);
    lapel.rotation.z = s * -0.34;
    root.add(lapel);
  }
  for (const y of [0.287, 0.365, 0.443]) root.add(oval(brass, 0, y, -0.171, 0.022, 0.022, 0.013));
  root.add(oval(skinM, 0, 0.674, 0.015, 0.091, 0.13, 0.087));
  root.add(oval(mat(0x8a4351), 0.195, 0.197, -0.206, 0.084, 0.063, 0.102));
  batchCharacterParts(root);

  const head = new THREE.Group();
  head.position.set(0, 0.873, -0.013);
  root.add(head);
  head.add(oval(skinM, 0, 0.018, 0.002, 0.223, 0.234, 0.207));
  head.add(oval(skinM, 0, -0.126, -0.065, 0.168, 0.104, 0.153));
  head.add(oval(skinM, 0, -0.027, -0.206, 0.047, 0.052, 0.057));
  const frame = mat(0x51365a, { roughness: 0.43 });
  const eyes = new THREE.Group();
  eyes.position.y = 0.027;
  for (const s of [-1, 1]) {
    head.add(oval(skinM, s * 0.216, -0.016, 0, 0.04, 0.072, 0.04));
    head.add(oval(cheekM, s * 0.138, -0.06, -0.172, 0.056, 0.042, 0.023));
    head.add(oval(brass, s * 0.227, -0.062, -0.024, 0.025, 0.026, 0.025));
    const ring = mesh(new THREE.TorusGeometry(0.081, 0.014, 8, 24), frame, s * 0.099, 0.028, -0.208);
    ring.scale.set(1.05, 0.83, 1);
    head.add(ring, oval(frame, s * 0.187, 0.043, -0.114, 0.017, 0.014, 0.089));
    eyes.add(oval(ivory, s * 0.096, 0, -0.188, 0.048, 0.039, 0.024));
    eyes.add(oval(dark, s * 0.087, 0, -0.212, 0.023, 0.027, 0.011));
    eyes.add(oval(ivory, s * 0.086 - 0.007, 0.01, -0.221, 0.008, 0.008, 0.005));
    const crease = oval(cheekM, s * 0.072, -0.096, -0.208, 0.009, 0.032, 0.011);
    crease.rotation.z = s * 0.54;
    head.add(crease);
  }
  head.add(oval(frame, 0, 0.038, -0.218, 0.033, 0.013, 0.015));
  batchCharacterParts(head);
  batchCharacterParts(eyes);
  const wig = makeLooseWig();
  const browL = oval(grey, -0.095, 0.13, -0.184, 0.055, 0.017, 0.024);
  const browR = oval(grey, 0.095, 0.13, -0.184, 0.055, 0.017, 0.024);
  const mouth = mesh(new THREE.SphereGeometry(0.047, 12, 8), mat(0x733943), 0, -0.118, -0.204);
  mouth.scale.set(1, 0.4, 0.32);
  head.add(wig, eyes, browL, browR, mouth);

  const arm = (s: number) => {
    const g = new THREE.Group();
    g.position.set(s * 0.242, 0.575, 0.016);
    const sleeve = oval(cardigan, s * 0.028, -0.151, 0, 0.078, 0.206, 0.077);
    sleeve.rotation.z = s * 0.12;
    g.add(sleeve, oval(knit, s * 0.033, -0.295, -0.038, 0.067, 0.051, 0.068));
    g.add(oval(skinM, s * 0.022, -0.344, -0.066, 0.062, 0.058, 0.058));
    root.add(g);
    return g;
  };
  const armL = arm(-1);
  const armR = arm(1);
  // slipper held in the right hand, only visible during a tantrum
  const slipper = grandmaSlipper();
  slipper.position.set(0, -0.42, -0.08);
  slipper.visible = false;
  armR.add(slipper);
  const zzz = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.012, 6, 12), mat(0xffffff));
  zzz.position.set(0.25, 1.2, 0);
  zzz.visible = false;
  root.add(zzz);
  return { root, browL, browR, mouth, armL, armR, head, wig, eyes, zzz, slipper };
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

/** A neighborhood traffic car, with its nose along +X. */
export function makeCar(color: number): THREE.Group {
  const car = new THREE.Group();
  const paint = mat(color, { roughness: 0.42 });
  const glass = mat(0x41647a, { roughness: 0.22 });
  const rubber = mat(0x272a34);
  const chrome = mat(0xd8d6cb);
  const headlight = new THREE.MeshBasicMaterial({ color: 0xffedab });
  const taillight = new THREE.MeshBasicMaterial({ color: 0xe85451 });
  car.add(mesh(new THREE.BoxGeometry(3.38, 0.57, 1.5), paint, 0, -0.14, 0));
  car.add(mesh(new THREE.BoxGeometry(1.63, 0.53, 1.27), glass, -0.27, 0.36, 0));
  car.add(mesh(new THREE.BoxGeometry(1.54, 0.1, 1.33), paint, -0.28, 0.65, 0));
  for (const x of [-1.04, 1.04]) {
    for (const z of [-0.7, 0.7]) {
      const wheel = mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.2, 12), rubber, x, -0.31, z);
      wheel.rotation.x = Math.PI / 2;
      car.add(wheel, mesh(new THREE.SphereGeometry(0.115, 10, 8), chrome, x, -0.31, z * 1.15));
    }
  }
  for (const z of [-0.49, 0.49]) {
    car.add(mesh(new THREE.BoxGeometry(0.06, 0.15, 0.29), headlight, 1.7, -0.055, z));
    car.add(mesh(new THREE.BoxGeometry(0.06, 0.14, 0.27), taillight, -1.7, -0.055, z));
  }
  batchCharacterParts(car);
  return car;
}

export function makeDoor(half: [number, number, number], color: number): THREE.Group {
  const g = new THREE.Group();
  const [hx, hy, hz] = half;
  g.add(mesh(new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2), mat(0xffffff, { roughness: 0.4 })));
  const glass = new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.55, roughness: 0.05 });
  g.add(mesh(new THREE.BoxGeometry(hx * 1.6, hy * 1.5, hz * 2.2), glass, 0, 0.1, 0));
  // "AUTOMATIC" stripe
  g.add(mesh(new THREE.BoxGeometry(hx * 2, 0.08, hz * 2.4), mat(0xff5e8a), 0, -hy * 0.2, 0));
  return g;
}

export function makeLamp(radius: number, color: number): THREE.Group {
  const g = new THREE.Group();
  const shade = mesh(new THREE.ConeGeometry(radius * 1.15, radius * 1.3, 18, 1, true), mat(color, { side: THREE.DoubleSide, emissive: color, emissiveIntensity: 0.25 }));
  shade.position.y = 0.05;
  g.add(shade);
  g.add(mesh(new THREE.SphereGeometry(radius * 0.4, 12, 10), new THREE.MeshBasicMaterial({ color: 0xfff6c8 }), 0, -0.15, 0));
  return g;
}

export function makeBall(radius: number, color: number): THREE.Group {
  const g = new THREE.Group();
  const geo = new THREE.SphereGeometry(radius, 20, 14);
  g.add(mesh(geo, mat(color, { roughness: 0.4 })));
  // beach-ball stripes
  for (let i = 0; i < 3; i++) {
    const band = mesh(new THREE.TorusGeometry(radius * 1.001, radius * 0.12, 6, 28), mat(0xffffff, { roughness: 0.4 }));
    band.rotation.y = (i * Math.PI) / 3;
    g.add(band);
  }
  return g;
}

export function makeCookie(): THREE.Group {
  const g = new THREE.Group();
  const c = mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.07, 18), mat(0xd9a05b, { roughness: 1 }));
  c.rotation.x = Math.PI / 2;
  g.add(c);
  const chip = mat(0x4a2a14);
  for (const [x, y] of [
    [0.08, 0.06],
    [-0.07, 0.09],
    [-0.05, -0.08],
    [0.1, -0.06],
    [0, 0],
  ] as const)
    g.add(mesh(new THREE.SphereGeometry(0.03, 6, 5), chip, x, y, 0.04));
  return g;
}

/** Stand-alone flying wig (same look as the one on Grandma's head). */
export function makeLooseWig(): THREE.Group {
  const g = new THREE.Group();
  const silver = mat(0xe2d7d7);
  const shade = mat(0xb9a9b4);
  g.add(oval(shade, 0, 0.09, 0.082, 0.232, 0.198, 0.182));
  const sweep = oval(silver, -0.052, 0.182, -0.049, 0.189, 0.098, 0.177);
  sweep.rotation.z = 0.28;
  g.add(sweep, oval(silver, 0.114, 0.151, -0.064, 0.102, 0.079, 0.133));
  g.add(oval(shade, 0, 0.208, 0.185, 0.129, 0.122, 0.121));
  g.add(oval(silver, 0, 0.244, 0.216, 0.117, 0.112, 0.107));
  for (const side of [-1, 1]) {
    g.add(oval(silver, side * 0.185, 0.098, 0.014, 0.054, 0.098, 0.102));
  }
  const hairpin = oval(mat(0xbf6751), 0.152, 0.215, -0.112, 0.069, 0.016, 0.016);
  hairpin.rotation.z = -0.45;
  g.add(hairpin);
  batchCharacterParts(g);
  return g;
}

/** Lorry, origin at the centre of its 5.2 × 2.3 × 2.1 m collision box, facing +X. */
export function makeLorry(color: number): THREE.Group {
  const g = new THREE.Group();
  const cab = mat(color, { roughness: 0.45 });
  const cargo = mat(0xf2efe6, { roughness: 0.7 });
  const stripe = mat(color, { roughness: 0.5 });
  const glass = mat(0x41647a, { roughness: 0.22 });
  const rubber = mat(0x272a34);
  const dark = mat(0x3a3d46);
  const headlight = new THREE.MeshBasicMaterial({ color: 0xffedab });
  const taillight = new THREE.MeshBasicMaterial({ color: 0xe85451 });
  g.add(mesh(new THREE.BoxGeometry(5.1, 0.22, 1.9), dark, 0, -0.62, 0)); // chassis
  g.add(mesh(new THREE.BoxGeometry(3.55, 1.75, 2.06), cargo, -0.75, 0.28, 0)); // box body
  g.add(mesh(new THREE.BoxGeometry(3.57, 0.22, 2.08), stripe, -0.75, -0.18, 0));
  g.add(mesh(new THREE.BoxGeometry(1.35, 1.45, 1.96), cab, 1.82, 0.0, 0)); // cab
  g.add(mesh(new THREE.BoxGeometry(0.06, 0.62, 1.7), glass, 2.5, 0.3, 0)); // windscreen
  g.add(mesh(new THREE.BoxGeometry(0.2, 0.3, 1.9), dark, 2.52, -0.55, 0)); // bumper
  for (const x of [-1.75, -0.95, 1.75])
    for (const z of [-0.88, 0.88]) {
      const wheel = mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.28, 14), rubber, x, -0.73, z);
      wheel.rotation.x = Math.PI / 2;
      g.add(wheel);
    }
  for (const z of [-0.7, 0.7]) {
    g.add(mesh(new THREE.BoxGeometry(0.06, 0.16, 0.3), headlight, 2.54, -0.25, z));
    g.add(mesh(new THREE.BoxGeometry(0.06, 0.16, 0.26), taillight, -2.55, -0.4, z));
  }
  return g;
}

/** Motorbike with rider, origin at the centre of its 1.9 × 1.2 × 0.7 m collision box, facing +X. */
export function makeBike(color: number): THREE.Group {
  const g = new THREE.Group();
  const paint = mat(color, { roughness: 0.4 });
  const rubber = mat(0x272a34);
  const metal = mat(0xb9bcc4, { metalness: 0.5, roughness: 0.35 });
  const jacket = mat(0x2f3e66);
  const helmet = mat(color === 0xffffff ? 0x222222 : 0xffffff, { roughness: 0.3 });
  for (const x of [-0.62, 0.62]) {
    const w = mesh(new THREE.TorusGeometry(0.24, 0.07, 8, 18), rubber, x, -0.3, 0);
    g.add(w);
  }
  g.add(mesh(new THREE.BoxGeometry(0.9, 0.28, 0.3), paint, 0.05, -0.08, 0)); // tank + body
  g.add(mesh(new THREE.BoxGeometry(0.5, 0.1, 0.28), mat(0x222222), -0.35, 0.08, 0)); // seat
  g.add(mesh(new THREE.BoxGeometry(0.06, 0.5, 0.06), metal, 0.62, -0.08, 0)); // fork
  g.add(mesh(new THREE.BoxGeometry(0.06, 0.06, 0.62), metal, 0.52, 0.2, 0)); // handlebar
  g.add(mesh(new THREE.SphereGeometry(0.08, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffedab }), 0.72, 0.02, 0));
  // rider
  g.add(mesh(new THREE.CapsuleGeometry(0.17, 0.42, 4, 8), jacket, -0.2, 0.45, 0));
  g.add(mesh(new THREE.SphereGeometry(0.17, 12, 10), helmet, -0.12, 0.88, 0));
  for (const z of [-0.14, 0.14]) {
    const arm = mesh(new THREE.CapsuleGeometry(0.05, 0.42, 4, 6), jacket, 0.18, 0.42, z);
    arm.rotation.z = -1.1;
    g.add(arm);
  }
  return g;
}
