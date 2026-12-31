/**
 * Seesaws, trampolines and moving bridges: how often simulated teams get over them, and what happens on the way.
 * SIMULATED players (tests/support/profiles.ts): they compare tunings, they cannot say whether anything is fun.
 *
 *   npm run report:platforms
 *   … -- --seeds 6 --only tramp,trampBig --difficulty hard --json out.json
 */
import { writeFileSync } from 'node:fs';
import { DIFFICULTIES, type Difficulty } from '../src/config/difficulty';
import { PLATFORM_KINDS, type PlatformKind } from '../src/maps/Platforms';
import { PROFILES, type Profile } from '../tests/support/profiles';
import { crossing, sumUp, type Crossing } from '../tests/support/crossings';

const arg = (k: string, d: string) => (process.argv.includes(k) ? process.argv[process.argv.indexOf(k) + 1]! : d);
const kinds = arg('--only', PLATFORM_KINDS.join(',')).split(',') as PlatformKind[];
const levels = arg('--difficulty', Object.keys(DIFFICULTIES).join(',')).split(',') as Difficulty[];
const profiles = arg('--profile', Object.keys(PROFILES).join(',')).split(',') as Profile[];
const teams = arg('--team', '2,3,4').split(',').map(Number);
const seeds = +arg('--seeds', '4');
interface Row extends Crossing { difficulty: Difficulty; profile: Profile; team: number; seed: number }
const all: Row[] = [];
for (const kind of kinds)
  for (const difficulty of levels)
    for (const profile of profiles)
      for (const team of teams)
        for (let seed = 1; seed <= seeds; seed++) all.push({ ...(await crossing({ kind, profile, difficulty, bots: team - 1, seed })), difficulty, profile, team, seed });
if (arg('--json', '')) writeFileSync(arg('--json', ''), JSON.stringify(all));
const pc = (x: number) => `${(100 * x).toFixed(1)}%`;
const table = (title: string, first: string, rows: [string, (r: Row) => boolean][]) => {
  console.log(`\n### ${title}\n| ${first} | crossings | across first time | near-drops | saved | dropped | stuck | in the pond | time | waiting | most tilt, mean | most tilt, worst | landing off by |\n|${'---|'.repeat(13)}`);
  for (const [name, f] of rows) {
    const s = sumUp(all.filter(f));
    if (s.n) console.log(`| ${name} | ${s.n} | ${pc(s.through)} | ${pc(s.nearDrops)} | ${pc(s.saved)} | ${pc(s.dropped)} | ${pc(s.stuck)} | ${s.splashes.toFixed(2)} | ${s.time.toFixed(1)} s | ${s.waiting.toFixed(1)} s | ${s.tilt.toFixed(0)}° | ${s.tiltMax.toFixed(0)}° | ${s.landing ? `${s.landing.toFixed(2)} m (${s.landingMax.toFixed(2)})` : '–'} |`);
  }
};
table('Every platform', 'platform', [...kinds.map((k): [string, (r: Row) => boolean] => [k, (r) => r.kind === k]), ['all', () => true]]);
table('By difficulty', 'difficulty', levels.map((d) => [d, (r) => r.difficulty === d]));
table('By player', 'player', profiles.map((p) => [p, (r) => r.profile === p]));
table('By team', 'team', teams.map((t) => [`${t} carriers`, (r) => r.team === t]));
for (const d of levels) table(`${d}, every platform`, 'platform', kinds.map((k) => [k, (r) => r.kind === k && r.difficulty === d]));
const why = new Map<string, number>();
for (const r of all) for (const c of r.causes) why.set(`${r.kind} ${c}`, (why.get(`${r.kind} ${c}`) ?? 0) + 1);
console.log('\nWhy she was dropped:', [...why].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ×${n}`).join(', ') || 'never');
console.log(`Fastest anybody moved ${Math.max(...all.map((r) => r.topSpeed)).toFixed(1)} m/s, fastest the chair turned ${Math.max(...all.map((r) => r.topSpin)).toFixed(1)} rad/s, biggest difference between two people right after a throw ${Math.max(...all.map((r) => r.spread)).toFixed(3)} m/s.`);
