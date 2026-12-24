/**
 * Headless "feel" report: scripted manoeuvres + simulated players, printed as JSON.
 * These are SIMULATED players (scripts with reaction lag and mistakes), not people: they are for
 * comparing one tuning with another, never a substitute for the human playtests in docs/PLAYTEST.md.
 *
 *   npm run report:feel            # manoeuvres, careful autopilot, simulated novice per difficulty
 *   npm run report:feel -- quick   # manoeuvres only
 */
import { Simulation } from '../src/sim/Simulation';
import { Autopilot } from '../src/dev/Autopilot';
import { emptyInput, type PlayerInput } from '../src/core/types';
import type { Difficulty } from '../src/config/difficulty';

export function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Script = (t: number) => Partial<PlayerInput>;
const DT = 1 / 60;

/** Open ground (Endless chunk 0/1 corridor), grab and settle, then run the script. */
async function manoeuvre(ai: number, script: Script, seconds: number, start: { x?: number } = {}) {
  const sim = await Simulation.create({ aiTeammates: ai, course: 'endless', seed: 3, rng: mulberry32(5) });
  sim.start();
  // no Grandma surprises: this measures carrying only
  (sim.surprises as unknown as { cooldown: number }).cooldown = 1e9;
  for (let i = 0; i < 120; i++) sim.step([{ ...emptyInput(), grip: i === 0 }]);
  void start;
  let maxTilt = 0, maxStretch = 0, minGrip = 1, maxBotGap = 0, yaw = 0, maxSlip = 0, releases = 0;
  sim.events.on('release', ({ reason }) => { if (reason === 'grip' || reason === 'stretch') releases++; });
  const vz: number[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    const inp = { ...emptyInput(), ...script(i * DT) };
    sim.step([inp]);
    maxTilt = Math.max(maxTilt, sim.tiltDeg);
    maxSlip = Math.max(maxSlip, sim.grandma.slip);
    for (const p of sim.carriers()) {
      maxStretch = Math.max(maxStretch, p.stretch);
      minGrip = Math.min(minGrip, p.grip);
    }
    const me = sim.human.body.linvel();
    for (const p of sim.players) if (p.isAI) {
      const v = p.body.linvel();
      maxBotGap = Math.max(maxBotGap, Math.hypot(v.x - me.x, v.z - me.z));
    }
    const q = sim.chair.rotation();
    yaw = Math.max(yaw, Math.abs(2 * Math.atan2(q.y, q.w)) * 57.3);
    vz.push(sim.chair.linvel().z);
  }
  const r = (x: number) => Math.round(x * 100) / 100;
  return { maxTilt: r(maxTilt), maxStretch: r(maxStretch), minGrip: r(minGrip), maxBotGap: r(maxBotGap), maxYaw: r(yaw), maxSlip: r(maxSlip), releases, drops: sim.drops, vz };
}

const timeTo = (vz: number[], from: number, pred: (v: number) => boolean) => {
  for (let i = Math.round(from * 60); i < vz.length; i++) if (pred(vz[i]!)) return Math.round((i / 60 - from) * 100) / 100;
  return null;
};

export const MANOEUVRES: Record<string, [Script, number]> = {
  walkStart: [() => ({ moveZ: -1 }), 3],
  stopFromWalk: [(t) => ({ moveZ: t < 2 ? -1 : 0 }), 4],
  stopFromSprint: [(t) => ({ moveZ: t < 2 ? -1 : 0, sprint: t < 2 }), 4],
  reverseWalk: [(t) => ({ moveZ: t < 2 ? -1 : 1 }), 4],
  reverseSprint: [(t) => ({ moveZ: t < 2 ? -1 : 1, sprint: true }), 4],
  backwards: [(t) => ({ moveZ: t < 2 ? -1 : t < 2.6 ? 0 : 1 }), 5],
  corner90: [(t) => ({ moveZ: t < 2 ? -1 : 0, moveX: t < 2 ? 0 : 1 }), 3.6],
  cornerSprint: [(t) => ({ moveZ: t < 2 ? -1 : 0, moveX: t < 2 ? 0 : 1, sprint: true }), 3.3],
  weave: [(t) => ({ moveZ: -0.7, moveX: Math.sin(t * 2.2) }), 6],
  longSprint: [() => ({ moveZ: -1, sprint: true }), 3.2],
};

/**
 * A simulated first-timer: follows the autopilot's line but reacts late, forgets to steady most of
 * the time, sometimes misjudges a gap, and sprints when it feels like it.
 */
