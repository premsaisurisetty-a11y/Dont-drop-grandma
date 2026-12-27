/**
 * Lets phones on your own Wi-Fi play the production build in ../dist, with a testing panel added on the way out.
 * The game's files are never changed. Nothing here is part of the game, and nothing leaves your network.
 *
 *   node device-testing/serve.mjs                  start (Ctrl + C stops it)
 *   node device-testing/serve.mjs --ip 192.168.1.5   if it picked the wrong network
 *   node device-testing/serve.mjs --port 4180        if 4173 is taken
 *   node device-testing/serve.mjs --export FOLDER    write a copy with the panel inside, for a private test website
 *
 * It listens on this computer and on ONE private address, answers only devices on that same network, and is not a public server.
 */
import http from 'node:http';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, extname, join, normalize, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { qrSvg, qrText } from './qr.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const DIST = join(ROOT, 'dist');
const RESULTS = join(HERE, 'results');
const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const stop = (why) => { console.error(`\n${why}\n`); process.exit(1); };

if (!existsSync(join(DIST, 'index.html'))) stop('There is no build yet. Run this first:  npm run build');
const newest = (dir) => Math.max(...readdirSync(dir, { withFileTypes: true }).map((f) => (f.isDirectory() ? newest(join(dir, f.name)) : statSync(join(dir, f.name)).mtimeMs)));
if (newest(join(ROOT, 'src')) > statSync(join(DIST, 'index.html')).mtimeMs) stop('The build in dist is older than the source, so you would be testing an old version. Run this first:  npm run build');

const page = readFileSync(join(DIST, 'index.html'), 'utf8');
const BUILD = createHash('sha256').update(page).digest('hex').slice(0, 10); // the page names every hashed file, so this identifies the build
const withPanel = (exported) => page.replace('</body>', `<script>window.__DDG_TEST=${JSON.stringify({ build: BUILD, exported })}</script><script defer src="${exported ? './' : '/'}device-testing/panel.js"></script></body>`);

