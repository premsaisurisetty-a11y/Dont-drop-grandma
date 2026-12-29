import { chunkStart, generateChunk, type ChunkDef, type TemplateKind } from '../../src/maps/Endless';
import { Simulation } from '../../src/sim/Simulation';
import type { Difficulty } from '../../src/config/difficulty';
import { player, type Profile } from './profiles';
import { mulberry32 } from './sim';
import { isToy, toyHalf, toyPass } from '../../src/maps/Toys';
import { TUNING as T } from '../../src/config/tuning';
import { AT, END } from './machines';
import { startAt } from './walkers';

/** One team walks through one obstacle once. Everything here is read off the simulation, nothing is estimated. */
export interface Trial {
  through: boolean;
  dropped: boolean;
  /** a hit, a push, a soaking or a tilt over 15°: something happened */
  eventful: boolean;
  hits: number;
  /** runs of a toy truck or ball that ran into somebody or the chair, by shape alone, so it means the same for every tuning */
  touches: number;
  emergencies: number;
  catches: number;
  /** lowest grip of anybody, 0 = a hand came off */
  minGrip: number;
  maxTilt: number;
  /** furthest anybody was from their place at the chair (m) */
  displaced: number;
  /** s from the first trouble until everybody holds on, level and with grip to spare; only when they got that far */
  recovery: number | null;
  /** s for the 24 m section, when they got through */
  time: number | null;
  causes: string[];
}

export interface TrialSetup { kinds: TemplateKind[]; profile: Profile; difficulty: Difficulty; bots: number; seed: number; prepare?: (sim: Simulation) => void; chunk?: (c: ChunkDef) => ChunkDef }

export async function trial(s: TrialSetup): Promise<Trial> {
  const rng = mulberry32(s.seed * 31 + 7);
  const sim = await Simulation.create({ course: 'endless', seed: s.seed, aiTeammates: s.bots, rng: mulberry32(s.seed) });
  sim.difficulty = s.difficulty;
  s.prepare?.(sim);
  sim.chunkSource = (seed, i) => (s.chunk ?? ((c) => c))(generateChunk(seed, i, i === AT ? s.kinds : []));
  sim.setCourse('endless', s.seed * 77);
  sim.start();
  startAt(sim, AT);
  sim.moverTime = s.seed * 0.83 + s.bots;
  const t: Trial = { through: false, dropped: false, eventful: false, hits: 0, touches: 0, emergencies: 0, catches: 0, minGrip: 1, maxTilt: 0, displaced: 0, recovery: null, time: null, causes: [] };
  sim.events.on('knockback', () => t.hits++);
  sim.events.on('bonk', () => t.hits++);
  sim.events.on('emergency', () => t.emergencies++);
  sim.events.on('caught', () => t.catches++);
  sim.events.on('fall', (f) => t.causes.push(`${f.cause}:${f.what ?? ''}`));
  const place = sim.players.map((p) => p.handle);
  const walk = player(s.profile, sim, rng);
  const met = new Set<string>();
  let trouble = -1, times: number[] = [];
  for (let i = 0; i < 60 * 60; i++) {
    sim.step([walk(sim)]);
    if (sim.phase === 'falling') { t.dropped = true; break; }
    for (const m of sim.movers) if (isToy(m.def) && meets(sim, m)) met.add(`${m.def.name} ${toyPass(m.def, sim.moverTime, sim.toyPace)}`);
    t.maxTilt = Math.max(t.maxTilt, sim.tiltDeg);
    const on = sim.carriers().length === sim.players.length;
    let far = 0, grip = 1;
    sim.players.forEach((p, k) => {
      place[k] = p.handle ?? place[k]!;
      const spot = sim.standSpot(place[k]!);
      const b = p.body.translation();
      far = Math.max(far, Math.hypot(b.x - spot.x, b.z - spot.z));
      grip = Math.min(grip, p.handle ? p.grip : 0);
    });
    if (i > 30) { t.displaced = Math.max(t.displaced, far); t.minGrip = Math.min(t.minGrip, grip); }
    const bad = !on || sim.tiltDeg > 15 || sim.grandma.emergency || grip < 0.4;
    if (bad && trouble < 0 && i > 30) trouble = i;
    if (trouble >= 0 && on && sim.tiltDeg < 6 && !sim.grandma.emergency && grip > 0.5) { times.push((i - trouble) / 60); trouble = -1; }
    if (sim.chair.translation().z < END && sim.carriers().length && !sim.grandma.emergency) { t.through = true; t.time = i / 60; break; }
  }
  t.touches = met.size;
  t.eventful = t.hits > 0 || t.touches > 0 || t.maxTilt > 15 || t.emergencies > 0;
  if (times.length) t.recovery = times.reduce((a, b) => a + b, 0) / times.length;
  return t;
}

/** Does a toy overlap a carrier or the chair on the ground plan right now? */
export function meets(sim: Simulation, m: Simulation['movers'][number]): boolean {
  const at = m.body.translation();
  const [hx, hz] = toyHalf(m.def);
  const over = (x: number, z: number, w: number, l: number) => Math.abs(at.x - x) < hx + w && Math.abs(at.z - z) < hz + l;
  const c = sim.chair.translation();
  return (c.y < 1.29 && over(c.x, c.z, 0.55, 1.15)) || sim.players.some((p) => { const b = p.body.translation(); return b.y < 1.67 && over(b.x, b.z, T.player.radius, T.player.radius); });
}

/** Where the team waited for the toys before there was a line on the ground, and what they waited for: for fair comparisons. */
export function oldWait(c: ChunkDef): ChunkDef {
  const path = c.path.map((p) => {
    const zone = p.wait?.kind === 'toys' ? c.toys.find((t) => t.name === (p.wait as { zone: string }).zone)! : null;
    if (!zone) return p;
    const truck = zone.what === 'truck';
    return { ...p, z: Math.max(...zone.lanes) + (truck ? 4.3 : 3.55), wait: truck ? { kind: 'sweep' as const, mover: `${zone.name} truck`, min: 2.2 } : { kind: 'band' as const, mover: `${zone.name} ballA`, min: 1.6, max: 3.2 } };
  });
  return { ...c, path };
}

export const SECTION = Math.abs(chunkStart(AT) - END);

export interface Summary { n: number; eventful: number; hits: number; touched: number; emergency: number; caught: number; drop: number; stuck: number; gripLoss: number; tilt: number; displaced: number; recovery: number; time: number }
export function summarise(list: Trial[]): Summary {
  const n = list.length;
  const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
  const em = list.reduce((a, t) => a + t.emergencies, 0);
  return {
    n,
    eventful: mean(list.map((t) => +t.eventful)),
    hits: mean(list.map((t) => t.hits)),
    touched: mean(list.map((t) => +(t.touches > 0))),
    emergency: mean(list.map((t) => +(t.emergencies > 0))),
    caught: em ? list.reduce((a, t) => a + t.catches, 0) / em : 0,
    drop: mean(list.map((t) => +t.dropped)),
    stuck: mean(list.map((t) => +(!t.through && !t.dropped))),
    gripLoss: mean(list.map((t) => 1 - t.minGrip)),
    tilt: mean(list.map((t) => t.maxTilt)),
    displaced: mean(list.map((t) => t.displaced)),
    recovery: mean(list.flatMap((t) => (t.recovery === null ? [] : [t.recovery]))),
    time: mean(list.flatMap((t) => (t.time === null ? [] : [t.time]))),
  };
}
