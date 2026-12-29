/**
 * How long is there to cross each Endless machine, and how long is the wait? Pure geometry on the shared
 * clock (no physics): `npm run report:machines`. The physics version is tests/integration/machines.test.ts.
 */
import { DIFFICULTIES, type Difficulty } from '../src/config/difficulty';
import { MACHINES, MACHINE_KINDS, buildMachine, clearToCross } from '../src/maps/Machines';
import { chunkRng } from '../src/maps/Endless';

const row = (...c: (string | number)[]) => console.log(`| ${c.join(' | ')} |`);
row('Machine', 'Difficulty', 'Start late in the run', 'Moments you can set off (walking)', '…at a run', 'Longest opening (s)', 'Longest wait (s)');
row('---', '---', '---', '---', '---', '---', '---');
for (const kind of MACHINE_KINDS) {
  if (MACHINES[kind].family === 'belt') continue;
  for (const d of Object.keys(DIFFICULTIES) as Difficulty[])
    for (const level of [0, 1]) {
      let walk = 0, run = 0, n = 0, wait = 0, open = 0, shortest = Infinity;
      for (let i = 0; i < 24; i++) {
        const m = buildMachine(kind, 0, 'x', level, chunkRng(i, 9));
        const scale = DIFFICULTIES[d].machines;
        let blocked = 0, clear = 0, best = 0;
        for (let t = 0; t < 40; t += 0.1) {
          const ok = clearToCross(m, t, scale, m.zone.x, m.zone.z0, m.zone.z1);
          if (ok) { walk++; clear += 0.1; blocked = 0; } else { blocked += 0.1; clear = 0; }
          wait = Math.max(wait, blocked); best = Math.max(best, clear);
          if (clearToCross(m, t, scale, m.zone.x, m.zone.z0, m.zone.z1, 4.6)) run++;
          n++;
        }
        open = Math.max(open, best); shortest = Math.min(shortest, best);
      }
      row(kind, d, level ? 'yes' : 'no', `${Math.round((100 * walk) / n)}%`, `${Math.round((100 * run) / n)}%`, `${shortest.toFixed(1)}–${open.toFixed(1)}`, wait.toFixed(1));
    }
}
