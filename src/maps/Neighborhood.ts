import type { CheckpointDef, MoverDef, StaticBox } from './GrandmaHouse';

export const ROAD_HALF_WIDTH = 3.25;
export const CROSSWALK_HALF_WIDTH = 2;
export const NEIGHBORHOOD = {
  startZ: -74,
  finishZ: -221,
  endZ: -228,
  halfWidth: 9,
};

export interface Road {
  name: string;
  z: number;
  cars: MoverDef[];
}

function road(name: string, z: number, speed: number, phase: number, colors: [number, number]): Road {
  return {
    name, z,
    cars: ([1, -1] as const).map((direction, lane) => ({
      name: `${name} car ${lane + 1}`,
      model: 'car',
      shape: { box: [1.72, 0.63, 0.85] },
      motion: { type: 'traffic', z: z + direction * 1.58, y: 0.63, length: 46, direction, speed, phase: phase + lane * 2.4 },
      knock: true,
      color: colors[lane]!,
    })),
  };
}

export const NEIGHBORHOOD_ROADS = [
  road('Maple Street', -102, 4.2, 3, [0xb94c3e, 0x348b83]),
  road('Market Avenue', -161, 5.4, 17, [0xe3a33b, 0x526ab5]),
];

export const NEIGHBORHOOD_CHECKPOINTS: CheckpointDef[] = [
  { z: -78, spawn: { x: 0, z: -79.7 }, name: 'Front Garden' },
  { z: -94, spawn: { x: 0, z: -95.5 }, name: 'Maple Street' },
  { z: -114, spawn: { x: 0, z: -115.6 }, name: 'Pocket Park' },
  { z: -152, spawn: { x: 0, z: -153.5 }, name: 'Market Avenue' },
  { z: -174, spawn: { x: 0, z: -175.6 }, name: 'Market Square' },
  { z: -203, spawn: { x: 0, z: -204.6 }, name: 'Bingo Plaza' },
];

export const NEIGHBORHOOD_COOKIES = [
  { x: 3.4, z: -86 }, { x: -2.6, z: -109 }, { x: 3.1, z: -129 }, { x: -3.3, z: -142 },
  { x: 2.5, z: -168 }, { x: -3.2, z: -187 }, { x: 3.5, z: -197 }, { x: 0, z: -217 },
];

export const NEIGHBORHOOD_BOXES: StaticBox[] = [
  { name: 'neighborhood ground', kind: 'grass', pos: [0, -0.5, -151], half: [24, 0.5, 77], color: 0x81aa72 },
  { name: 'garden path', kind: 'paving', pos: [0, 0.008, -86.5], half: [4, 0.009, 12.3], color: 0xe4bd90, collide: false },
  { name: 'park path', kind: 'paving', pos: [0, 0.008, -131.5], half: [4.75, 0.009, 26.2], color: 0xe8c69d, collide: false },
  { name: 'market paving', kind: 'paving', pos: [0, 0.008, -196.1], half: [6, 0.009, 31.85], color: 0xd9b69a, collide: false },
  ...([-1, 1] as const).flatMap((side): StaticBox[] => [
    { name: `neighborhood boundary ${side}`, kind: 'boundary', pos: [side * 9.2, 1, -151], half: [0.2, 1, 77], color: 0xc49665 },
    ...[[-86.25, 12.25], [-131.5, 25.5], [-196.25, 31.75]].map(([z, length]): StaticBox => ({
      name: `garden fence ${side} ${z}`, kind: 'fence', pos: [side * 9.2, 0.5, z!], half: [0.16, 0.5, length!], color: 0xc49665, collide: false,
    })),
  ]),
  { name: 'garden planter', kind: 'planter', pos: [-2.7, 0.39, -87], half: [2.8, 0.39, 0.72], color: 0xc27855 },
  { name: 'park planter east', kind: 'planter', pos: [3.2, 0.36, -128], half: [2.65, 0.36, 0.85], color: 0xc27855 },
  { name: 'park planter west', kind: 'planter', pos: [-3.2, 0.36, -140], half: [2.65, 0.36, 0.85], color: 0xc27855 },
  { name: 'flower stall', kind: 'stall', pos: [-3.3, 0.58, -185], half: [2.85, 0.58, 1.08], color: 0x9a557e },
  { name: 'cookie stall', kind: 'stall', pos: [3.3, 0.58, -195], half: [2.85, 0.58, 1.08], color: 0xc97745 },
  { name: 'bingo hall end', kind: 'wall', pos: [0, 1.8, -228.2], half: [9.4, 1.8, 0.2], color: 0xc891a9 },
];
