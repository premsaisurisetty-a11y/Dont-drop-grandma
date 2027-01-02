/**
 * Turns what the players' pages sent, and what you noted, into the numbers on the results page and in the CSV files.
 * Only arithmetic: no files, no network, nothing invented. What was not measured stays null and is shown as "not measured".
 *
 * People and computer players are never mixed: everything here works on one `source` at a time.
 */

/** What the game calls it -> words for people, and the family it is asked about in the questions. */
export const OBSTACLES = {
  road: ['Road with traffic', 'traffic'],
  truck: ['Toy truck', 'truck'],
  balls: ['Beach balls', 'balls'],
  lamp: ['Swinging lamp', 'lamp'],
  doors: ['Sliding doors', 'doors'],
  ramp: ['Ramp', 'ramp'],
  milk: ['Spilled milk', 'milk'],
  hurdle: ['Baskets to jump', 'hurdle'],
  slalom: ['Weaving between stalls', 'slalom'],
  hammer: ['Foam hammer', 'hammers'],
  hammer2: ['Foam hammer, two heads', 'hammers'],
  hammerSwing: ['Swinging foam hammer', 'hammers'],
  hammerPair: ['Two foam hammers', 'hammers'],
  beltBack: ['Conveyor belt against you', 'belts'],
  beltForward: ['Conveyor belt with you', 'belts'],
  beltSide: ['Conveyor belt sideways', 'belts'],
  beltSplit: ['Two belts, two directions', 'belts'],
  beltReverse: ['Belt that changes direction', 'belts'],
  jet: ['Water cannon', 'water'],
  jetAlternate: ['Water cannons taking turns', 'water'],
  jetSweep: ['Sweeping water cannon', 'water'],
  jetBursts: ['Water cannon in bursts', 'water'],
  seesaw: ['Seesaw', 'seesaws'],
  seesawLong: ['Long seesaw', 'seesaws'],
  seesawSide: ['Sideways seesaw', 'seesaws'],
  seesawDouble: ['Two seesaws', 'seesaws'],
  tramp: ['Trampoline', 'trampolines'],
  trampBig: ['Big trampoline', 'trampolines'],
  trampAngled: ['Angled trampoline', 'trampolines'],
  trampDouble: ['Two trampolines', 'trampolines'],
  bridge: ['Moving bridge', 'bridges'],
  bridgeSide: ['Sideways bridge', 'bridges'],
  bridgeLift: ['Lift bridge', 'bridges'],
  bridgeTwo: ['Two-stage bridge', 'bridges'],
  story: ['Story route', 'story'],
  open: ['Open street', 'open'],
};
export const obstacleName = (k) => OBSTACLES[k]?.[0] ?? k ?? '';

const REASONS = { car: 'Hit by a car', lorry: 'Hit by a lorry', bike: 'Hit by a motorbike', truck: 'Hit by the toy truck', ball: 'Hit by a beach ball', lamp: 'Hit by the lamp', door: 'Hit by the doors', hammer: 'Hit by a foam hammer', water: 'Hit by a water cannon', seesaw: 'Tipped by a seesaw', landing: 'Hard landing', ride: 'Shaken by a bridge', pond: 'Into the duck pond',
  traffic: 'Hit by traffic', hazard: 'Hit by something moving', collision: 'Chair bumped into something', lostGrip: 'Lost grip', letGo: 'Let go', platform: 'Moving ground', belt: 'Pulled apart by belts', tantrum: 'Slipper tantrum', surprise: 'Surprise (sneeze and so on)', jump: 'Tipped in a jump', sprint: 'Tilted while sprinting', tilt: 'Tilted too far' };
/** The reason the game itself gave, in words. */
export const reason = (d) => (['traffic', 'hazard', 'platform'].includes(d.cause) && REASONS[d.what]) || REASONS[d.cause] || d.cause || '';

