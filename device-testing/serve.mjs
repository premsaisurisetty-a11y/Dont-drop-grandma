/**
 * Lets phones on your own Wi-Fi play the production build in ../dist, with a testing panel added on the way out.
 * The game's files are never changed. Nothing here is part of the game, and nothing leaves your network.
 *
 *   node device-testing/serve.mjs                  start (Ctrl + C stops it)
 *   node device-testing/serve.mjs --ip 192.168.1.5   if it picked the wrong network
 *   node device-testing/serve.mjs --port 4180        if 4173 is taken
 *   node device-testing/serve.mjs --results FOLDER   keep the results somewhere else (used by the kit's own test)
 *   node device-testing/serve.mjs --results-only     only look at existing results: on this laptop, no players, no phones
 *   node device-testing/serve.mjs --export FOLDER    write a copy with the panel inside, for a private test website
 *
 * It listens on this computer and on ONE private address, answers only devices on that same network, and is not a public server.
 */
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, extname, join, normalize, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildState } from './build-check.mjs';
import { qrSvg, qrText } from './qr.mjs';
import { EXPORTS, FAMILIES, NOTES, QUESTIONS, RATINGS, cell, csv, deviceRows, distanceRows, dropRows, noteRows, obstacleRows, playerRow, teamRows, shareable, totals, COMPUTER_REFERENCE, ENOUGH } from './results.mjs';
import { NETWORK_ANSWERS, NETWORK_TESTS } from './network-tests.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const DIST = join(ROOT, 'dist');
const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const RESULTS = arg('results') ? resolve(arg('results')) : join(HERE, 'results');
const stop = (why) => { console.error(`\n${why}\n`); process.exit(1); };

const ONLY = process.argv.includes('--results-only');

const build = ONLY ? null : buildState(ROOT);
if (build?.state === 'missing') stop('There is no build yet. Run this first:  npm run build');
if (build?.state === 'old') stop(`The build in dist is older than ${relative(ROOT, build.newer)}, so you would be testing an old version. Run this first:  npm run build`);

const page = ONLY ? '' : readFileSync(join(DIST, 'index.html'), 'utf8');
const BUILD = ONLY ? null : createHash('sha256').update(page).digest('hex').slice(0, 10); // the page names every hashed file, so this identifies the build
const info = (exported) => `<script>window.__DDG_TEST=${JSON.stringify({ build: BUILD, exported })}</script>`;
const withPanel = () => page.replace('</body>', `${info(true)}<script defer src="./device-testing/panel.js"></script></body>`);
/** ?test = the panel for testing a device. Everybody else is a player and needs a number first; an invite link keeps its room on the way. */
const GUIDE = `(()=>{const q=new URLSearchParams(location.search),get=k=>{try{return localStorage.getItem(k)}catch{return null}};const load=f=>document.write('<script defer src="/device-testing/'+f+'"><\\/script>');
if(q.has('test')||get('ddg.test.session')?.startsWith('{'))return load('panel.js');if(/^[PS]\\d{2,3}$/.test(q.get('player')??get('ddg.test.id')??''))return load('player.js');location.replace('/join'+(q.has('room')?'?room='+encodeURIComponent(q.get('room')):''))})()`;
const served = () => page.replace('</body>', `${info(false)}<script>${GUIDE}</script></body>`);

