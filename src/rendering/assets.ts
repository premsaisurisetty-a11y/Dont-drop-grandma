import * as THREE from 'three';
import { AssetManager, type AssetSpec } from './AssetManager';
import { makeBike, makeCar, makeChair, makeCookie, makeGrandma, makeLorry, makePlayer } from './Models';
import { EXPRESSION_KEYS, GRANDMA_CLIPS } from './GrandmaAnimator';
import { CARRIER_CLIPS } from './PlayerAnimator';
import { PLAYER_COLOURS } from '../sim/Simulation';
import { kitSpecs } from './Scenery';
import { machineKitSpecs } from './MachineVisuals';
import { platformKitSpecs } from './PlatformVisuals';

/**
 * Asset registry: every Blender model the game knows about.
 *
 * GLBs live in src/assets/models/<category>/<id>.glb (shared clip libraries in
 * src/assets/animations/<id>.glb). Vite turns each into a hashed URL in the
 * normal/Poki builds and inlines it in the single-file build, so the same code works everywhere.
 * An entry without a GLB on disk simply uses its procedural fallback.
 *
 * To add an asset: export <id>.glb from Blender (see docs/ASSET_MANIFEST.md), add a spec here
 * with the same id, a procedural fallback and the expected size, then use
 * `assets.instance('<id>')` in the renderer.
 */
const files = import.meta.glob(['../assets/models/**/*.glb', '../assets/animations/*.glb'], { query: '?url', import: 'default', eager: true }) as Record<string, string>;

/** URL of a model by id (file name without extension), or undefined if it hasn't been exported yet. */
export function modelUrl(id: string): string | undefined {
  const key = Object.keys(files).find((k) => k.endsWith(`/${id}.glb`));
  return key ? files[key] : undefined;
}

export const ASSET_SPECS: AssetSpec[] = [
  {
    id: 'cookie',
    url: modelUrl('cookie'),
    fallback: makeCookie,
    size: [0.44, 0.44, 0.1], // Ø 0.44 disc, ~0.1 deep with chips; pivot at the centre; chips face +Z
    tolerance: 0.04,
    autoplay: 'Idle', // spin + bob, replaces the renderer's procedural motion
    clips: ['Idle'],
    budget: { triangles: 1000, kb: 100 },
    castShadow: true,
  },
  {
    id: 'grandma',
    url: modelUrl('grandma'),
    // The renderer keeps its own full procedural Grandma (makeGrandma) as the fallback; this one
    // is only used if something asks the manager for an instance before the GLB has loaded.
    fallback: () => makeGrandma().root,
    size: [0.665, 1.57, 0.803], // seated, wig + bun on; pivot = seat contact; faces -Z
    fallbackSize: [0.744, 1.52, 0.879],
    tolerance: 0.05,
    clips: [...GRANDMA_CLIPS],
    morphs: [...EXPRESSION_KEYS],
    budget: { triangles: 6000, kb: 300 },
    castShadow: true,
  },
  {
    id: 'chair',
    url: modelUrl('chair'),
    fallback: makeChair,
    // pivot = chair body origin on the pole axis; front = -Z; legs reach y -0.39 (rest height)
    size: [1.21, 1.274, 2.53],
    fallbackSize: [1.25, 1.45, 2.55], // procedural chair (its brass crown rises above the backrest collider)
    tolerance: 0.03,
    budget: { triangles: 2000, kb: 100 },
    castShadow: true,
    receiveShadow: true,
  },
];

/**
 * The four carriers (slot = team colour = character). Pivot = capsule centre, feet at y -0.77,
 * facing -Z. Sizes are the GLB bounds; the procedural fallback is makePlayer(slot, colour).
 */
const CARRIER_SIZES: [number, number, number][] = [
  [0.676, 1.551, 0.408], // Red: quiff
  [0.606, 1.641, 0.344], // Blue: tall, curls
  [0.766, 1.404, 0.472], // Green: broad, cap brim
  [0.628, 1.484, 0.517], // Yellow: ponytail
];
/** The procedural carriers (makePlayer) differ a little per slot (hair styles). */
const CARRIER_FALLBACK_SIZES: [number, number, number][] = [
  [0.502, 1.545, 0.45],
  [0.502, 1.554, 0.473],
  [0.502, 1.544, 0.456],
  [0.56, 1.58, 0.5],
];

