import * as THREE from 'three';

/** Things painted flat on the ground: shared by the machines and the toys of Endless. */
export const CORAL = 0xf2644f;
export const CREAM = 0xfff3dc;
export const AMBER = 0xffa51f;

export interface Quad {
  /** corners, [x, z] */
  p: [number, number][];
  c: number;
}

export const flat = (extra: THREE.MeshBasicMaterialParameters, order = -2) =>
  new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: order, polygonOffsetUnits: order, toneMapped: false, ...extra });

/** Flat quads on the ground, coloured per corner: [x, z] × 4 and a colour. */
export function decal(quads: Quad[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Color();
  for (const q of quads) {
    const at = pos.length / 3;
    c.setHex(q.c);
    for (const [x, z] of q.p) {
      pos.push(x, 0, z);
      col.push(c.r, c.g, c.b);
    }
    for (let i = 1; i < q.p.length - 1; i++) idx.push(at, at + i, at + i + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
