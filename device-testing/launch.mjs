/**
 * What START_PLAYER_TESTING.cmd and OPEN_TEST_RESULTS.cmd run.
 *   node device-testing/launch.mjs              check everything, then start a test
 *   node device-testing/launch.mjs --view       look at existing results, without a test
 *   (--no-open: don't open the browser; --port, --ip and --results are passed on to serve.mjs)
 * It changes no Windows setting, and nothing in the game.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { dirname, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { buildState } from './build-check.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VIEW = process.argv.includes('--view'), OPEN = !process.argv.includes('--no-open');
const TEST_PORTS = [4173, 4180, 4187], VIEW_PORT = 4193; // 4173 is also used by `npm run preview`
const line = (what, how) => console.log(`  ${what.padEnd(16)} ${how}`);
const stop = (...why) => { console.log(`\n  ${why.join('\n  ')}\n`); process.exit(1); };
const json = (f) => { try { return JSON.parse(readFileSync(join(ROOT, f), 'utf8')); } catch { return null; } };
const open = (url) => { if (OPEN) spawn(...(process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]]), { stdio: 'ignore', detached: true }).on('error', () => console.log(`  Please open it yourself: ${url}`)).unref(); };
const npm = (...a) => spawnSync(['npm', ...a].join(' '), { cwd: ROOT, stdio: 'inherit', shell: true }).status === 0;
const yes = async (question) => { if (!process.stdin.isTTY) return false; const r = createInterface({ input: process.stdin, output: process.stdout }); const a = await r.question(`\n  ${question} (Y/N) `); r.close(); return /^y/i.test(a.trim()); };
/** Our own server on that port? It alone answers this address with a list. */
const ours = (port) => new Promise((ok) => {
  const q = get({ host: '127.0.0.1', port, path: '/device-testing/live.json', timeout: 3000 }, (r) => { let t = ''; r.on('data', (d) => (t += d)); r.on('end', () => { try { ok(r.statusCode === 200 && Array.isArray(JSON.parse(t))); } catch { ok(false); } }); });
  q.on('error', () => ok(false)); q.on('timeout', () => { q.destroy(); ok(false); });
});
const free = (port) => new Promise((ok) => { const s = createServer(); s.once('error', () => ok(false)); s.listen(port, '127.0.0.1', () => s.close(() => ok(true))); });
const page = (port, tab) => `http://localhost:${port}/device-testing/#${tab}`;

console.log(`\n  DON'T DROP GRANDMA!  ${VIEW ? 'Results of the player tests' : 'Player test'}\n`);

const [major, minor] = process.versions.node.split('.').map(Number);
if (!(major > 22 || (major === 22 && minor >= 12) || (major === 20 && minor >= 19))) stop(`Node.js ${process.versions.node} is too old.`, 'Install the LTS version from https://nodejs.org and start this again.');
line('Node.js', `OK, ${process.versions.node}`);

const given = process.argv.indexOf('--port') > 0 ? Number(process.argv[process.argv.indexOf('--port') + 1]) : null;
for (const p of given ? [given] : VIEW ? [...TEST_PORTS, VIEW_PORT] : TEST_PORTS) if (await ours(p)) {
  console.log(`\n  ${VIEW && p !== VIEW_PORT ? 'A test is running in another window, and its page shows the results too.' : 'This is already running in another window.'}\n  Opening ${page(p, VIEW ? 'results' : 'invite')}\n`);
  open(page(p, VIEW ? 'results' : 'invite')); process.exit(0);
}

if (!VIEW) {
  const wants = { ...json('package.json')?.dependencies, ...json('package.json')?.devDependencies }, lock = json('package-lock.json')?.packages ?? {};
  const NOT_NEEDED = ['gltfpack', 'vitest']; // for the art files and the automated tests, not for building the game
  const wrong = Object.keys(wants).filter((n) => !NOT_NEEDED.includes(n)).filter((n) => json(`node_modules/${n}/package.json`)?.version !== lock[`node_modules/${n}`]?.version);
  const build = buildState(ROOT);
  line('Packages', wrong.length ? `${wrong.length} missing or different (${wrong.slice(0, 3).join(', ')}${wrong.length > 3 ? ' …' : ''})` : 'OK');
  line('Game build', { current: 'OK, up to date', missing: 'not there yet', old: `older than ${relative(ROOT, build.newer ?? '')}` }[build.state]);
  if (build.state !== 'current') {
    if (wrong.length) {
      if (!(await yes('To build the game, its packages have to be installed. Free, needs internet, takes about a minute. Install now?'))) stop('Nothing was installed. To do it yourself, type in this folder:  npm.cmd ci');
      if (!npm('ci')) stop('The installation failed. The reason is in the lines above.', 'Nothing was started.');
    }
    console.log('\n  Building the game, less than a minute …\n');
    if (!npm('run', 'build') || buildState(ROOT).state !== 'current') stop('The build failed. The reason is in the lines above.', 'Nothing was started.');
  } else if (wrong.length) console.log('                   (not needed now, because the build is up to date)');
}

let port = given;
for (const p of VIEW ? [VIEW_PORT, VIEW_PORT + 7] : TEST_PORTS) port ??= (await free(p)) ? p : null;
if (!port) stop('The ports this kit uses are taken by other programs. Close them, or add:  --port 4300');
if (!given) process.argv.push('--port', String(port));
process.argv.push('--launched', ...(VIEW ? ['--results-only'] : []));
await import('./serve.mjs');

console.log(VIEW ? '  No test is running: nobody can join, and phones can\'t reach this page.\n'
  : `  If Windows asks about Node.js, allow "Private networks" only. This launcher doesn't change your firewall.
  If a phone can't open the page, see "The phone can't open the page" in device-testing\\PLAYER_TESTS.md.\n`);
console.log('  TO STOP:  type  S  and press Enter in this window. Everything is saved the moment it happens.');
console.log('            (Ctrl + C works too. If Windows then asks "Terminate batch job", answer Y.)\n');
open(page(port, VIEW ? 'results' : 'invite'));
process.stdin.setEncoding('utf8');
process.stdin.on('data', (t) => { if (/^\s*(s|stop|q|quit|exit)\s*$/im.test(t)) process.emit('SIGINT'); });
process.stdin.on('error', () => {});