for (let slot = 0; slot < 4; slot++)
  ASSET_SPECS.push({
    id: `carrier_${slot}`,
    url: modelUrl(`carrier_${slot}`),
    fallback: () => makePlayer(slot, PLAYER_COLOURS[slot]!).root,
    size: CARRIER_SIZES[slot]!,
    fallbackSize: CARRIER_FALLBACK_SIZES[slot]!,
    tolerance: 0.03,
    animationsFrom: 'carrier_anims',
    budget: { triangles: 4000, kb: 300 },
    castShadow: true,
  });
ASSET_SPECS.push({
  id: 'carrier_anims',
  kind: 'animations',
  url: modelUrl('carrier_anims'),
  fallback: () => new THREE.Group(),
  size: [0, 0, 0],
  clips: [...CARRIER_CLIPS],
  budget: { triangles: 0, kb: 160 },
});

/**
 * Traffic (art/blender/vehicles/build_vehicles.py). Pivot = collider box centre, nose = +X, wheels on
 * y = -half-height. Paint is the DDG_VehiclePaint material (white in the file); VehicleVisuals tints it
 * per vehicle from VEHICLE_PALETTE. Sizes are the GLB bounds (mirrors stick out sideways a little);
 * fallbacks are the old procedural models in neutral grey.
 */
const VEHICLE_SPECS: [id: 'car' | 'lorry' | 'bike', make: (c: number) => THREE.Group, size: [number, number, number], fallbackSize: [number, number, number]][] = [
  ['car', makeCar, [3.471, 1.265, 1.834], [3.46, 1.33, 1.829]],
  ['lorry', makeLorry, [5.221, 2.27, 2.24], [5.2, 2.305, 2.08]],
  ['bike', makeBike, [1.86, 1.571, 0.684], [1.86, 1.655, 0.62]],
];
for (const [id, make, size, fallbackSize] of VEHICLE_SPECS)
  ASSET_SPECS.push({
    id,
    url: modelUrl(id),
    fallback: () => make(0x9aa3ad),
    size,
    fallbackSize,
    tolerance: 0.03,
    budget: { triangles: 3000, kb: 100 },
    castShadow: true,
  });

/** Environment kits (art/blender/environment): one GLB per kit, one node per prop. See Scenery.ts. */
ASSET_SPECS.push(...kitSpecs(modelUrl));
/** Endless machines (art/blender/obstacles): one GLB per family, one node per moving part. See MachineVisuals.ts. */
ASSET_SPECS.push(...machineKitSpecs(modelUrl));
/** Endless platforms (art/blender/platforms): seesaws, trampolines, moving bridges, the duck pond. See PlatformVisuals.ts. */
ASSET_SPECS.push(...platformKitSpecs(modelUrl));

/** Small parts sitting on or inside a bigger one: their shadow can't be told apart, but costs a draw call each. */
const NO_SHADOW: Record<string, string[]> = {
  grandma: ['eyes', 'lids_L', 'lids_R', 'glasses', 'face', 'body_upper_2'],
  chair: ['grip_FL', 'grip_FR', 'grip_RL', 'grip_RR', 'DDG_ChairBrass'],
  cookie: ['DDG_Chocolate'],
  car: ['DDG_VehicleLights'],
  lorry: ['DDG_VehicleLights', 'DDG_LorryBrand'],
  bike: ['DDG_VehicleLights', 'DDG_VehicleGloss'],
};
for (const spec of ASSET_SPECS) spec.noShadow = spec.id.startsWith('carrier_') ? ['DDG_CarrierGloss'] : NO_SHADOW[spec.id];

export function createAssetManager(): AssetManager {
  return new AssetManager(ASSET_SPECS);
}
