/**
 * The toy truck and the beach balls: as they were, with the limited push only, and as the game ships them. Same seeds,
 * same clock, same players. SIMULATED players: they compare tunings, they cannot say whether anything is fun.
 *
 *   npm run report:toys                          original, limited, final; everybody waits where they used to
 *   … -- --preset final --line                   …waits at the line on the ground
 *   … -- --seeds 16 --only truck --difficulty hard --json out.json
 */
import { writeFileSync } from 'node:fs';
import { DIFFICULTIES, type Difficulty } from '../src/config/difficulty';
import type { TemplateKind } from '../src/maps/Endless';
import { TOY_PRESETS, type ToyPreset } from '../src/dev/ToyPresets';
import { PROFILES, type Profile } from '../tests/support/profiles';
import { oldWait, summarise, trial, type Trial } from '../tests/support/trials';

const arg = (k: string, d: string) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1]! : d);
const presets = arg('--preset', Object.keys(TOY_PRESETS).join(',')).split(',') as ToyPreset[];
const kinds = arg('--only', 'truck,balls').split(',') as TemplateKind[];
const levels = arg('--difficulty', Object.keys(DIFFICULTIES).join(',')).split(',') as Difficulty[];
const seeds = +arg('--seeds', '16');
const line = process.argv.includes('--line');
interface Row { preset: ToyPreset; kind: string; difficulty: Difficulty; profile: Profile; bots: number; list: Trial[] }
const all: Row[] = [];
for (const preset of presets)
  for (const kind of kinds)
    for (const difficulty of levels)
      for (const profile of Object.keys(PROFILES) as Profile[])
        for (const bots of [1, 3]) {
          const list: Trial[] = [];
          for (let seed = 1; seed <= seeds; seed++) list.push(await trial({ kinds: [kind], profile, difficulty, bots, seed, prepare: (sim) => { sim.toys = TOY_PRESETS[preset]; }, chunk: line ? undefined : oldWait }));
          all.push({ preset, kind, difficulty, profile, bots, list });
        }
if (arg('--json', '')) writeFileSync(arg('--json', ''), JSON.stringify(all));
const pc = (x: number) => `${(100 * x).toFixed(1)}%`;
const table = (title: string, first: string, rows: [string, (r: Row) => boolean][]) => {
  console.log(`\n### ${title}\n| ${first} | tuning | crossings | collisions | near-drops | saved | dropped | grip lost* | most tilt* | recovery | time |\n|${'---|'.repeat(11)}`);
  for (const [name, f] of rows)
    for (const p of presets) {
      const l = all.filter((r) => r.preset === p && f(r)).flatMap((r) => r.list);
      const s = summarise(l);
      const e = summarise(l.filter((t) => t.touches > 0));
      console.log(`| ${name} | ${p} | ${s.n} | ${pc(s.touched)} | ${pc(s.emergency)} | ${pc(s.caught)} | ${pc(s.drop)} | ${pc(e.gripLoss)} | ${e.tilt.toFixed(0)}° | ${s.recovery.toFixed(1)} s | ${s.time.toFixed(1)} s |`);
    }
};
const people = (r: Row) => r.profile !== 'expert';
console.log(line ? 'Everybody waits at the painted line.' : 'Everybody waits where they used to.', '* = only crossings with a collision');
for (const kind of kinds) {
  table(`${kind}: everybody but the expert`, 'difficulty', [['all', (r) => r.kind === kind && people(r)], ...levels.map((d): [string, (r: Row) => boolean] => [d, (r) => r.kind === kind && r.difficulty === d && people(r)])]);
  table(`${kind}: by player`, 'player', (Object.keys(PROFILES) as Profile[]).map((q) => [q, (r) => r.kind === kind && r.profile === q]));
  table(`${kind}: by team`, 'team', [1, 3].map((b) => [`${b + 1} carriers`, (r) => r.kind === kind && r.bots === b && people(r)]));
}