if (process.argv.includes('--export')) {
  const out = resolve(arg('export') ?? stop('Give a folder: --export FOLDER'));
  if (existsSync(out) && readdirSync(out).length) stop(`${out} is not empty. Choose a new folder.`);
  if ((out + sep).startsWith(DIST + sep)) stop('Choose a folder outside dist.');
  const site = join(out, '.vercel', 'output', 'static'); // the layout `vercel deploy --prebuilt` uploads as it is, without building again
  cpSync(DIST, site, { recursive: true });
  mkdirSync(join(site, 'device-testing'));
  cpSync(join(HERE, 'panel.js'), join(site, 'device-testing', 'panel.js'));
  writeFileSync(join(site, 'index.html'), withPanel().replace('<head>', '<head><meta name="robots" content="noindex, nofollow">'));
  writeFileSync(join(site, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
  writeFileSync(join(out, '.vercel', 'output', 'config.json'), JSON.stringify({ version: 3 }));
  console.log(`\nTest copy of build ${BUILD} written to ${out}\nThe website itself is in ${site}\nNothing was uploaded.\n`);
  process.exit(0);
}

// ── which address do phones use? ──
const isPrivate = (ip) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
const nets = Object.entries(networkInterfaces()).flatMap(([name, list]) => (list ?? []).filter((a) => a.family === 'IPv4' && !a.internal && isPrivate(a.address)).map((a) => ({ name, ...a })));
const score = (n) => (/virtualbox|vmware|vethernet|hyper-v|wsl|docker|loopback|tap|tun|vpn|wireguard|bluetooth/i.test(n.name) || n.address.startsWith('192.168.56.') ? 0 : /wi-?fi|wlan|wireless/i.test(n.name) ? 3 : n.address.startsWith('192.168.137.') ? 2 : 1);
nets.sort((a, b) => score(b) - score(a));
const wanted = arg('ip');
const net = ONLY ? undefined : wanted ? nets.find((n) => n.address === wanted) : nets.find((n) => score(n) > 0);
if (wanted && !net && !ONLY) stop(`${wanted} is not a private address of this computer. Found: ${nets.map((n) => `${n.address} (${n.name})`).join(', ') || 'none'}`);
const PORT = Number(arg('port') ?? 4173);
const toInt = (ip) => ip.split('.').reduce((a, b) => a * 256 + Number(b), 0);
const sameNet = (ip) => net && ((toInt(ip) & toInt(net.netmask)) === (toInt(net.address) & toInt(net.netmask)));
const LOCAL = `http://localhost:${PORT}`;
const PHONE = net ? `http://${net.address}:${PORT}/` : null;

// ── answering ──
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.json': 'application/json', '.png': 'image/png' };
const zipped = new Map();
function send(req, res, body, type, code = 200) {
  const head = { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
  let out = Buffer.isBuffer(body) ? body : Buffer.from(body);
  if (/text|json|javascript/.test(type) && /gzip/.test(req.headers['accept-encoding'] ?? '') && out.length > 1000) {
    const key = createHash('sha1').update(out).digest('hex');
    if (!zipped.has(key)) zipped.set(key, gzipSync(out));
    out = zipped.get(key);
    head['Content-Encoding'] = 'gzip';
  }
  res.writeHead(code, { ...head, 'Content-Length': out.length });
  res.end(req.method === 'HEAD' ? undefined : out);
}
/** One line per device session, openable in Excel. */
const DEVICE_COLUMNS = ['when', 'build', 'session', 'device', 'browser', 'graphics', 'software', 'screen', 'loadingSeconds', 'endlessFps', 'endlessLow', 'storyFps', 'storyLow', 'trafficFps', 'trafficLow', 'yes', 'no', 'skipped', 'errors'];
function saveDevice(r) {
  if (!r || typeof r !== 'object' || r.kind !== 'device' || typeof r.row !== 'object' || !r.row) throw new Error('not a result');
  mkdirSync(RESULTS, { recursive: true });
  const when = new Date().toISOString();
  const label = String(r.row.session || 'result').replace(/[^\w-]+/g, '-').slice(0, 40);
  const name = `${when.slice(0, 19).replace(/[:T]/g, '-')}-device-${label}-${createHash('sha1').update(when + Math.random()).digest('hex').slice(0, 4)}.json`;
  writeFileSync(join(RESULTS, name), JSON.stringify(r, null, 1));
  const file = join(RESULTS, 'devices.csv');
  if (!existsSync(file)) writeFileSync(file, '\ufeff' + DEVICE_COLUMNS.join(',') + '\r\n');
  appendFileSync(file, DEVICE_COLUMNS.map((c) => cell(c === 'when' ? when : r.row[c])).join(',') + '\r\n');
  console.log(`  saved: ${name}`);
}
const savedDevices = () => (existsSync(RESULTS) ? readdirSync(RESULTS).filter((f) => f.endsWith('.json') && f.includes('-device-')).sort().reverse().slice(0, 100).map((f) => read(join(RESULTS, f))?.row).filter(Boolean) : []);

// ── players: one folder each, so that one person's data can be deleted by deleting one folder ──
const PLAYERS = join(RESULTS, 'players');
const ID = /^[PS]\d{2,3}$/; // P = a person, S = simulated (a browser driven by a program)
const read = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
/** Never half a file: written beside it first, then swapped. */
const write = (f, x) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(`${f}.new`, JSON.stringify(x, null, 1)); renameSync(`${f}.new`, f); };
const ids = () => (existsSync(PLAYERS) ? readdirSync(PLAYERS).filter((d) => ID.test(d)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)) : []);
const known = (id) => ID.test(id ?? '') && existsSync(join(PLAYERS, id, 'player.json'));
const person = (id) => { const d = join(PLAYERS, id); return { ...read(join(d, 'player.json')), id, visits: readdirSync(d).filter((f) => f.startsWith('visit-') && f.endsWith('.json')).map((f) => read(join(d, f))).filter(Boolean), feedback: read(join(d, 'feedback.json')), notes: read(join(d, 'notes.json')) ?? [], nextday: read(join(d, 'nextday.json')) }; };
const everybody = (source) => ids().map(person).filter((p) => p.source === source);
const SESSIONS = { quick: 'Quick test, 5 minutes', full: 'Full test, 15 minutes', friends: 'Playing together' };
const STATE = join(RESULTS, 'state.json');
const state = () => ({ session: 'full', last: { P: 0, S: 0 }, key: null, ...read(STATE) });
/** Lets the person who runs the test take notes on their own phone. Printed nowhere but on the results page. */
const noteKey = () => { const s = state(); if (!s.key) { s.key = randomBytes(6).toString('hex'); write(STATE, s); } return s.key; };
function newPlayer(simulated) {
  const s = state(), letter = simulated ? 'S' : 'P', n = Math.max(s.last[letter], ...ids().filter((i) => i[0] === letter).map((i) => +i.slice(1)), 0) + 1; // a deleted number is never given to somebody else
  if (n > 999) throw new Error('no numbers left');
  const id = letter + String(n).padStart(2, '0');
  s.last[letter] = n; write(STATE, s);
  write(join(PLAYERS, id, 'player.json'), { id, source: simulated ? 'simulated' : 'human', session: s.session, joined: new Date().toISOString() });
  console.log(`  ${id} has joined (${SESSIONS[s.session]})`);
  return id;
}
/** Whatever a page sends: only plain data of a sensible size, never deeper than needed. */
function plain(x, depth = 0) {
  if (x === null || typeof x === 'boolean') return x;
  if (typeof x === 'number') return Number.isFinite(x) ? x : null;
  if (typeof x === 'string') return x.slice(0, 1000);
  if (depth > 5) return null;
  if (Array.isArray(x)) return x.slice(0, 500).map((v) => plain(v, depth + 1));
  if (typeof x === 'object') return Object.fromEntries(Object.entries(x).slice(0, 80).filter(([k]) => /^[\w+ ]{1,40}$/.test(k) && k !== '__proto__').map(([k, v]) => [k, plain(v, depth + 1)]));
  return null;
}
const text = (s, n = 600) => (typeof s === 'string' ? s.trim().slice(0, n) : '');
const actions = {
  /** Anybody in this network may call these four … */
  join: (b) => ({ id: newPlayer(b.simulated === true) }),
  hello: (b) => ({ known: known(b.player) }),
  visit: (b) => {
    if (!known(b.player) || !/^[a-z0-9]{1,8}$/.test(b.visit ?? '')) throw new Error('unknown player');
    const who = read(join(PLAYERS, b.player, 'player.json')), v = plain(b), things = (l) => Array.isArray(l) && l.every((x) => x && typeof x === 'object');
    if (!things(v.runs) || !things(v.drops) || !Array.isArray(v.frames?.hist) || !Array.isArray(v.errors) || !v.device || !v.obstacles) throw new Error('not a visit');
    if (v.simulated && who.source === 'human') write(join(PLAYERS, b.player, 'player.json'), { ...who, source: 'simulated' }); // a program is at the wheel: this can never count as a person
    write(join(PLAYERS, b.player, `visit-${b.visit}.json`), { ...v, savedAt: new Date().toISOString() });
    return {};
  },
  feedback: (b) => {
    if (!known(b.player)) throw new Error('unknown player');
    const out = { at: new Date().toISOString(), by: b.by === 'host' ? 'host' : 'player' };
    for (const [k] of RATINGS) out[k] = Number.isInteger(b[k]) && b[k] >= 1 && b[k] <= 10 ? b[k] : null;
    for (const k of ['favourite', 'unfair']) out[k] = Object.hasOwn(FAMILIES, b[k] ?? '') || b[k] === 'none' ? b[k] : null;
    for (const [k] of QUESTIONS) out[k] = text(b[k]);
    write(join(PLAYERS, b.player, 'feedback.json'), out); console.log(`  ${b.player} has answered the questions`);
    return {};
  },
};
const hostActions = {
  /** … and these only this laptop, or the phone with your note key. */
  note: (b) => {
    if (!known(b.player) || !(Object.hasOwn(NOTES, b.code ?? '') || text(b.words))) throw new Error('nothing to note');
    const p = person(b.player), v = p.visits.filter((x) => x.savedAt).sort((x, y) => (x.savedAt < y.savedAt ? 1 : -1))[0], fresh = v && Date.now() - Date.parse(v.savedAt) < 20000;
    write(join(PLAYERS, b.player, 'notes.json'), [...p.notes, { id: randomBytes(4).toString('hex'), at: new Date().toISOString(), code: Object.hasOwn(NOTES, b.code ?? '') ? b.code : null, words: text(b.words), context: fresh ? v.now ?? null : null }]);
    return {};
  },
  unnote: (b) => { if (!known(b.player)) throw new Error('unknown player'); write(join(PLAYERS, b.player, 'notes.json'), person(b.player).notes.filter((n) => n.id !== b.id)); return {}; },
};
const laptopActions = {
  session: (b) => { if (!Object.hasOwn(SESSIONS, b.session ?? '')) throw new Error('unknown session'); write(STATE, { ...state(), session: b.session }); return {}; },
  nextday: (b) => { if (!known(b.player) || !['yes', 'no', 'no answer'].includes(b.played)) throw new Error('not complete'); write(join(PLAYERS, b.player, 'nextday.json'), { at: new Date().toISOString(), played: b.played, times: Number.isInteger(b.times) && b.times >= 0 && b.times < 1000 ? b.times : null, words: text(b.words) }); return {}; },
  network: (b) => { if (!NETWORK_TESTS.some((t) => t.id === b.id) || !NETWORK_ANSWERS.includes(b.answer)) throw new Error('unknown test'); const f = join(RESULTS, 'network.json'), all = read(f) ?? {}; all[b.id] = { answer: b.answer, devices: text(b.devices, 200), words: text(b.words), at: new Date().toISOString() }; write(f, all); return {}; },
  remove: (b) => { if (!known(b.player)) throw new Error('unknown player'); rmSync(join(PLAYERS, b.player), { recursive: true }); console.log(`  everything about ${b.player} has been deleted`); return {}; },
};
const live = () => ids().map(person).map((p) => { const v = p.visits.filter((x) => x.savedAt).sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1))[0]; return { id: p.id, source: p.source, session: p.session, seen: v ? Math.round((Date.now() - Date.parse(v.savedAt)) / 1000) : null, now: v?.now ?? null, device: v?.device?.kind ?? null, people: v?.now?.people ?? null, answered: !!p.feedback, notes: p.notes.slice(-4).map((n) => ({ id: n.id, code: n.code, words: n.words })) }; });
const networkRows = () => { const all = read(join(RESULTS, 'network.json')) ?? {}; return NETWORK_TESTS.map((t) => ({ id: t.id, test: t.name, answer: all[t.id]?.answer ?? 'NOT TESTED', devices: all[t.id]?.devices ?? '', words: all[t.id]?.words ?? '', at: all[t.id]?.at ?? null })); };
function everything(source) {
  const p = everybody(source);
  return { source, sessions: SESSIONS, totals: totals(p), players: p.map((x) => ({ ...playerRow(x), nextday: x.nextday })), teams: teamRows(p), obstacles: obstacleRows(p), distance: distanceRows(p), devices: deviceRows(p), deviceTests: savedDevices(), drops: dropRows(p), notes: noteRows(p), network: networkRows(), networkTests: NETWORK_TESTS, words: { RATINGS, QUESTIONS, FAMILIES, NOTES }, reference: COMPUTER_REFERENCE, enough: ENOUGH, counts: { human: everybody('human').length, simulated: everybody('simulated').length } };
}

