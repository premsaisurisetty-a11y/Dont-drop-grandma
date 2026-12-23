import PROP_TABLE from '../rendering/scenery-props.json';
import type { LevelDef, StaticBox } from './GrandmaHouse';
import { CROSSWALK_HALF_WIDTH, NEIGHBORHOOD, ROAD_HALF_WIDTH } from './Neighborhood';
import { CHUNK_LEN, ENDLESS_HALF, chunkRng, type ChunkDef } from './Endless';

/**
 * SCENERY — where the Blender environment kits go. Pure data (no Three.js), deterministic.
 *
 * The placements are derived from the level data the simulation already uses (collider boxes,
 * roads, Endless chunks) plus hand-placed / seeded decoration that sits OUTSIDE the walkable areas,
 * against walls, overhead or flat on the ground. Nothing here creates a collider or changes the
 * course: the renderer draws these instead of (some of) the procedural boxes, which keep colliding
 * exactly as before.
 *
 * Endless decoration uses its own random stream (seed ^ SCENERY_SALT), so the chunk generator's
 * stream (obstacles, traffic, difficulty) is untouched, and every co-op client derives the same
 * scenery from the shared seed.
 */
export type PropId = Exclude<keyof typeof PROP_TABLE, '_doc'>;
export interface PropDef {
  kit: 'env_house' | 'env_street' | 'env_town' | 'env_signs';
  size: [number, number, number];
  cast: boolean;
  tint: boolean;
}
export const PROPS = Object.fromEntries(Object.entries(PROP_TABLE).filter(([k]) => k !== '_doc')) as unknown as Record<PropId, PropDef>;
export const KIT_IDS = ['env_house', 'env_street', 'env_town', 'env_signs'] as const;
export type KitId = (typeof KIT_IDS)[number];

export interface Placement {
  prop: PropId;
  x: number;
  y: number;
  z: number;
  rotY: number;
  /** non-uniform scale (modules stretched to fit a collider); default 1 */
  sx: number;
  sy: number;
  sz: number;
  /** per-instance paint colour for props with a DDG_EnvPaint part */
  tint: number;
}

export interface SceneryPlan {
  placements: Placement[];
  /** StaticBox names the kit now draws (the renderer skips their procedural meshes; colliders unchanged) */
  replaces: Set<string>;
}

export const SCENERY_SALT = 0x5ce7e;
const HALF_PI = Math.PI / 2;

export const PALETTES = {
  walls: [0xf6d6a8, 0xcfe3f0, 0xf2c4c4, 0xd5ecc2, 0xfde9a9, 0xe6d3f2, 0xf9e0c7],
  greens: [0x5fa65a, 0x4e9466, 0x6fb35f, 0x7bb85a, 0x55a07a],
  autumn: [0xd98c3a, 0xe0a63a, 0xc96f45],
  shops: [0xe2533f, 0x2fa39a, 0xf0b23a, 0x3f6fd8, 0x9b5dc8, 0xf08a6e],
  huts: [0x4fb6e8, 0xf08a6e, 0xf0b23a, 0x2fa39a, 0xe2533f],
  furniture: [0x6bbf9a, 0xc9657f, 0x7d9ad8, 0xe0a24a],
  white: 0xf7f4ec,
};

/** Placement builder with defaults (unscaled, untinted). */
export function place(prop: PropId, x: number, y: number, z: number, rotY = 0, opts: Partial<Placement> = {}): Placement {
  const p: Placement = { prop, x, y, z, rotY, sx: 1, sy: 1, sz: 1, tint: 0xffffff };
  for (const [k, v] of Object.entries(opts)) if (v !== undefined) (p as unknown as Record<string, unknown>)[k] = v;
  return p;
}

/** A point `d` = (dx, dy, dz) in the local frame of a placement at (x, z) turned by rotY. */
function local(x: number, y: number, z: number, rotY: number, dx: number, dy: number, dz: number): [number, number, number] {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return [x + dx * c + dz * s, y + dy, z - dx * s + dz * c];
}

