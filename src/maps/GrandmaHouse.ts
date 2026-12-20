/**
 * World 1 test room: "Grandma's Living Room".
 * The course runs from the armchair at z = 0 towards the front door at z = -44.
 * All dimensions are half-extents. Pure data — the Simulation builds colliders from it,
 * the Renderer builds placeholder meshes from it.
 */
export type BoxKind = 'floor' | 'wall' | 'sofa' | 'shelf' | 'hurdle' | 'decor' | 'rug';

export interface StaticBox {
  name: string;
  kind: BoxKind;
  pos: [number, number, number];
  half: [number, number, number];
  color: number;
  collide?: boolean; // default true
}

export interface CheckpointDef {
  z: number; // reached when the chair centre passes this line (moving -Z)
  spawn: { x: number; z: number };
}

export const ROOM = { halfWidth: 6, zStart: 4, zEnd: -44 };

export const GRANDMA_HOUSE = {
  name: "Grandma's Living Room",
  start: { x: 0, z: 0 },
  checkpoints: [{ z: -24, spawn: { x: 0, z: -25.5 } }] as CheckpointDef[],
  finishZ: -39.5,
  truck: { z: -19, half: [0.9, 0.45, 0.6] as [number, number, number] },
  hurdleZ: -31,
  boxes: [
    { name: 'floor', kind: 'floor', pos: [0, -0.5, -20], half: [7, 0.5, 25], color: 0xe9c89b },
    { name: 'wallL', kind: 'wall', pos: [-6.25, 1.5, -20], half: [0.25, 1.5, 24.5], color: 0xf6d6e0 },
    { name: 'wallR', kind: 'wall', pos: [6.25, 1.5, -20], half: [0.25, 1.5, 24.5], color: 0xf6d6e0 },
    { name: 'wallBack', kind: 'wall', pos: [0, 1.5, 4.25], half: [6.5, 1.5, 0.25], color: 0xf6d6e0 },
    { name: 'wallFront', kind: 'wall', pos: [0, 1.5, -44.25], half: [6.5, 1.5, 0.25], color: 0xf6d6e0 },

    // Obstacle 1 — furniture slalom (sofa from the left, bookshelf from the right)
    { name: 'sofa', kind: 'sofa', pos: [-2.7, 0.45, -8], half: [3.3, 0.45, 0.6], color: 0x6bbf9a },
    { name: 'shelf', kind: 'shelf', pos: [2.7, 0.7, -13.5], half: [3.3, 0.7, 0.4], color: 0x9c6b45 },

    // Obstacle 3 — knitting-basket hurdle: everybody jumps
    { name: 'baskets', kind: 'hurdle', pos: [0, 0.2, -31], half: [6, 0.2, 0.25], color: 0xd98c3a },

    // Decorative, non-colliding
    { name: 'rug1', kind: 'rug', pos: [0, 0.005, -3], half: [2.5, 0.005, 2.5], color: 0xc4495c, collide: false },
    { name: 'rug2', kind: 'rug', pos: [0, 0.005, -27.5], half: [3, 0.005, 1.6], color: 0x4a74c4, collide: false },
    { name: 'rug3', kind: 'rug', pos: [0, 0.005, -41.5], half: [3, 0.005, 2], color: 0x5fb35f, collide: false },
  ] as StaticBox[],
};

export type LevelDef = typeof GRANDMA_HOUSE;
