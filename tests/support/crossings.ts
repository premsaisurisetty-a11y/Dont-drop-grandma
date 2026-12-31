import { generateChunk, type TemplateKind } from '../../src/maps/Endless';
import { FERRY, type PlatformKind } from '../../src/maps/Platforms';
import { Simulation } from '../../src/sim/Simulation';
import type { Difficulty } from '../../src/config/difficulty';
import { player, type Profile } from './profiles';
import { mulberry32 } from './sim';
import { AT, END } from './machines';
import { startAt } from './walkers';

/** One simulated team goes over one platform once. Everything is read off the simulation; nothing here is a human playtest. */
export interface Crossing {
  kind: string;
  through: boolean;
  dropped: boolean;
  causes: string[];
  nearDrops: number;
  saves: number;
  time: number;
  /** s spent (nearly) standing still because the platform was not ready */
  waiting: number;
  maxTilt: number;
  /** …while the platform moves, or in the air */
  shaken: number;
  minGrip: number;
  splashes: number;
  /** m between the middle of the landing mat and where the chair came down, for every landing */
  landings: number[];
  /** highest the chair got above where it is carried (m) */
  high: number;
  /** fastest anything of the team moved (m/s) and turned (rad/s): a sign of things exploding */
  topSpeed: number;
  topSpin: number;
  /** biggest difference between the vertical speeds of two people right after a throw (m/s) */
  spread: number;
}

export interface CrossingSetup {
  kind: PlatformKind | TemplateKind;
  profile: Profile;
  difficulty: Difficulty;
  bots: number;
  seed: number;
  prepare?: (sim: Simulation) => void;
  seconds?: number;
  each?: (sim: Simulation, tick: number) => void;
}

export async function crossing(s: CrossingSetup): Promise<Crossing> {
  const rng = mulberry32(s.seed * 31 + 7);
  const sim = await Simulation.create({ course: 'endless', seed: s.seed, aiTeammates: s.bots, rng: mulberry32(s.seed) });
  sim.difficulty = s.difficulty;
  s.prepare?.(sim);
  sim.chunkSource = (seed, i) => generateChunk(seed, i, i === AT ? [s.kind] : []);
  sim.setCourse('endless', s.seed * 77);
  sim.start();
  startAt(sim, AT);
  const c: Crossing = { kind: s.kind, through: false, dropped: false, causes: [], nearDrops: 0, saves: 0, time: 0, waiting: 0, maxTilt: 0, shaken: 0, minGrip: 1, splashes: 0, landings: [], high: 0, topSpeed: 0, topSpin: 0, spread: 0 };
  let to: { x: number; z: number } | null = null;
  sim.events.on('emergency', () => c.nearDrops++);
  sim.events.on('caught', () => c.saves++);
  sim.events.on('fall', (f) => c.causes.push(`${f.cause}:${f.what ?? ''}`));
  sim.events.on('platform', (e) => {
    if (e.what === 'splash') c.splashes++;
    if (e.what === 'launch') to = sim.platforms.flight?.to ?? null;
    if (e.what === 'land' && to) c.landings.push(Math.hypot(sim.chair.translation().x - to.x, sim.chair.translation().z - to.z));
  });
  const walk = player(s.profile, sim, rng);
  const limit = (s.seconds ?? 90) * 60;
  for (let i = 0; i < limit; i++) {
    sim.step([walk(sim)]);
    s.each?.(sim, i);
    c.time = i / 60;
    if (sim.phase === 'falling') { c.dropped = true; break; }
    c.maxTilt = Math.max(c.maxTilt, sim.tiltDeg);
    if (sim.platforms.brace()) c.shaken = Math.max(c.shaken, sim.tiltDeg);
    const p = sim.chair.translation();
    c.high = Math.max(c.high, p.y - 0.92);
    const w = sim.chair.angvel();
    c.topSpin = Math.max(c.topSpin, Math.hypot(w.x, w.y, w.z));
    for (const b of [sim.chair, ...sim.players.map((q) => q.body)]) {
      const v = b.linvel();
      c.topSpeed = Math.max(c.topSpeed, Math.hypot(v.x, v.y, v.z));
    }
    if (sim.platforms.flight && sim.platforms.flight.t < 0.25) {
      const v = sim.players.filter((q) => sim.platforms.flight!.riders.has(q.id)).map((q) => q.body.linvel().y);
      c.spread = Math.max(c.spread, Math.max(...v) - Math.min(...v));
    }
    if (i > 30) for (const q of sim.players) if (q.handle) c.minGrip = Math.min(c.minGrip, q.grip);
    const ferry = sim.platforms.list.find((r) => r.def.type === 'ferry');
    if (ferry && ferry.state.phase <= FERRY.coming && sim.chairSpeed < 0.4 && i > 40) c.waiting += 1 / 60;
    if (p.z < END && sim.carriers().length && !sim.grandma.emergency) { c.through = true; break; }
  }
  return c;
}

export interface CrossingSummary { n: number; through: number; dropped: number; stuck: number; nearDrops: number; saved: number; time: number; waiting: number; tilt: number; tiltMax: number; splashes: number; landing: number; landingMax: number; grip: number }
export function sumUp(list: Crossing[]): CrossingSummary {
  const n = list.length || 1;
  const mean = (f: (c: Crossing) => number, l = list) => (l.length ? l.reduce((a, c) => a + f(c), 0) / l.length : 0);
  const done = list.filter((c) => c.through);
  const lands = list.flatMap((c) => c.landings);
  const near = list.reduce((a, c) => a + c.nearDrops, 0);
  return {
    n: list.length, through: done.length / n, dropped: list.filter((c) => c.dropped).length / n, stuck: list.filter((c) => !c.dropped && !c.through).length / n,
    nearDrops: list.filter((c) => c.nearDrops > 0).length / n, saved: near ? list.reduce((a, c) => a + c.saves, 0) / near : 0,
    time: mean((c) => c.time, done), waiting: mean((c) => c.waiting, done), tilt: mean((c) => c.maxTilt), tiltMax: Math.max(0, ...list.map((c) => c.maxTilt)),
    splashes: mean((c) => c.splashes), landing: lands.length ? lands.reduce((a, b) => a + b, 0) / lands.length : 0, landingMax: Math.max(0, ...lands), grip: mean((c) => c.minGrip),
  };
}