/** Fill a line from a to b (along X if axis = 'x', else along Z) with n modules stretched to fit exactly. */
function modules(out: Placement[], prop: PropId, axis: 'x' | 'z', from: number, to: number, fixed: number, y: number, opts: Partial<Placement> & { rotY?: number; depth?: number; height?: number } = {}): void {
  const unit = PROPS[prop].size[0];
  const len = Math.abs(to - from);
  const n = Math.max(1, Math.round(len / unit));
  const step = len / n;
  const dir = Math.sign(to - from) || 1;
  const sx = step / unit;
  const sz = opts.depth ? opts.depth / PROPS[prop].size[2] : 1;
  const sy = opts.height ? opts.height / PROPS[prop].size[1] : 1;
  for (let i = 0; i < n; i++) {
    const t = from + dir * (i + 0.5) * step;
    const rotY = opts.rotY ?? (axis === 'x' ? 0 : HALF_PI);
    out.push(place(prop, axis === 'x' ? t : fixed, y, axis === 'x' ? fixed : t, rotY, { sx, sy, sz, tint: opts.tint ?? 0xffffff }));
  }
}

/** Integer hash of a position → stable variety for things the level data already places. */
function hashXZ(x: number, z: number): number {
  let h = Math.imul(Math.round(x * 10) | 0, 0x27d4eb2d) ^ Math.imul(Math.round(z * 10) | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
}
const pick = <T>(list: readonly T[], h: number): T => list[((Math.floor(h) % list.length) + list.length) % list.length]!;

// ───────────────────────────── pieces shared by Story and Endless ─────────────────────────────

/** Market stall collider (half extents) -> counter modules, corner posts, a striped canopy, goods. */
function stall(out: Placement[], b: StaticBox, tint: number, goods: PropId): void {
  const [cx, , cz] = b.pos;
  const [hx, hy, hz] = b.half;
  modules(out, 'stall_counter', 'x', cx - hx, cx + hx, cz, 0, { depth: hz * 2, height: hy * 2 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push(place('stall_post', cx + sx * (hx - 0.06), 0, cz + sz * (hz - 0.06)));
  modules(out, 'stall_canopy', 'x', cx - hx, cx + hx, cz, 2.05, { depth: hz * 2 + 0.24, tint });
  const n = Math.max(1, Math.floor((hx * 2) / 1.6));
  for (let i = 0; i < n; i++) out.push(place(goods, cx - hx + (i + 0.5) * (hx * 2) / n, hy * 2, cz));
}

/** Planter collider -> one wooden box stretched to fit + planted modules on top. */
function planter(out: Placement[], b: StaticBox, tint: number): void {
  const [cx, , cz] = b.pos;
  const [hx, hy, hz] = b.half;
  const long = hx >= hz;
  out.push(place('planter_box', cx, 0, cz, 0, { sx: hx * 2, sy: hy * 2, sz: hz * 2 }));
  modules(out, 'planter_plants', long ? 'x' : 'z', long ? cx - hx + 0.05 : cz - hz + 0.05, long ? cx + hx - 0.05 : cz + hz - 0.05, long ? cz : cx, hy * 2,
    { depth: Math.max(0.3, (long ? hz : hx) * 2 - 0.12), tint, rotY: long ? 0 : HALF_PI });
}

/** Knitting-basket hurdle row (collider: full width x 0.4 x 0.5). */
function hurdle(out: Placement[], b: StaticBox): void {
  modules(out, 'knitting_basket', 'x', b.pos[0] - b.half[0], b.pos[0] + b.half[0], b.pos[2], 0);
}

/** Road markings (flat), the signal poles (the game adds the live bulb), kerbs/footpaths/lights outside the corridor. */
export function roadKit(out: Placement[], z: number, corridorHalf: number, outer = 24): void {
  const RW = ROAD_HALF_WIDTH;
  for (const side of [-1, 1]) {
    out.push(place('road_dash', 0, 0.02, z + side * (RW - 0.17), 0, { sx: outer * 2, sz: 0.115 / 0.12 }));
    for (let x = 4.4; x < outer - 1; x += 3) out.push(place('road_dash', x * side, 0.02, z, 0, { sx: 1.5, sz: 0.09 / 0.12 }));
  }
  for (let i = -3; i <= 3; i++) out.push(place('crossing_stripe', (i * CROSSWALK_HALF_WIDTH) / 3, 0.022, z, 0, { sz: RW * 1.79 }));
  for (const zz of [z - 4.3, z + 4.3]) out.push(place('traffic_signal', 2.47, 0, zz));
  // outside the corridor: kerbs, footpaths, streetlights (arms over the road), a bollard pair at the corridor edge
  for (const side of [-1, 1]) {
    for (let x = corridorHalf + 1.2; x < outer - 0.5; x += 2) {
      for (const e of [-1, 1]) {
        out.push(place('kerb', side * x, 0, z + e * (RW + 0.15)));
        out.push(place('footpath_slab', side * x, 0, z + e * (RW + 1.05)));
      }
    }
    out.push(place('streetlight', side * (corridorHalf + 1.6), 0, z + 4.9, HALF_PI));
    out.push(place('bollard', side * (corridorHalf + 0.55), 0, z + RW + 0.6));
    out.push(place('bollard', side * (corridorHalf + 0.55), 0, z - RW - 0.6));
  }
  out.push(place('sign_grandma', -(corridorHalf + 0.7), 0, z + RW + 2.6));
}

// ───────────────────────────────────────── Story ─────────────────────────────────────────

/** Things whose procedural meshes the kit replaces in the story level (by StaticBox name). */
function storyReplaces(level: LevelDef): Set<string> {
  const r = new Set<string>();
  for (const b of level.boxes) if (['sofa', 'shelf', 'counter', 'hurdle', 'planter', 'stall', 'fence'].includes(b.kind) || b.name === 'bingo hall end') r.add(b.name);
  return r;
}

/** Grandma's house + the neighbourhood (story route). Section = which batch (for frustum culling). */
export function storyScenery(level: LevelDef): SceneryPlan {
  const out: Placement[] = [];
  const box = (name: string) => level.boxes.find((b) => b.name === name);
  const W = 6.0; // inner wall faces at x = ±6
  const L = HALF_PI; // facing +X (left wall)
  const R = -HALF_PI; // facing -X (right wall)

  // ── Living room ──
  const sofa = box('sofa');
  if (sofa) {
    const [cx, , cz] = sofa.pos;
    const [hx] = sofa.half;
    const tint = sofa.color;
    out.push(place('sofa_arm', cx - hx + 0.175, 0, cz, 0, { tint }), place('sofa_arm', cx + hx - 0.175, 0, cz, 0, { tint }));
    modules(out, 'sofa_seat', 'x', cx - hx + 0.35, cx + hx - 0.35, cz, 0, { tint });
  }
  const shelf = box('shelf');
  if (shelf) modules(out, 'bookcase', 'x', shelf.pos[0] - shelf.half[0], shelf.pos[0] + shelf.half[0], shelf.pos[2], 0);
  out.push(
    place('armchair', -4.5, 0, 2.95, Math.PI + 0.35, { tint: PALETTES.furniture[1] }),
    place('armchair', 4.5, 0, 2.95, Math.PI - 0.35, { tint: PALETTES.furniture[2] }),
    place('side_table', -3.35, 0, 3.45),
    place('floor_lamp', 5.55, 0, 3.55),
    place('potted_plant', -5.5, 0, 3.5),
    place('coffee_table', -4.0, 0, -6.6),
    place('picture_bingo', 0, 1.55, 4.0, Math.PI, { tint: 0xd9a740 }),
    place('picture_cat', -W, 1.5, -2.5, L, { tint: 0xc9657f }),
    place('picture_portrait', -W, 1.55, -11.5, L, { tint: 0xd9a740 }),
    place('picture_sunset', W, 1.5, -2.5, R, { tint: 0x3f6fd8 }),
    place('picture_fruit', W, 1.5, -9.0, R, { tint: 0x6bbf9a }),
    place('wall_clock', -W, 1.85, -22.5, L),
    place('bookcase_tall', W - 0.2, 0, -23.2, R),
    place('potted_plant', -5.45, 0, -26.9),
  );
  // ── Kitchen ── (counter modules face the room; local X runs along the wall)
  const cl = box('counterL');
  const cr = box('counterR');
  const kitchenTint = 0x9fd8c4;
  for (const [b, rot] of [[cl, L], [cr, R]] as const) {
    if (!b) continue;
    const n = Math.round(b.half[2] * 2);
    for (let i = 0; i < n; i++) {
      const z = b.pos[2] + b.half[2] - 0.5 - i;
      const kind: PropId = i === Math.floor(n / 2) - 1 ? 'kitchen_sink' : i === n - 2 ? 'kitchen_stove' : 'kitchen_cabinet';
      out.push(place(kind, b.pos[0], 0, z, rot, { sx: 1, sz: (b.half[0] * 2) / 1.6, tint: kitchenTint }));
      if (i === 1) out.push(place('counter_clutter', b.pos[0] + (rot === L ? 0.1 : -0.1), 1.0, z, rot));
    }
  }
  for (const z of [-38.5, -39.5, -40.5, -41.5]) out.push(place('wall_cabinet', -W, 1.62, z, L, { tint: kitchenTint }));
  for (const z of [-40.0, -41.0, -42.0]) out.push(place('wall_cabinet', W, 1.62, z, R, { tint: kitchenTint }));
  out.push(
    place('fridge', -W + 0.48, 0, -33.45, L, { tint: 0xf2c4c4 }),
    place('dining_table', 5.15, 0, -30.6),
    place('dining_chair', 5.15, 0, -29.8, Math.PI, { tint: PALETTES.furniture[3] }),
    place('dining_chair', 5.15, 0, -31.4, 0, { tint: PALETTES.furniture[3] }),
    place('bar_stool', 5.05, 0, -38.3),
    place('bar_stool', 5.6, 0, -38.3),
    place('picture_fruit', W, 1.5, -33.5, R, { tint: 0xd9a740 }),
  );
  // door frames around the openings (above head height; the walls keep their colliders)
  const frame = (gap: number, z: number) => {
    out.push(place('door_post', -gap - 0.15, 0, z), place('door_post', gap + 0.15, 0, z));
    out.push(place('door_lintel', 0, 2.6, z, 0, { sx: gap * 2 }));
  };
  frame(1.6, -28);
  frame(3.2, -48.5);
  frame(2.8, -74);
  // ── Hallway ──
  const baskets = box('baskets');
  if (baskets) hurdle(out, baskets);
  out.push(
    place('coat_rack', -W, 0, -58.5, L),
    place('shoe_rack', -W + 0.18, 0, -58.5, L),
    place('umbrella_stand', -5.75, 0, -60.0),
    place('bookcase_tall', W - 0.2, 0, -56.5, R),
    place('picture_portrait', W, 1.55, -61.0, R, { tint: 0xc9657f }),
    place('picture_sunset', -W, 1.55, -64.0, L, { tint: 0xd9a740 }),
    place('wall_clock', W, 1.9, -65.0, R),
    place('potted_plant', -5.4, 0, -73.2),
    place('potted_plant', 5.4, 0, -73.2),
  );
  for (const z of [-6, -18, -36, -44, -52, -62, -70]) {
    out.push(place('window', -W, 1.25, z, L), place('window', W, 1.25, z, R));
  }

  // ── Outdoors ──
  const C = 9.2; // fence line / corridor half width
  for (const b of level.boxes) {
    if (b.kind === 'fence') {
      const side = Math.sign(b.pos[0]);
      modules(out, 'picket_fence', 'z', b.pos[2] + b.half[2], b.pos[2] - b.half[2], b.pos[0], 0, { rotY: side < 0 ? L : R, tint: PALETTES.white });
    } else if (b.kind === 'planter') planter(out, b, PALETTES.greens[1]!);
    else if (b.kind === 'stall') stall(out, b, b.name.includes('cookie') ? 0xc97745 : 0x9a557e, b.name.includes('cookie') ? 'goods_cookies' : 'goods_flowers');
  }
  // the trees the procedural scenery already had (same spots, inside the fences)
  for (const z of [-82, -91, -113, -122, -133, -145, -173, -181, -202, -214]) {
    for (const side of [-1, 1]) {
      const x = side * (7.1 + (Math.abs(z) % 3) * 0.47);
      const h = hashXZ(x, z);
      out.push(place('tree_round', x, 0, z, (h % 628) / 100, { tint: pick(PALETTES.greens, h), sx: 0.95, sy: 0.95, sz: 0.95 }));
    }
  }
  for (const road of level.roads) roadKit(out, road.z, C);

  // houses and gardens outside the fences (avoiding the road bands and the market/plaza)
  const roadBand = (z: number) => level.roads.some((r) => Math.abs(z - r.z) < ROAD_HALF_WIDTH + 5);
  const house = (side: number, z: number, k: number) => {
    const h = hashXZ(side * 17, z);
    const kind: PropId = k % 3 === 2 ? 'house_tall' : 'house_cottage';
    const depth = PROPS[kind].size[2];
    const x = side * (C + 2.6 + depth / 2);
    const rot = side < 0 ? L : R;
    out.push(place(kind, x, 0, z, rot, { tint: pick(PALETTES.walls, h + k) }));
    const [fx, , fz] = local(x, 0, z, rot, 0, 0, depth / 2 + 0.9);
    out.push(place('flower_bed', fx, 0, fz + 2.0, rot), place('mailbox', side * (C + 0.85), 0, z + 1.3, rot, { tint: pick(PALETTES.shops, h) }));
    if (h % 3 === 0) out.push(place('garden_gnome', fx, 0, fz - 1.8, rot, { tint: 0xe2533f }));
    out.push(place(h % 2 ? 'tree_tall' : 'tree_round', side * (C + 11 + (h % 5)), 0, z + 3.5, 0, { tint: pick(PALETTES.greens, h >>> 3) }));
  };
  let k = 0;
  for (let z = -80; z > -100; z -= 8.5) for (const side of [-1, 1]) if (!roadBand(z)) house(side, z, k++);
  for (let z = -111; z > -156; z -= 8.8) if (!roadBand(z)) house(1, z, k++);
  // Pocket Park (left of the path): fountain, benches, picnic table, lamps, trees
  out.push(
    place('fountain', -C - 5.2, 0, -131.5),
    place('bench', -C - 1.4, 0, -124.5, L),
    place('bench', -C - 1.4, 0, -138.5, L),
    place('picnic_table', -C - 5.5, 0, -118, 0.3),
    place('picnic_table', -C - 5.0, 0, -146, -0.2),
    place('flower_bed', -C - 2.2, 0, -131.5, L),
    place('garden_gnome', -C - 3.4, 0, -128.2, L, { tint: 0x3f6fd8 }),
  );
  for (let z = -110; z > -156; z -= 7) {
    const h = hashXZ(-20, z);
    out.push(place(h % 2 ? 'tree_round' : 'tree_tall', -C - 9 - (h % 4), 0, z, (h % 628) / 100, { tint: pick(PALETTES.greens, h) }));
  }
  for (const z of [-112, -126, -140, -154]) out.push(place('lamp_post', -C - 0.6, 0, z), place('lamp_post', C + 0.6, 0, z));
  // Market Square + Bingo Plaza: shopfronts with original signs, crates, bunting overhead
  const signs: PropId[] = ['sign_bakery', 'sign_veg', 'sign_flowers', 'sign_yarn', 'sign_tea'];
  let s = 0;
  for (let z = -169; z > -200; z -= 6.6) {
    for (const side of [-1, 1]) {
      const rot = side < 0 ? L : R;
      const x = side * (C + 0.65 + 2.455);
      const sign = signs[s % signs.length]!;
      out.push(place('shopfront', x, 0, z, rot, { tint: PALETTES.shops[s % PALETTES.shops.length]! }));
      const [sx, sy, sz] = local(x, 0, z, rot, 0, 3.3, 1.72);
      out.push(place(sign, sx, sy, sz, rot));
      const [cx, , cz] = local(x, 0, z, rot, -2.2, 0, 2.95);
      if (s % 2 === 0) out.push(place('produce_crate', cx, 0, cz, rot));
      s++;
    }
  }
  for (const z of [-177.5, -191, -209]) {
    out.push(place('lamp_post', -C - 0.6, 0, z), place('lamp_post', C + 0.6, 0, z));
    modules(out, 'bunting', 'x', -C - 0.6, C + 0.6, z, 3.6);
  }
  out.push(place('sign_bingo', C + 0.8, 0, -170.5, 0));
  for (const side of [-1, 1]) {
    out.push(place('flower_bed', side * (C + 1.6), 0, -217, side < 0 ? L : R), place('parasol', side * (C + 4.5), 0, -212, 0, { tint: pick(PALETTES.shops, side + 3) }));
    out.push(place('bench', side * (C + 1.3), 0, -205, side < 0 ? L : R));
  }
  // the Bingo Hall: front face on the old end wall's face (z = endZ), signage on top
  const hallZ = NEIGHBORHOOD.endZ;
  out.push(place('bingo_hall', 0, 0, hallZ), place('bingo_signage', 0, 0, hallZ));
  for (const x of [-11.5, 11.5]) out.push(place('tree_tall', x, 0, hallZ - 1.5, 0, { tint: PALETTES.greens[0]! }));

  return { placements: out, replaces: storyReplaces(level) };
}

/** Story placements are drawn in sections along the route so off-screen ones are culled. */
export const STORY_SECTION_LEN = 24;
export const storySection = (z: number) => Math.max(0, Math.floor((4 - z) / STORY_SECTION_LEN));

// ───────────────────────────────────────── Endless ─────────────────────────────────────────

/** The chunk's own boxes that the kit draws instead (by name). */
function chunkReplaces(c: ChunkDef): Set<string> {
  const r = new Set<string>();
  for (const b of c.boxes) {
    if (['fence', 'stall', 'planter', 'hurdle'].includes(b.kind)) r.add(b.name);
    else if (/ (kerb|dash [-\d.]+|underpass (top|bottom) (roof|wall|stripe)|sign|sign post|barrier [\d.]+ (-?1|side))$/.test(b.name)) r.add(b.name);
  }
  return r;
}

/**
 * One Endless chunk: the same placements for the same (seed, chunk) on every machine.
 * Uses the chunk's boxes/decor (already deterministic) + its own scenery stream for the extras.
 */
export function chunkScenery(seed: number, c: ChunkDef): SceneryPlan {
  const out: Placement[] = [];
  const rng = chunkRng(seed ^ SCENERY_SALT, c.index);
  const C = ENDLESS_HALF + 0.2;
  const theme = c.theme.name;
  const L = HALF_PI;
  const R = -HALF_PI;
  const fenceTint = theme === 'Garden Lane' ? PALETTES.white : c.theme.fence;
  for (const b of c.boxes) {
    const [x, , z] = b.pos;
    if (b.kind === 'fence') {
      const side = Math.sign(x);
      if (theme === 'Pocket Park') modules(out, 'hedge', 'z', z + b.half[2], z - b.half[2], x + side * 0.25, 0, { rotY: side < 0 ? L : R, tint: PALETTES.greens[1] });
      else modules(out, 'picket_fence', 'z', z + b.half[2], z - b.half[2], x, 0, { rotY: side < 0 ? L : R, tint: fenceTint });
    } else if (b.kind === 'stall') {
      const g = pick<PropId>(['goods_flowers', 'goods_cookies', 'goods_veg'], Math.floor(rng() * 3));
      stall(out, b, pick(PALETTES.shops, Math.floor(rng() * 6)), g);
    } else if (b.kind === 'planter') planter(out, b, pick(PALETTES.greens, Math.floor(rng() * 5)));
    else if (b.kind === 'hurdle') hurdle(out, b);
    else if (/ kerb$/.test(b.name)) modules(out, 'kerb', 'z', z + b.half[2], z - b.half[2], x, 0);
    else if (/ dash [-\d.]+$/.test(b.name)) out.push(place('road_dash', x, 0.03, z, HALF_PI, { sx: b.half[2] * 2, sz: (b.half[0] * 2) / 0.12 }));
    else if (/ underpass (top|bottom) roof$/.test(b.name)) out.push(place('underpass_portal', x, 0, z));
    else if (/ sign$/.test(b.name)) out.push(place('sign_roadworks', x, 0, z));
    else if (/ barrier 0\.8 (-?1)$/.test(b.name)) modules(out, 'barricade', 'x', x - b.half[0], x + b.half[0], z, 0);
    else if (/ barrier 0\.8 side$/.test(b.name)) {
      modules(out, 'barricade', 'z', z + b.half[2], z - b.half[2], x, 0);
      // cones inside the roadworks collider (x <= 0.2), so nothing stands in the gap the team walks through
      out.push(place('cone', x - 0.35, 0, z + b.half[2] - 0.35), place('cone', x - 0.35, 0, z - b.half[2] + 0.35));
    }
  }
  // a main road gets streetlights along its outer edge (arms over the road)
  for (const m of c.mainRoads) for (let z = m.zTop - 3; z > m.zBottom + 2; z -= 7.5) out.push(place('streetlight', C + 1.0, 0, z, Math.PI));
  for (const road of c.roads) roadKit(out, road.z, C);
  // the generator's own decor (outside the fences)
  for (const d of c.decor) {
    const h = hashXZ(d.x, d.z);
    if (d.kind === 'tree') {
      const autumn = theme === 'Market Lane' && h % 4 === 0;
      out.push(place(h % 3 === 0 ? 'tree_tall' : 'tree_round', d.x, 0, d.z, (h % 628) / 100, { sx: d.scale, sy: d.scale, sz: d.scale, tint: autumn ? pick(PALETTES.autumn, h) : pick(PALETTES.greens, h) }));
    } else if (d.kind === 'bush') out.push(place('bush', d.x, 0, d.z, (h % 628) / 100, { sx: d.scale, sy: d.scale, sz: d.scale, tint: pick(PALETTES.greens, h) }));
    else out.push(place('lamp_post', d.x, 0, d.z));
  }
  // themed extras on both sides, outside the fences, clear of crossing roads
  const blocked = (z: number) => c.roads.some((r) => Math.abs(z - r.z) < ROAD_HALF_WIDTH + 4.5);
  // the generator's trees/bushes/lamps stand where they stand: big extras keep clear of them
  const nearDecor = (side: number, z: number, reach: number) => c.decor.some((d) => Math.sign(d.x) === side && Math.abs(d.z - z) < reach);
  for (const side of [-1, 1]) {
    const rot = side < 0 ? L : R;
    for (let z = c.z0 - 3 - rng() * 2; z > c.z1 + 2.5; z -= 7.5 + rng() * 2.5) {
      const r = rng();
      if (blocked(z)) continue;
      if (nearDecor(side, z, 3.6) && theme !== 'Pocket Park' && theme !== 'Seaside Walk') {
        out.push(place('flower_bed', side * (C + 1.4), 0, z, rot));
        continue;
      }
      if (theme === 'Garden Lane' || theme === 'Maple Street') {
        const kind: PropId = r < 0.35 ? 'house_tall' : 'house_cottage';
        const x = side * (C + 2.8 + PROPS[kind].size[2] / 2);
        out.push(place(kind, x, 0, z, rot, { tint: pick(PALETTES.walls, Math.floor(rng() * 7)) }));
        if (theme === 'Garden Lane') out.push(place('flower_bed', side * (C + 1.4), 0, z + 1.5, rot));
        else out.push(place('mailbox', side * (C + 0.8), 0, z + 1.4, rot, { tint: pick(PALETTES.shops, Math.floor(r * 60)) }));
        if (r > 0.8) out.push(place('garden_gnome', side * (C + 1.6), 0, z - 1.6, rot, { tint: 0xe2533f }));
      } else if (theme === 'Pocket Park') {
        if (r < 0.25) out.push(place('fountain', side * (C + 4.6), 0, z));
        else if (r < 0.55) out.push(place('bench', side * (C + 1.2), 0, z, rot), place('lamp_post', side * (C + 0.7), 0, z - 1.6));
        else if (r < 0.8) out.push(place('picnic_table', side * (C + 4.2), 0, z, rng() * 0.6 - 0.3));
        else out.push(place('flower_bed', side * (C + 1.5), 0, z, rot));
      } else if (theme === 'Market Lane') {
        const x = side * (C + 0.65 + 2.455);
        const sign = pick<PropId>(['sign_bakery', 'sign_veg', 'sign_flowers', 'sign_yarn', 'sign_tea'], Math.floor(rng() * 5));
        out.push(place('shopfront', x, 0, z, rot, { tint: pick(PALETTES.shops, Math.floor(r * 60)) }));
        const [sx, sy, sz] = local(x, 0, z, rot, 0, 3.3, 1.72);
        out.push(place(sign, sx, sy, sz, rot));
        if (r > 0.5) {
          const [cx, , cz] = local(x, 0, z, rot, -2.2, 0, 2.95);
          out.push(place('produce_crate', cx, 0, cz, rot));
        }
      } else {
        // Seaside Walk: huts, parasols, bollards
        if (r < 0.55) out.push(place('beach_hut', side * (C + 2.6), 0, z, rot, { tint: pick(PALETTES.huts, Math.floor(rng() * 5)) }));
        else out.push(place('parasol', side * (C + 3.2), 0, z, 0, { tint: pick(PALETTES.huts, Math.floor(rng() * 5)) }));
        out.push(place('bollard', side * (C + 0.5), 0, z + 2));
      }
    }
  }
  if (theme === 'Market Lane' && !c.mainRoads.length) modules(out, 'bunting', 'x', -C - 0.6, C + 0.6, c.z0 - CHUNK_LEN / 2, 3.6);
  return { placements: out, replaces: chunkReplaces(c) };
}
