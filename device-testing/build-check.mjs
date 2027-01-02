/** Is the game in ../dist newer than everything it is made from? Used by the server and by START_PLAYER_TESTING.cmd. */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const MADE_FROM = ['src', 'public', 'index.html', 'vite.config.ts', 'tsconfig.json', 'package.json', 'package-lock.json', 'scripts/physics-wasm.mjs'];
const newest = (path) => { const s = statSync(path); if (!s.isDirectory()) return { path, at: s.mtimeMs }; return readdirSync(path).map((f) => newest(join(path, f))).reduce((a, b) => (b.at > a.at ? b : a), { path, at: 0 }); };

/** 'missing', 'old' (with the file that is newer) or 'current' */
export function buildState(root) {
  const built = join(root, 'dist', 'index.html');
  if (!existsSync(built)) return { state: 'missing' };
  const last = MADE_FROM.map((f) => join(root, f)).filter(existsSync).map(newest).reduce((a, b) => (b.at > a.at ? b : a), { path: '', at: 0 });
  return last.at > statSync(built).mtimeMs ? { state: 'old', newer: last.path } : { state: 'current' };
}
