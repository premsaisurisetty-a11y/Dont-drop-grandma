// The arithmetic behind the results page, checked with numbers worked out by hand. Run: node --test device-testing/results.test.mjs
// Everybody in here is made up. Nothing of this is a result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXPORTS, FAMILIES, NOTES, OBSTACLES, cell, deviceRows, distanceRows, dropRows, frames, median, noteRows, obstacleRows, playerRow, reason, runRows, shareable, teamRows, totals } from './results.mjs';
import { buildState } from './build-check.mjs';
import { NETWORK_TESTS } from './network-tests.mjs';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** the names in `export const MACHINES: … = { hammer: {…}, … }` */
const kinds = (file, list) => { const t = readFileSync(new URL(`../src/maps/${file}.ts`, import.meta.url), 'utf8').split(`export const ${list}:`)[1].split('\n};')[0]; return [...t.matchAll(/^ {2}(\w+): \{ family/gm)].map((m) => m[1]); };

const run = (x = {}) => ({ begun: 'first', pressedHere: true, start: 0, route: 'endless', difficulty: 'normal', online: false, host: null, match: null, tutorial: false, seconds: 100, metres: 200, drops: 0, saves: 0, emergencies: 0, teams: { '1+1': { seconds: 100, metres: 200, drops: 0, saves: 0 } }, ended: 'over', ...x });
const drop = (x = {}) => ({ t: 10, run: 1, metres: 50, obstacle: 'road', cause: 'traffic', what: 'car', missedCatch: true, tilt: 50, people: 1, bots: 1, practice: false, ...x });
const visit = (x = {}) => ({ visit: 'a', startedAt: '2027-01-02T10:00:00', build: 'b', device: { kind: 'phone', system: 'Android', browser: 'Chrome 150', graphics: 'Mali', software: false, screen: '800x360 at 3' }, loadingSeconds: 4, played: true, playedAt: 5, activeSeconds: 300, playingSeconds: 250, understoodSeconds: 20, firstGrabSeconds: 8, firstCheckpointSeconds: 60, tutorial: 'done', emergencies: 3, saves: 2, continues: 1, runs: [run()], drops: [], obstacles: {}, frames: { hist: [], ms: 0, worst: 0, over50: 0, over100: 0, freezes: 0 }, fpsByMinute: [], errors: [], ...x });
const person = (id, x = {}) => ({ id, source: 'human', session: 'full', joined: '2027-01-02T09:59:00', visits: [visit()], feedback: null, notes: [], nextday: null, ...x });

test('nobody has played: everything is empty, nothing is invented', () => {
  const t = totals([]);
  assert.equal(t.testers, 0); assert.equal(t.sessionMean, null); assert.equal(t.dropsPerKm, null); assert.equal(t.ratings.enjoyment.value, null);
  for (const k of ['tutorialDone', 'checkpoint', 'replay', 'nextDay', 'knewWhy']) assert.deepEqual(t[k], { yes: 0, of: 0, percent: null }, k);
  const only = playerRow(person('P01', { visits: [visit({ played: false, runs: [] })] }));
  assert.equal(only.drops, null); assert.equal(only.sessionSeconds, null); assert.equal(only.tutorial, null); assert.equal(only.enjoyment, null);
  for (const f of Object.values(EXPORTS)) assert.match(f([]), /^\ufeff"/);
});

test('average and median session: 100, 200 and 900 seconds', () => {
  const t = totals([100, 200, 900].map((s, i) => person(`P0${i + 1}`, { visits: [visit({ activeSeconds: s })] })));
  assert.equal(t.sessionMean, 400); assert.equal(t.sessionMedian, 200); assert.equal(t.enough, false);
  assert.equal(median([1, 2, 3, 10]), 2.5); assert.equal(median([null, 7]), 7);
});

test('times count from the very first PLAY, also when the page was loaded again', () => {
  const p = person('P01', { visits: [visit({ visit: 'b', startedAt: '2027-01-02T10:10:00', activeSeconds: 100, firstGrabSeconds: 3, firstCheckpointSeconds: 40 }), visit({ activeSeconds: 30, understoodSeconds: null, firstGrabSeconds: 12, firstCheckpointSeconds: null })] });
  const r = playerRow(p);
  assert.equal(r.firstGrabSeconds, 12); assert.equal(r.firstCheckpointSeconds, 70); assert.equal(r.understoodSeconds, 50); assert.equal(r.sessionSeconds, 130);
});

test('another day is another day, not a longer session', () => {
  const r = playerRow(person('P01', { visits: [visit(), visit({ visit: 'b', startedAt: '2027-01-03T10:00:00', activeSeconds: 999 })] }));
  assert.equal(r.sessionSeconds, 300); assert.equal(r.otherDays, 1);
});

test('tutorial: done, skipped, not finished, not offered', () => {
  const p = ['done', 'skipped', 'running', 'off'].map((tutorial, i) => person(`P0${i + 1}`, { visits: [visit({ tutorial })] }));
  assert.deepEqual(p.map((x) => playerRow(x).tutorial), ['done', 'skipped', 'not finished', 'not offered']);
  assert.deepEqual(totals(p).tutorialDone, { yes: 1, of: 3, percent: 33 });
});

test('playing again counts only after a finished run, and only if nobody asked', () => {
  const again = (x, notes = []) => person('P01', { notes, visits: [visit({ runs: [run(), run({ begun: 'again', start: 120, ...x })] })] });
  assert.equal(playerRow(again({})).voluntaryRestarts, 1);
  assert.equal(playerRow(again({ pressedHere: false })).voluntaryRestarts, 0, 'a friend pressed it');
  // PLAY 5 s after the page opened, the second run 120 s after PLAY: 10:02:05
  const told = (at) => [{ at: new Date(at).toISOString(), code: 'told' }];
  assert.equal(playerRow(again({}, told('2027-01-02T10:01:50'))).voluntaryRestarts, 0, 'asked 15 s before');
  assert.equal(playerRow(again({}, told('2027-01-02T10:01:00'))).voluntaryRestarts, 1, 'that note was about something else');
  const t = totals([again({}), person('P02'), person('P03', { visits: [visit({ runs: [run({ ended: 'menu' })] })] })]);
  assert.deepEqual(t.replay, { yes: 1, of: 2, percent: 50 }); assert.equal(t.neverFinished, 1);
  assert.equal(playerRow(person('P01', { visits: [visit({ runs: [run({ ended: 'restarted' }), run({ begun: 'restart' })] })] })).voluntaryRestarts, 0, 'starting over in the middle is something else');
});

test('drops per km: 3 drops on 1,500 m are 2, and 400 m are too little to say', () => {
  const p = person('P01', { visits: [visit({ runs: [run({ metres: 1500, drops: 3, teams: { '1+1': { seconds: 600, metres: 1500, drops: 3, saves: 0 } } })], drops: [drop(), drop(), drop(), drop({ practice: true })] })] });
  assert.equal(totals([p]).dropsPerKm, 2); assert.equal(playerRow(p).dropsPerKm, 2); assert.equal(playerRow(p).drops, 3); assert.equal(playerRow(p).practiceDrops, 1);
  assert.equal(totals([person('P01', { visits: [visit({ runs: [run({ metres: 400, drops: 2, teams: { '1+1': { seconds: 60, metres: 400, drops: 2, saves: 0 } } })] })] })]).dropsPerKm, null);
});

test('one game of three people counts once, with the host’s numbers', () => {
  const of3 = (id, host, metres) => person(id, { visits: [visit({ visit: id.toLowerCase(), runs: [run({ online: true, host, match: 'm1', metres, drops: 2, teams: { '3+0': { seconds: 300, metres, drops: 2, saves: 1 }, '2+1': { seconds: 60, metres: 0, drops: 0, saves: 0 } } })], drops: [drop({ metres: 120 }), drop({ metres: 700 })] })] });
  const p = [of3('P01', false, 990), of3('P02', true, 1000), of3('P03', false, 980)], t = teamRows(p);
  assert.deepEqual(runRows(p).map((r) => r.counted), ['no', 'yes', 'no']);
  assert.deepEqual(t.map((x) => [x.team, x.people, x.bots, x.games, x.metres, x.drops, x.dropsPerKm]), [[3, 3, 0, 1, 1000, 2, 2], [3, 2, 1, 1, 0, 0, null]]);
  assert.equal(totals(p).drops, 2); assert.equal(playerRow(p[0]).mostPeopleTogether, 3);
  assert.deepEqual(distanceRows(p).map((d) => [d.reached, d.metres, d.drops]), [[1, 100, 0], [1, 150, 1], [1, 250, 0], [1, 500, 1], [0, 0, 0]]);
});

test('the metres of the tutorial are not counted twice', () => {
  const p = person('P01', { visits: [visit({ runs: [run({ tutorial: true, metres: 40, ended: 'tutorial' }), run({ begun: 'after tutorial', from: 40, metres: 240 })] })] });
  assert.equal(playerRow(p).metres, 240); assert.equal(playerRow(p).furthestMetres, 240);
  assert.deepEqual(distanceRows([p]).slice(0, 2).map((d) => d.metres), [60, 140]);
});

test('speed: 990 pictures of 16 ms and 10 of 100 ms', () => {
  const hist = Array(251).fill(0); hist[16] = 990; hist[100] = 10;
  const one = { hist, ms: 990 * 16 + 1000, worst: 100, over50: 10, over100: 0, freezes: 1 }, f = frames([one]);
  assert.equal(f.fps, 59.4); assert.equal(f.low, 10); assert.equal(f.worstMs, 100); assert.equal(f.spikesPerMinute, 35.6); assert.equal(f.freezes, 1);
  assert.equal(frames([one, one]).fps, 59.4); assert.equal(frames([one, one]).freezes, 2); assert.equal(frames([]), null); assert.equal(frames([null]), null);
  const d = deviceRows([person('P01', { visits: [visit({ frames: one })] }), person('P02', { visits: [visit({ frames: one })] }), person('P03')]);
  assert.equal(d.length, 1); assert.equal(d[0].players, 'P01, P02');
  const marked = person('P01', { visits: [visit({ frames: one })], feedback: { by: 'player', graphics: 7 } });
  assert.equal(deviceRows([marked])[0].graphicsChip, 'Mali'); assert.equal(playerRow(marked).graphics, 7, 'the mark for the graphics is something else than the chip');
});

test('obstacles: time, waiting, drops and your notes end up at the right one', () => {
  const p = person('P01', { visits: [visit({ obstacles: { bridgeTwo: { met: 2, seconds: 50, waited: 30, longestWait: 20 }, road: { met: 10, seconds: 60, waited: 10, longestWait: 4 } }, drops: [drop(), drop({ practice: true }), drop({ obstacle: 'bridgeTwo', cause: 'platform', what: 'ride' })] })], notes: [{ at: '2027-01-02T10:01:00', code: 'bored', words: '', context: { t: 50, metres: 460.4, obstacle: 'bridgeTwo', drops: 1 } }, { at: '2027-01-02T10:01:00', code: null, words: 'sighs', context: null }] });
  const o = Object.fromEntries(obstacleRows([p]).map((r) => [r.key, r]));
  assert.deepEqual([o.bridgeTwo.obstacle, o.bridgeTwo.secondsEach, o.bridgeTwo.waitedEach, o.bridgeTwo.longestWait, o.bridgeTwo.drops, o.bridgeTwo.bored, o.bridgeTwo.dropsPer100], ['Two-stage bridge', 25, 15, 20, 1, 1, null]);
  assert.equal(o.road.drops, 1); assert.equal(o.road.dropsPer100, 10);
  assert.deepEqual(noteRows([p]).map((n) => [n.note, n.metres, n.obstacle]), [['Bored or waiting', 460, 'Two-stage bridge'], ['', null, null]]);
  assert.deepEqual(dropRows([p]).map((d) => d.reason), ['Hit by a car', 'Hit by a car', 'Shaken by a bridge']);
});

test('marks, favourites and the next day', () => {
  const p = [[9, 'trampolines', 'yes'], [6, 'trampolines', 'no'], [null, 'none', 'no answer']].map(([enjoyment, favourite, played], i) => person(`P0${i + 1}`, { feedback: { by: 'player', enjoyment, favourite, unfair: null }, nextday: { played, times: null, words: '' } })), t = totals([...p, person('P04')]);
  assert.deepEqual(t.ratings.enjoyment, { value: 7.5, median: 7.5, of: 2 }); assert.equal(t.feedback, 3);
  assert.deepEqual(t.favourite, [{ key: 'trampolines', n: 2 }]); assert.deepEqual(t.unfair, []);
  assert.deepEqual(t.nextDay, { yes: 1, of: 2, percent: 50 }, 'no answer is not a no');
});

test('Excel: quotes, line breaks, and nothing that runs as a formula', () => {
  assert.equal(cell('=SUM(1)'), '"\'=SUM(1)"'); assert.equal(cell('a "b"\nc'), '"a ""b"" c"'); assert.equal(cell(-3), '"-3"'); assert.equal(cell('-3'), '"-3"'); assert.equal(cell('+91 no'), '"\'+91 no"'); assert.equal(cell(null), '""'); assert.equal(cell(0), '"0"');
  const text = EXPORTS.players([person('P01', { feedback: { by: 'player', funniest: 'దాదీ, "haha"' } })]), [head, row] = text.slice(1).trim().split('\r\n');
  const cells = (line) => line.match(/"(?:[^"]|"")*"(?=,|$)/g).length;
  assert.equal(cells(head), cells(row)); assert.ok(row.includes('దాదీ, ""haha""')); assert.ok(head.includes('"source"'));
});

test('the kit knows every obstacle the game has', () => {
  const all = [...kinds('Machines', 'MACHINES'), ...kinds('Platforms', 'PLATFORMS')];
  assert.equal(all.length, 25); for (const k of all) assert.ok(OBSTACLES[k], k);
  for (const [, family] of Object.values(OBSTACLES)) assert.ok(FAMILIES[family] || ['story', 'open'].includes(family), family);
  assert.equal(reason({ cause: 'hazard', what: 'lamp' }), 'Hit by the lamp'); assert.equal(reason({ cause: 'collision', what: 'c4 baskets' }), 'Chair bumped into something');
  assert.ok(Object.keys(NOTES).length >= 10); assert.equal(new Set(NETWORK_TESTS.map((t) => t.id)).size, NETWORK_TESTS.length);
});

test('the file to send holds no time of day, no graphics chip, and written answers only when asked for', () => {
  const p = [person('P01', { feedback: { by: 'player', enjoyment: 8, funniest: 'SECRET one' }, notes: [{ id: 'a', at: '2027-01-02T10:01:00.000Z', code: 'laughed', words: 'SECRET two', context: null }], nextday: { played: 'yes', times: 2, words: 'SECRET three' }, visits: [visit({ runs: [run({ match: 'ROOMCODE' })], drops: [drop()] })] })];
  const net = [{ id: 'two', test: 'Two players', answer: 'PASS', devices: 'SECRET four', words: 'SECRET five', at: '2027-01-02T11:00:00.000Z' }];
  const without = JSON.stringify(shareable(p, 'human', net, false)), full = shareable(p, 'human', net, true), all = JSON.stringify(full);
  for (const t of [without, all]) { assert.doesNotMatch(t, /T\d\d:\d\d/); assert.doesNotMatch(t, /Mali|ROOMCODE|800x360/); }
  assert.doesNotMatch(without, /SECRET/); for (const w of ['one', 'two', 'three', 'four', 'five']) assert.match(all, new RegExp(`SECRET ${w}`), w);
  assert.equal(full.players[0].enjoyment, 8); assert.equal(full.players[0].joined, '2027-01-02'); assert.match(full.fewerThanFive, /^yes/);
  assert.match(shareable([], 'simulated', [], false).what, /SIMULATED/);
});

test('an old build is noticed, whatever was changed after it', () => {
  const root = mkdtempSync(join(tmpdir(), 'ddg-build-')), put = (f, at) => { mkdirSync(join(root, f, '..'), { recursive: true }); writeFileSync(join(root, f), 'x'); utimesSync(join(root, f), at, at); };
  try {
    put('src/a/b.ts', 100); put('index.html', 100); assert.equal(buildState(root).state, 'missing');
    put('dist/index.html', 200); assert.equal(buildState(root).state, 'current');
    for (const f of ['src/a/b.ts', 'index.html', 'public/x.glb', 'package-lock.json']) { put(f, 300); assert.deepEqual(buildState(root), { state: 'old', newer: join(root, f) }); put(f, 100); }
    put('docs/README.md', 900); assert.equal(buildState(root).state, 'current');
  } finally { rmSync(root, { recursive: true }); }
});