export function novice(sim: Simulation, rng: () => number, skill = 0.5) {
  const pilot = new Autopilot(sim);
  const lag = 0.28;
  const queue: PlayerInput[] = [];
  let steadyFrom = Infinity;
  let sprintUntil = 0;
  let nextWhim = 4;
  let wobble = 0;
  return (): PlayerInput => {
    const raw = pilot.input();
    const t = sim.realTime;
    if (t > nextWhim) {
      nextWhim = t + 3 + rng() * 6;
      if (rng() > skill) sprintUntil = t + 1 + rng() * 1.5;
      wobble = (rng() - 0.5) * 1.2 * (1 - skill);
    }
    const danger = sim.grandma.emergency || sim.tiltDeg > 14;
    if (danger && steadyFrom === Infinity) steadyFrom = t + 0.35 + rng() * (1.6 - skill);
    if (!danger && steadyFrom < t - 0.5) steadyFrom = Infinity;
    const out = { ...raw, stabilise: danger && t > steadyFrom };
    if (Math.hypot(out.moveX, out.moveZ) > 0.2) {
      out.moveX = Math.max(-1, Math.min(1, out.moveX + wobble));
      if (t < sprintUntil) out.sprint = true;
    } else if (raw.stabilise && rng() < (1 - skill) * 0.004) out.moveZ = -1; // walks out too early
    if (danger && t > steadyFrom) { out.moveX *= 0.3; out.moveZ *= 0.3; }
    queue.push(out);
    const past = queue.length > lag * 60 ? queue.shift()! : { ...emptyInput() };
    return { ...past, grip: raw.grip };
  };
}

export async function endlessRuns(kind: 'autopilot' | 'novice', difficulty: Difficulty, seeds: number[], seconds: number, ai = 1) {
  let dist = 0, drops = 0, time = 0, over = 0, catches = 0, emergencies = 0;
  const where: Record<string, number> = {};
  const causes: Record<string, number> = {};
  for (const seed of seeds) {
    const sim = await Simulation.create({ aiTeammates: ai, course: 'endless', seed, rng: mulberry32(seed) });
    sim.difficulty = difficulty;
    sim.start();
    sim.events.on('emergency', () => emergencies++);
    sim.events.on('caught', () => catches++);
    sim.events.on('fall', (e) => {
      const c = [...sim.chunks.values()].find((k) => sim.chair.translation().z <= k.z0 && sim.chair.translation().z > k.z1);
      const k = c?.templates.join('+') || 'start';
      where[k] = (where[k] ?? 0) + 1;
      const cause = (e as { cause?: string }).cause ?? '?';
      causes[cause] = (causes[cause] ?? 0) + 1;
    });
    const next = kind === 'autopilot' ? ((p) => () => p.input())(new Autopilot(sim)) : novice(sim, mulberry32(seed + 99));
    for (let i = 0; i < seconds * 60 && !sim.runOver; i++) {
      sim.step([next()]);
      if (sim.phase === 'failed' && !sim.runOver) sim.restartFromCheckpoint();
    }
    dist += sim.distance; drops += sim.drops; time += sim.time; over += sim.runOver ? 1 : 0;
  }
  const n = seeds.length;
  return { kind, difficulty, runs: n, meanDist: Math.round(dist / n), drops, dropsPer100m: +(drops / (dist / 100)).toFixed(2), mPerMin: Math.round(dist / (time / 60)), runOvers: over, emergencies, catches, causes, where };
}

async function main() {
  const quick = process.argv.includes('quick');
  for (const ai of [1, 3])
    for (const [name, [s, secs]] of Object.entries(MANOEUVRES)) {
      const { vz, ...m } = await manoeuvre(ai, s, secs);
      const extra: Record<string, number | null> = {};
      if (name === 'walkStart') extra.t90 = timeTo(vz, 0, (v) => v < -2.88);
      if (name.startsWith('stop')) extra.tStop = timeTo(vz, 2, (v) => v > -0.3);
      if (name.startsWith('reverse')) extra.tTurn = timeTo(vz, 2, (v) => v > 0);
      console.log(`team ${ai + 1} ${name.padEnd(15)}`, JSON.stringify({ ...m, ...extra }));
    }
  if (quick) return;
  const seeds = Array.from({ length: 12 }, (_, i) => 101 + i * 37);
  for (const d of ['easy', 'normal', 'hard'] as const) console.log(JSON.stringify(await endlessRuns('autopilot', d, seeds, 150)));
  for (const d of ['easy', 'normal', 'hard'] as const) console.log(JSON.stringify(await endlessRuns('novice', d, seeds, 150)));
}
if (process.argv.some((a) => a.includes('feel-report'))) void main();
