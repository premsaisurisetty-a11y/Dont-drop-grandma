// Stops private paths and keys from getting into Git. A .blend saved from a Blender window remembers C:\Users\<name>\...
//   npm run check:private        every file Git knows or would add
//   ... -- --staged              only what is about to be committed (.githooks/pre-commit)
// Exit code 1 and a list if something is found. It only reads.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { zstdDecompressSync } from 'node:zlib';

const staged = process.argv.includes('--staged');
const git = (...a) => execFileSync('git', ['-c', 'core.quotepath=off', ...a], { maxBuffer: 1 << 30 });
const files = (staged ? git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z') : git('ls-files', '-co', '--exclude-standard', '-z')).toString().split('\0').filter(Boolean);

/** A compressed .blend is many small zstd frames one after another; Node only unpacks the first, so unpack each. */
function unpack(b) {
  const magic = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
  if (!b.subarray(0, 4).equals(magic)) return b;
  const parts = [];
  for (let i = 0; i >= 0; i = b.indexOf(magic, i + 1)) {
    try { parts.push(zstdDecompressSync(b.subarray(i))); } catch { /* these four bytes were data, not a frame */ }
  }
  return Buffer.concat(parts);
}

const HOME = /(?:[A-Za-z]:[\\/]+Users[\\/]+|\/(?:home|Users)\/)(?!<|Public|%|\$|name\b|you\b|user\b|\.\.\.)[\w.-]+/g;
const BLEND = /\b[A-Za-z]:[\\/]+[\w. '-]+[\\/][^\0\n]{0,60}/g; // any absolute Windows path
const KEYS = /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{30,}|\bsk-[A-Za-z0-9_-]{32,}/g;
const NAMES = /(^|\/)(\.env(\..+)?|.*\.(pem|key|p12)|credentials.*\.json|_backups\/.*|_autosave\/.*|.*\.blend\d+)$/;

const found = [];
for (const f of files) {
  if (NAMES.test(f) && !f.endsWith('.example')) found.push([f, 'this kind of file stays private']);
  let b;
  try { b = staged ? git('show', `:${f}`) : readFileSync(f); } catch { continue; } // deleted, not committed yet
  const blend = f.endsWith('.blend');
  const text = (blend ? unpack(b) : b).toString('latin1');
  const hits = [...text.matchAll(HOME), ...(blend ? text.matchAll(BLEND) : []), ...text.matchAll(KEYS)].map((m) => m[0]);
  // never print a key, and no more of a path than it takes to find it
  for (const h of new Set(hits)) found.push([f, h.length > 24 ? `${h.slice(0, 24)}...` : h]);
}
if (!found.length) console.log(`check:private: ${files.length} files, nothing private.`);
else {
  console.error(`check:private: ${found.length} finding(s)\n${found.slice(0, 40).map(([f, h]) => `  ${f}: ${h}`).join('\n')}\n\nBlender files: art/blender/scripts/clean_blend.py makes a clean copy (docs/ASSET_MANIFEST.md).`);
  process.exit(1);
}