if (process.argv.includes('--export')) {
  const out = resolve(arg('export') ?? stop('Give a folder: --export FOLDER'));
  if (existsSync(out) && readdirSync(out).length) stop(`${out} is not empty. Choose a new folder.`);
  if ((out + sep).startsWith(DIST + sep)) stop('Choose a folder outside dist.');
  const site = join(out, '.vercel', 'output', 'static'); // the layout `vercel deploy --prebuilt` uploads as it is, without building again
  cpSync(DIST, site, { recursive: true });
  mkdirSync(join(site, 'device-testing'));
  cpSync(join(HERE, 'panel.js'), join(site, 'device-testing', 'panel.js'));
  writeFileSync(join(site, 'index.html'), withPanel(true).replace('<head>', '<head><meta name="robots" content="noindex, nofollow">'));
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
const net = wanted ? nets.find((n) => n.address === wanted) : nets.find((n) => score(n) > 0);
if (wanted && !net) stop(`${wanted} is not a private address of this computer. Found: ${nets.map((n) => `${n.address} (${n.name})`).join(', ') || 'none'}`);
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
/** One line per player or device session, openable in Excel. Text that a spreadsheet would run as a formula is defused. */
const COLUMNS = {
  player: ['when', 'build', 'player', 'device', 'browser', 'loadingSeconds', 'firstGrabSeconds', 'firstCheckpointSeconds', 'drops', 'playedSeconds', 'fun', 'difficulty', 'replay', 'invite', 'frustrating', 'funniest', 'suggestion'],
  device: ['when', 'build', 'session', 'device', 'browser', 'graphics', 'software', 'screen', 'loadingSeconds', 'endlessFps', 'endlessLow', 'storyFps', 'storyLow', 'trafficFps', 'trafficLow', 'yes', 'no', 'skipped', 'errors'],
};
const cell = (v) => { let s = String(v ?? '').replace(/\r?\n/g, ' '); if (/^[=+\-@\t]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; };
function save(r) {
  if (!r || typeof r !== 'object' || !Object.hasOwn(COLUMNS, r.kind) || typeof r.row !== 'object' || !r.row) throw new Error('not a result');
  mkdirSync(RESULTS, { recursive: true });
  const when = new Date().toISOString();
  const label = String(r.row.player || r.row.session || 'result').replace(/[^\w-]+/g, '-').slice(0, 40);
  const name = `${when.slice(0, 19).replace(/[:T]/g, '-')}-${r.kind}-${label}-${createHash('sha1').update(when + Math.random()).digest('hex').slice(0, 4)}.json`;
  writeFileSync(join(RESULTS, name), JSON.stringify(r, null, 1));
  const csv = join(RESULTS, r.kind === 'player' ? 'players.csv' : 'devices.csv');
  const cols = COLUMNS[r.kind];
  if (!existsSync(csv)) writeFileSync(csv, '\ufeff' + cols.join(',') + '\r\n');
  appendFileSync(csv, cols.map((c) => cell(c === 'when' ? when : r.row[c])).join(',') + '\r\n');
  console.log(`  saved: ${relative(ROOT, join(RESULTS, name))}`);
}
const saved = () => (existsSync(RESULTS) ? readdirSync(RESULTS).filter((f) => f.endsWith('.json')).sort().reverse().slice(0, 100).map((f) => { try { const r = JSON.parse(readFileSync(join(RESULTS, f), 'utf8')); return { file: f, kind: r.kind, row: r.row }; } catch { return null; } }).filter(Boolean) : []);

function answer(req, res) {
  const from = (req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
  const laptop = from === '127.0.0.1' || (net && from === net.address);
  const host = req.headers.host ?? '';
  // only this network, and only by the addresses printed at the start (a web page elsewhere can't reach in through a made-up name)
  if (!(laptop || sameNet(from)) || ![`localhost:${PORT}`, `127.0.0.1:${PORT}`, net && `${net.address}:${PORT}`].includes(host)) return send(req, res, 'Not for you', 'text/plain', 403);
  let path;
  try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return send(req, res, 'Bad address', 'text/plain', 400); }
  if (req.method === 'POST' && path === '/device-testing/result') {
    const origin = req.headers.origin;
    if ((origin && origin !== `http://${host}`) || !/^application\/json/.test(req.headers['content-type'] ?? '')) return send(req, res, 'No', 'text/plain', 403);
    let size = 0; const parts = [];
    req.on('data', (d) => { size += d.length; if (size > 300_000) { send(req, res, 'Too big', 'text/plain', 413); req.destroy(); } else parts.push(d); });
    req.on('end', () => { if (size > 300_000) return; try { save(JSON.parse(Buffer.concat(parts).toString('utf8'))); send(req, res, '{"ok":true}', TYPES['.json']); } catch { if (!res.headersSent) send(req, res, 'Not a result', 'text/plain', 400); } });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(req, res, 'No', 'text/plain', 405);
  if (path === '/' || path === '/index.html') return send(req, res, withPanel(false), TYPES['.html']);
  if (path === '/device-testing/panel.js') return send(req, res, readFileSync(join(HERE, 'panel.js')), TYPES['.js']);
  if (path === '/device-testing/form') return send(req, res, readFileSync(join(HERE, 'form.html')), TYPES['.html']);
  if (path.startsWith('/device-testing')) {
    if (!laptop) return send(req, res, 'Open this page on the laptop', 'text/plain', 403); // results stay with you
    if (path === '/device-testing/qr.svg' && PHONE) { const p = /^P\d{1,2}$/.exec(new URL(req.url, 'http://x').searchParams.get('player') ?? ''); return send(req, res, qrSvg(PHONE + (p ? `?player=${p[0]}` : '')), TYPES['.svg']); }
    if (path === '/device-testing/results.json') return send(req, res, JSON.stringify(saved()), TYPES['.json']);
    if (path === '/device-testing/' || path === '/device-testing') return send(req, res, readFileSync(join(HERE, 'hub.html'), 'utf8').replace('"__INFO__"', JSON.stringify({ phone: PHONE, network: net?.name ?? null, build: BUILD, local: LOCAL }).replace(/</g, '\\u003c')).replace('<!--QR-->', PHONE ? qrSvg(PHONE) : ''), TYPES['.html']);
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

console.log(`\nDon't Drop Grandma: device testing. Build ${BUILD}\n`);
if (PHONE) {
  console.log(qrText(PHONE));
  console.log(`  Phones on the same Wi-Fi:  ${PHONE}     (network: ${net.name})`);
} else console.log('  No Wi-Fi or other private network found: only this computer can play. Connect to your Wi-Fi and start again.');
console.log(`  This laptop:               ${LOCAL}/\n  Results and the QR code:   ${LOCAL}/device-testing/`);
const others = nets.filter((n) => n !== net);
if (others.length) console.log(`\n  Wrong network? This computer also has: ${others.map((n) => `${n.address} (${n.name})`).join(', ')}\n  Choose one with:  node device-testing/serve.mjs --ip ADDRESS`);
console.log('\n  Press Ctrl + C to stop.\n');
const close = () => { console.log('\nStopped. Nobody can reach the game any more.'); servers.forEach((s) => { s.close(); s.closeAllConnections?.(); }); process.exit(0); };
process.on('SIGINT', close); process.on('SIGTERM', close);
