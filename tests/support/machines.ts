import { Simulation } from '../../src/sim/Simulation';
import type { Difficulty } from '../../src/config/difficulty';
import type { Toys } from '../../src/config/toys';
import { chunkStart, generateChunk, type TemplateKind } from '../../src/maps/Endless';
import { mulberry32 } from './sim';
import { startAt } from './walkers';

/** The chunk a machine under test stands in: deep enough for full speed. */
export const AT = 30;
export const END = chunkStart(AT + 1) - 0.5;

/** A team already carrying at the checkpoint in front of one chosen machine; nothing else on the route. */
export async function facing(kinds: TemplateKind[], o: { difficulty?: Difficulty; bots?: number; seed?: number; clock?: number; depth?: number; toys?: Toys } = {}): Promise<Simulation> {
  const seed = o.seed ?? 1;
  const sim = await Simulation.create({ course: 'endless', seed, aiTeammates: o.bots ?? 1, rng: mulberry32(seed) });
  sim.difficulty = o.difficulty ?? 'normal';
  if (o.toys) sim.toys = o.toys; // before the course is built
  sim.chunkSource = (s, i) => generateChunk(s, i, i === AT ? kinds : [], o.depth);
  sim.setCourse('endless', seed * 77);
  sim.start();
  startAt(sim, AT);
  sim.moverTime = o.clock ?? seed * 1.37;
  return sim;
}

/** Put the chair and everybody holding it somewhere, standing still. */
export function moveTeam(sim: Simulation, x: number, z: number): void {
  const c = sim.chair.translation();
  const [dx, dz] = [x - c.x, z - c.z];
  for (const b of [sim.chair, ...sim.players.map((p) => p.body)]) {
    const t = b.translation();
    b.setTranslation({ x: t.x + dx, y: t.y, z: t.z + dz }, true);
    b.setLinvel({ x: 0, y: 0, z: 0 }, true);
  }
}
