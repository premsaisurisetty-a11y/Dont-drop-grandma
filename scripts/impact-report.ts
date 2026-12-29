/**
 * What does each obstacle do to a team? Every obstacle is walked by six kinds of simulated player, on three difficulties,
 * with one and three bots. SIMULATED players: they compare tunings, they cannot say whether anything is fun.
 *
 *   npm run report:impact                                 the shipped tuning
 *   npm run report:impact -- --preset current,enhanced    several tunings (src/dev/ImpactPresets.ts)
 *   … --seeds 16 --only hammer,truck --profiles average,careless --difficulty normal --json out.json
 */
import { writeFileSync } from 'node:fs';
import { DIFFICULTIES, type Difficulty } from '../src/config/difficulty';
import { MACHINE_KINDS } from '../src/maps/Machines';
import type { TemplateKind } from '../src/maps/Endless';
import { PROFILES, type Profile } from '../tests/support/profiles';
import { summarise, trial, type Trial } from '../tests/support/trials';
import { PRESETS, type PresetName } from '../src/dev/ImpactPresets';

const arg = (k: string, d: string) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1]! : d);
const OLD = ['truck', 'lamp', 'balls', 'road'];
const kinds = arg('--only', [...OLD, ...MACHINE_KINDS].join(',')).split(',') as TemplateKind[];
const profiles = arg('--profiles', Object.keys(PROFILES).join(',')).split(',') as Profile[];
const levels = arg('--difficulty', Object.keys(DIFFICULTIES).join(',')).split(',') as Difficulty[];
const presets = arg('--preset', 'enhanced').split(',') as PresetName[];
const seeds = +arg('--seeds', '16');
const all: { preset: string; kind: string; profile: Profile; difficulty: Difficulty; bots: number; list: Trial[] }[] = [];
for (const preset of presets)
  for (const kind of kinds)
    for (const difficulty of levels)
      for (const profile of profiles)
        for (const bots of [1, 3]) {
          const list: Trial[] = [];
          for (let seed = 1; seed <= seeds; seed++) list.push(await trial({ kinds: [kind], profile, difficulty, bots, seed, prepare: (sim) => { sim.impact = PRESETS[preset]; } }));
          all.push({ preset, kind, profile, difficulty, bots, list });
        }
const file = arg('--json', '');
if (file) writeFileSync(file, JSON.stringify(all));
const pc = (x: number) => `${Math.round(100 * x)}%`;
const row = (head: string[], list: Trial[]) => {
  const s = summarise(list);
  console.log(`| ${[...head, pc(s.eventful), s.hits.toFixed(1), pc(s.gripLoss), `${s.tilt.toFixed(0)}°`, `${s.displaced.toFixed(2)} m`, pc(s.emergency), pc(s.caught), pc(s.drop), `${s.recovery.toFixed(1)} s`, `${s.time.toFixed(1)} s`, pc(s.stuck)].join(' | ')} |`);
};
const COLS = ['something happens', 'hits', 'grip lost', 'most tilt', 'off their place', 'near-drop', 'saved', 'dropped', 'recovery', '24 m in', 'stuck'];
const table = (title: string, first: string[], rows: [string[], Trial[]][]) => {
  console.log(`\n### ${title}\n| ${[...first, ...COLS].join(' | ')} |\n|${'---|'.repeat(first.length + COLS.length)}`);
  for (const [h, l] of rows) row(h, l);
};
const pick = (f: (x: (typeof all)[number]) => boolean) => all.filter(f).flatMap((x) => x.list);
const people = (x: { profile: Profile }) => x.profile !== 'expert';
for (const p of presets) {
  table(`${p}: each obstacle (everybody but the expert, all difficulties)`, ['obstacle'], kinds.map((k) => [[k], pick((x) => x.preset === p && x.kind === k && people(x))]));
  table(`${p}: machines by difficulty`, ['difficulty'], levels.map((d) => [[d], pick((x) => x.preset === p && !OLD.includes(x.kind) && x.difficulty === d && people(x))]));
  table(`${p}: machines by player`, ['player'], profiles.map((q) => [[q], pick((x) => x.preset === p && !OLD.includes(x.kind) && x.profile === q)]));
}
