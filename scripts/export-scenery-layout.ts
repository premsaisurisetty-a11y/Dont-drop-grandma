// Writes art/blender/environment/layout.json: the game's own scenery placements + level boxes, so
// art/blender/environment/render_environment_previews.py can render the real layouts in Blender.
// Run: npm run layout:env
import { writeFileSync } from 'node:fs';
import { GRANDMA_HOUSE } from '../src/maps/GrandmaHouse';
import { generateChunk } from '../src/maps/Endless';
import { chunkScenery, storyScenery } from '../src/maps/Scenery';

const story = storyScenery(GRANDMA_HOUSE);
const boxes = (list: typeof GRANDMA_HOUSE.boxes, skip: Set<string>) =>
  list.filter((b) => b.kind !== 'boundary' && !skip.has(b.name)).map((b) => ({ name: b.name, kind: b.kind, pos: b.pos, half: b.half, color: b.color, rotX: b.rotX ?? 0 }));
const SEED = 4242;
const chunks = [];
for (let i = 1; i <= 14; i++) {
  const c = generateChunk(SEED, i);
  const plan = chunkScenery(SEED, c);
  chunks.push({ index: i, theme: c.theme.name, z0: c.z0, z1: c.z1, templates: c.templates, roads: c.roads.map((r) => r.z), mainRoads: c.mainRoads.map((m) => [m.zTop, m.zBottom]), boxes: boxes(c.boxes, plan.replaces), placements: plan.placements });
}
const out = {
  story: { boxes: boxes(GRANDMA_HOUSE.boxes, story.replaces), roads: GRANDMA_HOUSE.roads.map((r) => r.z), placements: story.placements },
  endless: { seed: SEED, chunks },
};
writeFileSync(new URL('../art/blender/environment/layout.json', import.meta.url), JSON.stringify(out));
console.log(`layout.json: story ${story.placements.length} placements, endless ${chunks.length} chunks`);
