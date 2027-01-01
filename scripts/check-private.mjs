// Stops private information from getting into Git: user names, folders of this computer, e-mail addresses, keys, private settings, Blender's
// safety copies. A .blend saved from a Blender window remembers C:\Users\<name>\..., a rendered picture remembers where its .blend was.
//   npm run check:private        every file Git knows or would add; GitHub runs this too
//   ... -- --staged              only what is about to be committed (.githooks/pre-commit)
// Exit code 1 and a list if something is found. It only reads, and it never prints an address or a key.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { zstdDecompressSync } from 'node:zlib';

const staged = process.argv.includes('--staged');
const git = (...a) => execFileSync('git', ['-c', 'core.quotepath=off', ...a], { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] });
const setting = (key) => { try { return git('config', '--get', key).toString().trim(); } catch { return ''; } };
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

const literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RULES = [
  ['a home folder with a user name', /(?:[A-Za-z]:[\\/]+Users[\\/]+|\/(?:home|Users)\/)(?!<|Public|%|\$|name\b|you\b|user\b|somebody\b|\.\.\.)[\w.-]+/g],
  ['a personal e-mail address', /\b[\w.+-]+@(?:gmail|googlemail|outlook|hotmail|live|yahoo|ymail|icloud|me|proton(?:mail)?|gmx|rediffmail)\.[a-z.]{2,6}\b/gi],
  ['a key or token', /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{30,}|\bsk-[A-Za-z0-9_-]{32,}|\bAIza[\w-]{35}\b|\bxox[abprs]-[\w-]{20,}|\bnpm_[A-Za-z0-9]{36}\b/g],
  ['a password or secret', /\b(?:password|passwd|secret|api_?key|access_?token|auth_?token)["']?\s*[:=]\s*["'](?!<|\$|your|example|test|xxx)[^"'\s]{12,}["']/gi],
  ['a private account number', /\baccount_id\s*[:=]\s*["']?[0-9a-f]{32}\b/g],
];
// On your own computer it also knows your name: neither is written down here. A build server's user ("runner") says nothing about anybody.
if (!process.env.CI) {
  const name = userInfo().username;
  if (name.length > 3 && !/^(root|admin|user|runner|administrator)$/i.test(name)) RULES.push(['your user name', new RegExp(`(?<![\\w.@-])${literal(name)}(?![\\w-])`, 'gi')]);
}
const mail = setting('user.email');
if (mail && !/noreply/.test(mail)) RULES.push(['your e-mail address', new RegExp(literal(mail), 'gi')]);

const ABSOLUTE = /[A-Za-z]:[\\/]{1,2}[\x20-\x7e]{14,}/; // any folder of a Windows computer: nothing an asset needs (long enough not to be chance in picture data)
const ASSET = /\.(blend|glb|gltf|png|jpe?g|webp|wav|mp3|ogg|svg|fbx|obj|mtl)$/i;
const PRIVATE_FILE = /(^|\/)(\.env(\..+)?|\.dev\.vars|\.npmrc|\.netrc|\.vercel\/.*|\.wrangler\/.*|settings\.local\.json|.*\.(pem|key|p12|pfx|kdbx)|id_(rsa|ed25519)|credentials.*\.json|_backups\/.*|_to_delete\/.*|_autosave\/.*|.*\.blend\d+|.*\.blend@)$/;
/** Preview pictures from before this check: already public, with the project's folder but no name in them. Not one more. */
const OLD_PREVIEWS = 90;

const found = [];
const previews = [];
for (const f of files) {
  if (PRIVATE_FILE.test(f) && !/\.(example|sample)$/.test(f)) found.push([f, 'this kind of file stays on your computer']);
  let b;
  try { b = staged ? git('show', `:${f}`) : readFileSync(f); } catch { continue; } // deleted, not committed yet
  const text = (f.endsWith('.blend') ? unpack(b) : b).toString('latin1');
  for (const [what, rule] of RULES) if (text.match(rule)) found.push([f, what]);
  if (ASSET.test(f) && text.match(ABSOLUTE)) (f.endsWith('.png') && /\/previews\//.test(f) ? previews : found).push([f, 'a folder of this computer']);
}
if (staged || previews.length > OLD_PREVIEWS) found.push(...previews);

if (staged && mail && !/noreply/.test(mail)) console.log('Note: your e-mail address becomes public with every commit. README.md, "Privacy", shows how to use the one GitHub gives you.');
if (!found.length) console.log(`check:private: ${files.length} files, nothing private.${!staged && previews.length ? ` (${previews.length} older preview pictures name the project's folder.)` : ''}`);
else {
  console.error(`check:private: ${found.length} finding(s)\n${found.slice(0, 40).map(([f, what]) => `  ${f}: ${what}`).join('\n')}\n
Blender files: art/blender/scripts/clean_blend.py makes a clean copy (docs/ASSET_MANIFEST.md). Pictures: save them again without metadata.`);
  process.exit(1);
}