function answer(req, res) {
  const from = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
  const laptop = from === '127.0.0.1' || (net && from === net.address);
  const host = req.headers.host ?? '';
  // only this network, and only by the addresses printed at the start (a web page elsewhere can't reach in through a made-up name)
  if (!(laptop || sameNet(from)) || ![`localhost:${PORT}`, `127.0.0.1:${PORT}`, net && `${net.address}:${PORT}`].includes(host)) return send(req, res, 'Not for you', 'text/plain', 403);
  let path;
  try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return send(req, res, 'Bad address', 'text/plain', 400); }
  const url = new URL(req.url, 'http://x'), host2 = laptop || (url.searchParams.get('key') ?? '') === noteKey();
  if (req.method === 'POST' && path.startsWith('/device-testing/')) {
    const origin = req.headers.origin, name = path.slice(16);
    if ((origin && origin !== `http://${host}`) || !/^application\/json/.test(req.headers['content-type'] ?? '')) return send(req, res, 'No', 'text/plain', 403);
    if (ONLY && !['feedback', 'nextday', 'network', 'remove', 'note', 'unnote'].includes(name)) return send(req, res, 'No test is running', 'text/plain', 403);
    const act = name === 'result' ? (b) => { saveDevice(b); return {}; } : Object.hasOwn(actions, name) ? actions[name] : host2 && Object.hasOwn(hostActions, name) ? hostActions[name] : laptop && Object.hasOwn(laptopActions, name) ? laptopActions[name] : null;
    if (!act) return send(req, res, 'No', 'text/plain', 403);
    let size = 0; const parts = [];
    req.on('data', (d) => { size += d.length; if (size > 300_000) { send(req, res, 'Too big', 'text/plain', 413); req.destroy(); } else parts.push(d); });
    req.on('end', () => { if (size > 300_000) return; try { send(req, res, JSON.stringify({ ok: true, ...act(JSON.parse(Buffer.concat(parts).toString('utf8'))) }), TYPES['.json']); } catch { if (!res.headersSent) send(req, res, 'Not accepted', 'text/plain', 400); } });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(req, res, 'No', 'text/plain', 405);
  const html = (f, data) => send(req, res, readFileSync(join(HERE, f), 'utf8').replace('"__DATA__"', () => JSON.stringify(data).replace(/</g, '\\u003c')), TYPES['.html']);
  if (/(^|[\\/])\./.test(path)) return send(req, res, 'Not found', 'text/plain', 404); // no hidden files, whatever the folder
  if (ONLY && !path.startsWith('/device-testing')) { res.writeHead(302, { Location: '/device-testing/#results' }); return res.end(); }
  if (path === '/' || path === '/index.html') return send(req, res, served(), TYPES['.html']);
  if (path === '/join') return html('join.html', { build: BUILD });
  if (path === '/device-testing/panel.js' || path === '/device-testing/player.js') return send(req, res, readFileSync(join(HERE, path.slice(16))), TYPES['.js']);
  if (path === '/device-testing/kit.css') return send(req, res, readFileSync(join(HERE, 'kit.css')), TYPES['.css']);
  if (path === '/device-testing/feedback') return html('feedback.html', { RATINGS, QUESTIONS, FAMILIES });
  if (path.startsWith('/device-testing')) {
    if (!host2) return send(req, res, 'Open this page on the laptop', 'text/plain', 403); // results stay with you
    if (path === '/device-testing/notes') return html('notes.html', { NOTES });
    if (path === '/device-testing/live.json') return send(req, res, JSON.stringify(live()), TYPES['.json']);
    if (!laptop) return send(req, res, 'Open this page on the laptop', 'text/plain', 403);
    const source = url.searchParams.get('source') === 'simulated' ? 'simulated' : 'human';
    if (path === '/device-testing/qr.svg' && PHONE) return send(req, res, qrSvg({ join: `${PHONE}join`, test: `${PHONE}?test`, notes: `${PHONE}device-testing/notes?key=${noteKey()}` }[url.searchParams.get('for')] ?? `${PHONE}join`), TYPES['.svg']);
    if (path === '/device-testing/checklist') return send(req, res, readFileSync(join(HERE, 'OBSERVER_CHECKLIST.html')), TYPES['.html']);
    if (path === '/device-testing/export/share.json') {
      const words = url.searchParams.get('words') === 'yes';
      res.setHeader('Content-Disposition', `attachment; filename="${source === 'simulated' ? 'SIMULATED-' : ''}ddg-test-results${words ? '-with-answers' : ''}.json"`);
      return send(req, res, JSON.stringify(shareable(everybody(source), source, networkRows(), words), null, 1), TYPES['.json']);
    }
    if (path === '/device-testing/paper') return html('paper.html', { RATINGS, QUESTIONS, NOTES });
    if (path === '/device-testing/data.json') return send(req, res, JSON.stringify(everything(source)), TYPES['.json']);
    const file = /^\/device-testing\/export\/([a-z]+)\.csv$/.exec(path)?.[1];
    if (file) {
      const body = file === 'network' ? csv(networkRows(), ['test', 'answer', 'devices', 'words', 'at']) : Object.hasOwn(EXPORTS, file) ? EXPORTS[file](everybody(source)) : null;
      if (body === null) return send(req, res, 'Not found', 'text/plain', 404);
      res.setHeader('Content-Disposition', `attachment; filename="${source === 'simulated' ? 'SIMULATED-' : ''}ddg-test-${file}.csv"`);
      return send(req, res, body, 'text/csv; charset=utf-8');
    }
    if (path === '/device-testing/' || path === '/device-testing') return html('dashboard.html', { phone: PHONE, network: net?.name ?? null, build: BUILD, local: LOCAL, only: ONLY, session: state().session, sessions: SESSIONS, notesLink: PHONE ? `${PHONE}device-testing/notes?key=${noteKey()}` : null });
  }
  const file = normalize(join(DIST, path));
  if (!file.startsWith(DIST + sep) || !existsSync(file) || !statSync(file).isFile()) return send(req, res, 'Not found', 'text/plain', 404);
  send(req, res, readFileSync(file), TYPES[extname(file)] ?? 'application/octet-stream');
}