/** The choices under "which obstacle". */
export const FAMILIES = {
  traffic: 'Cars, lorries and bikes', hammers: 'Foam hammers', belts: 'Conveyor belts', water: 'Water cannons', seesaws: 'Seesaws', trampolines: 'Trampolines', bridges: 'Moving bridges',
  truck: 'Toy truck', balls: 'Beach balls', lamp: 'Swinging lamp', doors: 'Sliding doors', ramp: 'Ramp', milk: 'Spilled milk', hurdle: 'Baskets to jump', slalom: 'Weaving between stalls',
};

export const RATINGS = [
  ['enjoyment', 'How much did you enjoy it overall?', 'not at all', 'a lot'],
  ['graphics', 'How did you like the graphics?', 'not at all', 'a lot'],
  ['controls', 'How easy were the controls?', 'very hard', 'very easy'],
  ['difficulty', 'How difficult was it?', 'far too easy', 'far too hard'],
  ['comedy', 'How funny was Grandma?', 'not funny', 'very funny'],
  ['variety', 'How varied were the obstacles?', 'always the same', 'very varied'],
  ['multiplayer', 'How much fun was playing with friends?', 'none', 'a lot'],
  ['replayability', 'How much do you want to play again?', 'not at all', 'right now'],
  ['recommend', 'How likely would you recommend it to a friend?', 'never', 'certainly'],
];
export const QUESTIONS = [
  ['funniest', 'What was the funniest moment?'],
  ['frustrating', 'What was the most frustrating moment?'],
  ['bored', 'Where did you become bored?'],
  ['again', 'What would make you play again?'],
  ['change', 'What would you change?'],
];
/** What the person watching can note with one press. */
export const NOTES = {
  laughed: 'Laughed', wow: 'Excited', confused: 'Confused', bored: 'Bored or waiting', unfair: 'Called it unfair', frustrated: 'Frustrated', camera: 'Camera problem',
  helped: 'I had to help', knew: 'Knew why she fell', notknew: 'Did not know why she fell', told: 'I asked them to go on',
};

/** From computer players, 31 December 2026, teams on Endless, version with 3.5 roads per km. For comparison only: these are not people. */
export const COMPUTER_REFERENCE = { when: '31 December 2026', dropsPerKm: { 2: 0.98, 3: 1.44, 4: 0.46 } };

export const ENOUGH = { players: 5, metres: 500 };

