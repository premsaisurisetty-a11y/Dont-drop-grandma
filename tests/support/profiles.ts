import { Autopilot } from '../../src/dev/Autopilot';
import { emptyInput, type PlayerInput } from '../../src/core/types';
import type { Simulation } from '../../src/sim/Simulation';
import type { Walker } from './walkers';

/**
 * Six kinds of simulated player, from "reads every sign" to "never looks". They exist to compare one tuning with
 * another. They are scripts, not people: they can show what happens to a team, never whether it is fun.
 */
export type Profile = 'expert' | 'careful' | 'average' | 'impatient' | 'clumsy' | 'careless';
export const PROFILES: Record<Profile, string> = {
  expert: 'waits for every opening, steadies at once',
  careful: 'waits, reacts after 0.25 s, steadies most of the time',
  average: 'waits, reacts after 0.3 s, sometimes misjudges or sprints',
  impatient: 'ignores six of ten openings and likes to sprint, steadies late',
  clumsy: 'waits, reacts after 0.45 s, wobbles, often forgets to steady',
  careless: 'never waits, never steadies until she is falling',
};

interface Habit { lag: number; wait: number; steadyAfter: [number, number]; steadies: number; wobble: number; sprints: number }
const HABITS: Record<Exclude<Profile, 'expert'>, Habit> = {
  careful: { lag: 0.25, wait: 1, steadyAfter: [0.3, 0.7], steadies: 0.95, wobble: 0.15, sprints: 0.05 },
  average: { lag: 0.3, wait: 0.92, steadyAfter: [0.35, 1.1], steadies: 0.85, wobble: 0.35, sprints: 0.25 },
  impatient: { lag: 0.25, wait: 0.4, steadyAfter: [0.5, 1.2], steadies: 0.8, wobble: 0.2, sprints: 0.6 },
  clumsy: { lag: 0.45, wait: 0.85, steadyAfter: [0.5, 1.6], steadies: 0.6, wobble: 0.6, sprints: 0.2 },
  careless: { lag: 0.2, wait: 0, steadyAfter: [0.6, 1.2], steadies: 0.7, wobble: 0.25, sprints: 0.2 },
};

export function player(profile: Profile, sim: Simulation, rng: () => number): Walker {
  const pilot = new Autopilot(sim);
  if (profile === 'expert') return () => pilot.input();
  const H = HABITS[profile];
  // forget some of the openings: whether to look is decided once per waiting place
  const inner = pilot as unknown as { route(): { waitFor?: (s: Simulation) => boolean }[] };
  const route = inner.route.bind(pilot);
  const seen = new WeakSet<object>();
  inner.route = () => {
    const list = route();
    for (const w of list) if (!seen.has(w)) (seen.add(w), w.waitFor && !(w as { moving?: boolean }).moving && rng() > H.wait && delete w.waitFor); // nobody forgets that they are on a moving bridge
    return list;
  };
  const queue: PlayerInput[] = [];
  let whim = 0, wobble = 0, sprintUntil = 0, trouble = false, steadyAt = Infinity, calm = 0;
  return () => {
    const t = sim.realTime;
    const raw = pilot.input();
    if (t > whim) {
      whim = t + 0.8 + rng() * 1.6;
      wobble = (rng() - 0.5) * 2 * H.wobble;
      if (rng() < H.sprints) sprintUntil = t + 0.6 + rng() * 1.2;
    }
    const bad = sim.grandma.emergency || sim.tiltDeg > 16;
    if (bad && !trouble) (trouble = true), (steadyAt = rng() < H.steadies ? t + H.steadyAfter[0] + rng() * (H.steadyAfter[1] - H.steadyAfter[0]) : t + 2.2);
    calm = bad ? 0 : calm + 1 / 60;
    if (calm > 0.4) trouble = false;
    const out = { ...raw, stabilise: (raw.stabilise && profile !== 'careless') || (trouble && t > steadyAt) };
    if (Math.hypot(out.moveX, out.moveZ) > 0.2) {
      out.moveX = Math.max(-1, Math.min(1, out.moveX + wobble));
      if (t < sprintUntil) out.sprint = true;
    }
    // "hold Q and stand still": people do let go of the arrows once they have understood
    if (trouble && t > steadyAt && sim.grandma.emergency) out.moveX = out.moveZ = 0;
    queue.push(out);
    const past = queue.length > H.lag * 60 ? queue.shift()! : emptyInput();
    return { ...past, grip: raw.grip };
  };
}