const servers = [];
const listen = (address) => new Promise((ok) => {
  const s = http.createServer((q, r) => { try { answer(q, r); } catch (e) { console.error('  problem:', e.message); if (!r.headersSent) send(q, r, 'Problem', 'text/plain', 500); } });
  s.once('error', (e) => stop(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Is the server already running in another window? Otherwise add:  --port ${PORT + 7}` : `Could not start on ${address}: ${e.message}`));
  s.listen(PORT, address, () => { servers.push(s); ok(); });
});
await listen('127.0.0.1');
if (net) await listen(net.address);

if (ONLY) console.log(`\n  Results:  ${LOCAL}/device-testing/#results     (only on this laptop)\n`);
else {
  console.log(`\nDon't Drop Grandma: player and device testing. Build ${BUILD}\n`);
  if (PHONE) {
    console.log(qrText(`${PHONE}join`));
    console.log(`  Private address of this laptop: ${net.address}     (network: ${net.name})\n  Players on the same Wi-Fi:      ${PHONE}join\n  Testing a device:               ${PHONE}?test`);
  } else console.log('  No Wi-Fi or other private network found: only this computer can play. Connect to your Wi-Fi and start again.');
  console.log(`  Your page, only on this laptop: ${LOCAL}/device-testing/`);
  const others = nets.filter((n) => n !== net);
  if (others.length) console.log(`\n  Wrong network? This computer also has: ${others.map((n) => `${n.address} (${n.name})`).join(', ')}\n  Choose one with:  node device-testing/serve.mjs --ip ADDRESS`);
  console.log(process.argv.includes('--launched') ? '' : '\n  Press Ctrl + C to stop.\n'); // the launcher explains it itself
}
const close = () => { console.log('\n  Stopped. Nobody can reach the game any more, and everything is saved.'); servers.forEach((s) => { s.close(); s.closeAllConnections?.(); }); process.exit(0); };
process.on('SIGINT', close); process.on('SIGTERM', close);