// ── small helpers ──
const num = (x) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const sum = (a) => a.reduce((x, y) => x + y, 0);
export const mean = (a) => { const v = a.filter((x) => num(x) !== null); return v.length ? sum(v) / v.length : null; };
export const median = (a) => { const v = a.filter((x) => num(x) !== null).sort((x, y) => x - y); return v.length ? (v.length % 2 ? v[v.length >> 1] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null; };
export const round = (x, n = 0) => (num(x) === null ? null : +x.toFixed(n));
/** A share always travels with its two numbers, so "100%" of one person can't look like a result. */
const share = (yes, of) => ({ yes, of, percent: of ? round((100 * yes) / of) : null });
const day = (iso) => { const d = new Date(iso); return Number.isNaN(+d) ? null : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const tally = (list) => { const m = new Map(); for (const k of list) if (k) m.set(k, (m.get(k) ?? 0) + 1); return [...m].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n || (a.key < b.key ? -1 : 1)); };

/** Frames are kept as counts per millisecond (index = ms, last = that or longer), so pages can be added together exactly. */
export function frames(list) {
  const hist = []; let ms = 0, worst = 0, over50 = 0, over100 = 0, freezes = 0;
  for (const f of list) {
    if (!f) continue;
    (f.hist ?? []).forEach((n, i) => { if (n) hist[i] = (hist[i] ?? 0) + n; });
    ms += f.ms ?? 0; worst = Math.max(worst, f.worst ?? 0); over50 += f.over50 ?? 0; over100 += f.over100 ?? 0; freezes += f.freezes ?? 0;
  }
  const n = sum(hist.filter(Boolean));
  if (!n || !ms) return null;
  let left = Math.max(1, Math.ceil(n / 100)), slow = 0; const count = left;
  for (let i = hist.length - 1; i >= 0 && left > 0; i--) { const k = Math.min(left, hist[i] ?? 0); slow += k * (i + 0.5); left -= k; }
  return { frames: n, seconds: round(ms / 1000), fps: round((1000 * n) / ms, 1), low: round((1000 * count) / slow, 1), worstMs: round(worst), spikesPerMinute: round((60000 * over50) / ms, 1), bigSpikes: over100, freezes };
}

/** Was this run started because the person watching said so? (a note "I asked them to go on" in the 30 s before it) */
const wasTold = (at, notes) => notes.some((n) => n.code === 'told' && at - Date.parse(n.at) >= -2000 && at - Date.parse(n.at) <= 30000);

/** Everything about one player, in one flat row. */
export function playerRow(p) {
  const visits = [...(p.visits ?? [])].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  const notes = p.notes ?? [], played = visits.filter((v) => v.played), f = p.feedback ?? null;
  const days = [...new Set(played.map((v) => day(v.startedAt)))], firstDay = played.filter((v) => day(v.startedAt) === days[0]);
  /** seconds since the very first PLAY, also if the page was loaded again in between */
  const first = (key) => { let before = 0; for (const v of firstDay) { if (num(v[key]) !== null) return round(before + v[key], 1); before += v.activeSeconds ?? 0; } return null; };
  const runs = played.flatMap((v) => (v.runs ?? []).map((r) => ({ ...r, visit: v.visit, at: Date.parse(v.startedAt) + 1000 * ((v.playedAt ?? 0) + (r.start ?? 0)) })));
  const drops = played.flatMap((v) => v.drops ?? []), real = drops.filter((d) => !d.practice);
  const ended = runs.filter((r) => r.ended === 'over' || r.ended === 'won');
  const again = runs.filter((r) => r.begun === 'again' && r.pressedHere && !wasTold(r.at, notes));
  const tutorials = played.map((v) => v.tutorial).filter((t) => t && t !== 'off');
  const metres = sum(runs.map((r) => Math.max(0, (r.metres ?? 0) - (r.from ?? 0)))), perf = frames(played.map((v) => v.frames)), d = visits.at(-1)?.device ?? {};
  const minutes = played.flatMap((v) => v.fpsByMinute ?? []).filter((x) => num(x) !== null);
  const people = Math.max(0, ...runs.flatMap((r) => Object.keys(r.teams ?? {}).map((k) => +k.split('+')[0])));
  return {
    player: p.id, source: p.source, session: p.session ?? null, joined: p.joined ?? null, build: visits.at(-1)?.build ?? null,
    device: [d.kind, d.system].filter(Boolean).join(', ') || null, browser: d.browser ?? null, graphicsChip: d.graphics ?? null, noGraphicsCard: !!d.software, screen: d.screen ?? null,
    loadingSeconds: round(visits[0]?.loadingSeconds, 1),
    sessionSeconds: firstDay.length ? round(sum(firstDay.map((v) => v.activeSeconds ?? 0))) : null,
    playingSeconds: firstDay.length ? round(sum(firstDay.map((v) => v.playingSeconds ?? 0))) : null,
    understoodSeconds: first('understoodSeconds'), firstGrabSeconds: first('firstGrabSeconds'), firstCheckpointSeconds: first('firstCheckpointSeconds'),
    tutorial: tutorials.includes('done') ? 'done' : tutorials.includes('skipped') ? 'skipped' : tutorials.length ? 'not finished' : played.length ? 'not offered' : null,
    runs: runs.length, metres: round(metres), furthestMetres: runs.length ? Math.max(...runs.map((r) => r.metres ?? 0)) : null,
    drops: played.length ? real.length : null, practiceDrops: played.length ? drops.length - real.length : null, dropsPerKm: metres >= ENOUGH.metres ? round((1000 * real.length) / metres, 2) : null,
    mainDropCause: tally(real.map(reason))[0]?.key ?? null,
    emergencies: played.length ? sum(played.map((v) => v.emergencies ?? 0)) : null, saves: played.length ? sum(played.map((v) => v.saves ?? 0)) : null,
    endedRuns: ended.length, voluntaryRestarts: played.length ? again.length : null, restartsDuringRun: played.length ? runs.filter((r) => r.begun === 'restart' && r.pressedHere).length : null,
    wentOnAfterDrop: played.length ? sum(played.map((v) => v.continues ?? 0)) : null,
    mostPeopleTogether: people || null, otherDays: days.length > 1 ? days.length - 1 : 0,
    fps: perf?.fps ?? null, slowest1PercentFps: perf?.low ?? null, worstFrameMs: perf?.worstMs ?? null, spikesPerMinute: perf?.spikesPerMinute ?? null, freezes: perf?.freezes ?? null,
    fpsFirstMinutes: minutes.length >= 6 ? round(mean(minutes.slice(0, 2)), 1) : null, fpsLastMinutes: minutes.length >= 6 ? round(mean(minutes.slice(-2)), 1) : null,
    quality: visits.at(-1)?.quality ?? null, pageErrors: sum(visits.map((v) => (v.errors ?? []).length)),
    ...Object.fromEntries(RATINGS.map(([k]) => [k, num(f?.[k])])), favourite: f?.favourite ? (FAMILIES[f.favourite] ?? f.favourite) : null, unfair: f?.unfair ? (FAMILIES[f.unfair] ?? f.unfair) : null,
    ...Object.fromEntries(QUESTIONS.map(([k]) => [k, f?.[k] || null])), answersTypedBy: f ? (f.by === 'host' ? 'the person watching' : 'the player') : null,
    ...Object.fromEntries(Object.keys(NOTES).map((k) => [`note_${k}`, notes.filter((n) => n.code === k).length])),
    nextDayAsked: p.nextday ? 'yes' : 'no', nextDayPlayed: p.nextday ? p.nextday.played : null, nextDayTimes: num(p.nextday?.times), nextDayWords: p.nextday?.words || null,
  };
}

/** One row per run. A game of several people is recorded on every page; `counted` marks the one that is used for team numbers. */
export function runRows(people) {
  const rows = people.flatMap((p) => (p.visits ?? []).filter((v) => v.played).flatMap((v) => (v.runs ?? []).map((r, i) => ({
    player: p.id, source: p.source, started: v.startedAt, visit: v.visit, run: i + 1, route: r.route, difficulty: r.difficulty, online: r.online ? 'yes' : 'no', match: r.match ?? null, host: r.online ? (r.host ? 'yes' : 'no') : null,
    teams: Object.keys(r.teams ?? {}).map((k) => k.replace('+', ' people + ') + ' bots').join(', '), begun: r.begun, ended: r.ended ?? 'left', tutorial: r.tutorial ? 'yes' : 'no',
    seconds: round(r.seconds), metres: round(r.metres), drops: r.drops, saves: r.saves, emergencies: r.emergencies, from: r.from ?? 0, teamData: r.teams ?? {},
  }))));
  const best = new Map();
  for (const r of rows) if (r.match) { const b = best.get(r.match); if (!b || (r.host === 'yes' && b.host !== 'yes') || (r.host === b.host && r.seconds > b.seconds)) best.set(r.match, r); }
  for (const r of rows) r.counted = !r.match || best.get(r.match) === r ? 'yes' : 'no';
  return rows;
}
export const dropRows = (people) => people.flatMap((p) => (p.visits ?? []).filter((v) => v.played).flatMap((v) => (v.drops ?? []).map((d) => ({
  player: p.id, source: p.source, started: v.startedAt, secondsAfterPlay: round(d.t, 1), run: d.run, metres: round(d.metres), obstacle: obstacleName(d.obstacle), reason: reason(d), cause: d.cause, what: d.what ?? null, missedCatch: d.missedCatch ? 'yes' : 'no', tilt: round(d.tilt), people: d.people, bots: d.bots, practice: d.practice ? 'yes' : 'no',
}))));
export const noteRows = (people) => people.flatMap((p) => (p.notes ?? []).map((n) => ({ player: p.id, source: p.source, time: n.at, note: NOTES[n.code] ?? n.code ?? '', words: n.words ?? '', metres: round(n.context?.metres), obstacle: n.context?.obstacle ? obstacleName(n.context.obstacle) : null, secondsAfterPlay: round(n.context?.t), drops: n.context?.drops ?? null })));

/** Per obstacle: how often met, how long people stood still there, how often Grandma fell, and what was noted there. */
export function obstacleRows(people) {
  const m = new Map(), get = (k) => m.get(k) ?? m.set(k, { key: k, met: 0, players: new Set(), seconds: 0, waited: 0, longestWait: 0, drops: 0, notes: {} }).get(k);
  for (const p of people) {
    for (const v of (p.visits ?? []).filter((x) => x.played)) {
      for (const [k, o] of Object.entries(v.obstacles ?? {})) { const r = get(k); r.met += o.met ?? 0; if (o.met) r.players.add(p.id); r.seconds += o.seconds ?? 0; r.waited += o.waited ?? 0; r.longestWait = Math.max(r.longestWait, o.longestWait ?? 0); }
      for (const d of v.drops ?? []) if (!d.practice && d.obstacle) get(d.obstacle).drops++;
    }
    for (const n of p.notes ?? []) if (n.context?.obstacle && n.code) { const r = get(n.context.obstacle); r.notes[n.code] = (r.notes[n.code] ?? 0) + 1; }
  }
  return [...m.values()].map((r) => ({ key: r.key, obstacle: obstacleName(r.key), family: OBSTACLES[r.key]?.[1] ?? null, met: r.met, players: r.players.size, secondsEach: r.met ? round(r.seconds / r.met, 1) : null, waitedEach: r.met ? round(r.waited / r.met, 1) : null, longestWait: round(r.longestWait, 1), drops: r.drops, dropsPer100: r.met >= 10 ? round((100 * r.drops) / r.met) : null, ...Object.fromEntries(Object.keys(NOTES).map((k) => [k, r.notes[k] ?? 0])) })).sort((a, b) => b.met - a.met);
}

/** Drops per km by how many people and bots carried. One game counts once, however many pages recorded it. Endless, without the tutorial. */
export function teamRows(people) {
  const m = new Map();
  for (const r of runRows(people)) {
    if (r.counted !== 'yes' || r.route !== 'endless' || r.tutorial === 'yes') continue;
    for (const [k, t] of Object.entries(r.teamData)) { const x = m.get(k) ?? m.set(k, { key: k, games: 0, seconds: 0, metres: 0, drops: 0, saves: 0 }).get(k); x.games++; x.seconds += t.seconds ?? 0; x.metres += t.metres ?? 0; x.drops += t.drops ?? 0; x.saves += t.saves ?? 0; }
  }
  return [...m.values()].map((x) => { const [p, b] = x.key.split('+').map(Number); return { team: p + b, people: p, bots: b, games: x.games, minutes: round(x.seconds / 60, 1), metres: round(x.metres), drops: x.drops, saves: x.saves, dropsPerKm: x.metres >= ENOUGH.metres ? round((1000 * x.drops) / x.metres, 2) : null, computerDropsPerKm: COMPUTER_REFERENCE.dropsPerKm[p + b] ?? null }; }).sort((a, b) => a.team - b.team || b.people - a.people);
}

/** How hard is it, the further they get? */
export function distanceRows(people) {
  const edges = [0, 100, 250, 500, 1000, Infinity], rows = edges.slice(0, -1).map((a, i) => ({ from: a, to: edges[i + 1] === Infinity ? null : edges[i + 1], reached: 0, metres: 0, drops: 0 }));
  for (const r of runRows(people)) { if (r.counted !== 'yes' || r.route !== 'endless' || r.tutorial === 'yes') continue; for (const b of rows) { const m = Math.max(0, Math.min(r.metres ?? 0, b.to ?? Infinity) - Math.max(b.from, r.from)); if (m > 0) { b.reached++; b.metres += m; } } }
  const counted = new Set(runRows(people).filter((r) => r.counted === 'yes' && r.route === 'endless' && r.tutorial === 'no').map((r) => `${r.player} ${r.visit} ${r.run}`));
  for (const p of people) for (const v of (p.visits ?? []).filter((x) => x.played)) for (const d of v.drops ?? []) if (!d.practice && counted.has(`${p.id} ${v.visit} ${d.run}`)) { const b = rows.find((x) => d.metres >= x.from && (x.to === null || d.metres < x.to)); if (b) b.drops++; }
  return rows.map((r) => ({ ...r, metres: round(r.metres), dropsPerKm: r.metres >= ENOUGH.metres ? round((1000 * r.drops) / r.metres, 2) : null }));
}

export function deviceRows(people) {
  const m = new Map();
  for (const p of people) { const r = playerRow(p); if (!r.fps) continue; const k = `${r.device} | ${r.browser} | ${r.graphicsChip}`; (m.get(k) ?? m.set(k, []).get(k)).push({ r, p }); }
  return [...m.values()].map((l) => { const f = frames(l.flatMap(({ p }) => p.visits.filter((v) => v.played).map((v) => v.frames))), r = l[0].r; return { device: r.device, browser: r.browser, graphicsChip: r.graphicsChip, counts: r.noGraphicsCard ? 'no: no graphics card' : 'yes', players: l.map((x) => x.r.player).join(', '), minutes: round(f.seconds / 60, 1), fps: f.fps, slowest1PercentFps: f.low, worstFrameMs: f.worstMs, spikesPerMinute: f.spikesPerMinute, freezes: f.freezes, loadingSeconds: round(median(l.map((x) => x.r.loadingSeconds)), 1) }; }).sort((a, b) => a.fps - b.fps);
}

/** The headline numbers. Every share carries "x of y"; every average carries how many it is made of. */
export function totals(people) {
  const rows = people.map(playerRow), played = rows.filter((r) => r.runs > 0), f = rows.filter((r) => r.answersTypedBy), avg = (k) => ({ value: round(mean(f.map((r) => r[k])), 1), median: round(median(f.map((r) => r[k])), 1), of: f.filter((r) => r[k] !== null).length });
  const offered = played.filter((r) => r.tutorial !== 'not offered'), asked = rows.filter((r) => r.nextDayPlayed === 'yes' || r.nextDayPlayed === 'no'), couldReplay = played.filter((r) => r.endedRuns > 0);
  const teams = teamRows(people), metres = sum(teams.map((t) => t.metres)), drops = sum(teams.map((t) => t.drops));
  return {
    testers: rows.length, played: played.length, feedback: f.length, enough: played.length >= ENOUGH.players,
    sessionMean: round(mean(played.map((r) => r.sessionSeconds))), sessionMedian: round(median(played.map((r) => r.sessionSeconds))),
    understoodMedian: round(median(played.map((r) => r.understoodSeconds)), 1), firstGrabMedian: round(median(played.map((r) => r.firstGrabSeconds)), 1), firstCheckpointMedian: round(median(played.map((r) => r.firstCheckpointSeconds)), 1),
    grabWithin15: share(played.filter((r) => r.firstGrabSeconds !== null && r.firstGrabSeconds <= 15).length, played.length), checkpointWithin90: share(played.filter((r) => r.firstCheckpointSeconds !== null && r.firstCheckpointSeconds <= 90).length, played.length),
    tutorialDone: share(offered.filter((r) => r.tutorial === 'done').length, offered.length), tutorialSkipped: offered.filter((r) => r.tutorial === 'skipped').length,
    checkpoint: share(played.filter((r) => r.firstCheckpointSeconds !== null).length, played.length),
    replay: share(couldReplay.filter((r) => r.voluntaryRestarts > 0).length, couldReplay.length), neverFinished: played.length - couldReplay.length,
    metres: round(metres), drops, dropsPerKm: metres >= ENOUGH.metres ? round((1000 * drops) / metres, 2) : null,
    emergencies: sum(played.map((r) => r.emergencies ?? 0)), saves: sum(played.map((r) => r.saves ?? 0)),
    knewWhy: share(sum(rows.map((r) => r.note_knew)), sum(rows.map((r) => r.note_knew + r.note_notknew))),
    ratings: Object.fromEntries(RATINGS.map(([k]) => [k, avg(k)])),
    favourite: tally(people.map((p) => p.feedback?.favourite)).filter((x) => x.key !== 'none'), unfair: tally(people.map((p) => p.feedback?.unfair)).filter((x) => x.key !== 'none'),
    nextDay: share(asked.filter((r) => r.nextDayPlayed === 'yes').length, asked.length), cameBackToKit: rows.filter((r) => r.otherDays > 0).length,
    dropCauses: tally(dropRows(people).filter((d) => d.practice === 'no').map((d) => d.reason)),
  };
}

// ── CSV for Excel ──
/** Quotes everything, and defuses text that a spreadsheet would run as a formula. */
export const cell = (v) => { let s = v === null || v === undefined ? '' : String(v).replace(/\r?\n/g, ' '); if (/^[=+\-@\t]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
export function csv(rows, columns) {
  const cols = columns ?? [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((c) => c !== 'teamData');
  return '\ufeff' + [cols.map(cell).join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n') + '\r\n';
}
export const EXPORTS = {
  players: (p) => csv(p.map(playerRow), Object.keys(playerRow({ id: '', source: '' }))),
  runs: (p) => csv(runRows(p), ['player', 'source', 'started', 'visit', 'run', 'route', 'difficulty', 'online', 'match', 'host', 'teams', 'begun', 'ended', 'tutorial', 'seconds', 'metres', 'drops', 'saves', 'emergencies', 'counted']),
  drops: (p) => csv(dropRows(p), ['player', 'source', 'started', 'secondsAfterPlay', 'run', 'metres', 'obstacle', 'reason', 'cause', 'what', 'missedCatch', 'tilt', 'people', 'bots', 'practice']),
  obstacles: (p) => csv(obstacleRows(p), ['obstacle', 'met', 'players', 'secondsEach', 'waitedEach', 'longestWait', 'drops', 'dropsPer100', ...Object.keys(NOTES)]),
  teams: (p) => csv(teamRows(p), ['team', 'people', 'bots', 'games', 'minutes', 'metres', 'drops', 'saves', 'dropsPerKm', 'computerDropsPerKm']),
  notes: (p) => csv(noteRows(p), ['player', 'source', 'time', 'note', 'words', 'metres', 'obstacle', 'secondsAfterPlay', 'drops']),
};

// ── one file to send to somebody who helps with the analysis ──
const PRIVATE = ['graphicsChip', 'screen', 'match', 'teamData']; // could help to recognise a device, or is of no use
const WRITTEN = [...QUESTIONS.map(([k]) => k), 'nextDayWords', 'words', 'devices'];
/** Numbers only: no time of day, no graphics chip, and free text only when asked for (people may have written a name). */
export function shareable(people, source, network, words) {
  const clean = (rows) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !PRIVATE.includes(k) && (words || !WRITTEN.includes(k))).map(([k, v]) => [k, typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? day(v) : v])));
  return {
    what: `Don't Drop Grandma: results of ${source === 'simulated' ? 'SIMULATED players (programs, not people)' : 'people'}`, source, writtenAnswers: words ? 'included' : 'left out', fewerThanFive: people.length < ENOUGH.players ? 'yes: a first impression, not a result' : 'no',
    totals: totals(people), players: clean(people.map(playerRow)), runs: clean(runRows(people)), drops: clean(dropRows(people)), notes: clean(noteRows(people)), obstacles: clean(obstacleRows(people)), teams: teamRows(people), distance: distanceRows(people), devices: clean(deviceRows(people)), network: clean(network), computerReference: COMPUTER_REFERENCE,
  };
}
