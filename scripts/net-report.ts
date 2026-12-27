/**
 * How multiplayer behaves on good and bad connections: `npm run report:net`.
 * A SIMULATED network in simulated time (tests/support/NetSim.ts), so results repeat exactly. It is for comparing
 * versions; it is not a test over the internet. Latency is ONE WAY; a round trip (what games call "ping") is double.
 */
import { carryTogether } from '../tests/support/netrun';
import { takeSnapshot } from '../src/multiplayer/Snapshot';
import type { Line } from '../tests/support/NetSim';

const lines: [string, Line, number][] = [
  ['no delay', { oneWayMs: 0 }, 2],
  ['50 ms one way (100 ms ping)', { oneWayMs: 50 }, 2],
  ['100 ms one way (200 ms ping)', { oneWayMs: 100 }, 2],
  ['200 ms one way (400 ms ping)', { oneWayMs: 200 }, 2],
  ['300 ms one way (600 ms ping)', { oneWayMs: 300 }, 2],
  ['50 ms, 1% lost', { oneWayMs: 50, loss: 0.01 }, 2],
  ['50 ms, 5% lost', { oneWayMs: 50, loss: 0.05 }, 2],
  ['50 ms, 10% lost', { oneWayMs: 50, loss: 0.1 }, 2],
  ['50 ms + 0..50 ms jitter', { oneWayMs: 50, jitterMs: 50 }, 2],
  ['50 ms + 0..150 ms jitter', { oneWayMs: 50, jitterMs: 150 }, 2],
  ['ordered channel, 1% lost', { oneWayMs: 50, loss: 0.01, oneOrderedChannel: true }, 2],
  ['ordered channel, 5% lost', { oneWayMs: 50, loss: 0.05, oneOrderedChannel: true }, 2],
  ['ordered channel, 10% lost', { oneWayMs: 50, loss: 0.1, oneOrderedChannel: true }, 2],
  ['3 players, 100 ms', { oneWayMs: 100 }, 3],
  ['4 players, 100 ms', { oneWayMs: 100 }, 4],
];
console.log(`${'connection'.padEnd(30)} behind ms (worst)  jump m  freezes  error m  host up kB/s  guest up kB/s`);
let peersOf4: Awaited<ReturnType<typeof carryTogether>> | null = null;
for (const [name, line, players] of lines) {
  const run = await carryTogether(line, players, 60);
  const r = run.report;
  if (players === 4) peersOf4 = run;
  console.log(`${name.padEnd(30)} ${String(r.behindMs.median).padStart(6)} (${String(r.behindMs.worst).padStart(4)})      ${r.jump.toFixed(2).padStart(6)}  ${String(r.freezes).padStart(7)}  ${r.error.toFixed(3).padStart(7)}  ${r.hostKBs.toFixed(1).padStart(12)}  ${r.guestUpKBs.toFixed(2).padStart(13)}`);
}
const s = takeSnapshot(peersOf4!.peers[0]!.sim) as unknown as Record<string, unknown>;
const whole = JSON.stringify({ t: 'SNAP', s }).length;
const parts = Object.entries(s).map(([k, v]) => [k, JSON.stringify(v).length + k.length + 4] as const).sort((a, b) => b[1] - a[1]);
console.log(`\nA four-player snapshot is ${whole} bytes, 20 times a second to each guest. Biggest parts: ${parts.slice(0, 6).map(([k, n]) => `${k} ${n}`).join(', ')}.`);
console.log(`Parts that hardly ever change (sd co cp dr cc ck ro ds w): ${parts.filter(([k]) => ['sd', 'co', 'cp', 'dr', 'cc', 'ck', 'ro', 'ds', 'w'].includes(k)).reduce((a, [, n]) => a + n, 0)} bytes.`);
