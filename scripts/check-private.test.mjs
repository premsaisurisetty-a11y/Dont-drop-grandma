// Plants one leak of every kind in a throwaway repository and expects check-private.mjs to stop it.   npm run test:private
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { zstdCompressSync } from 'node:zlib';

const script = join(dirname(fileURLToPath(import.meta.url)), 'check-private.mjs');
const dir = mkdtempSync(join(tmpdir(), 'ddg-private-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' });
git('init', '-q');
git('config', 'user.name', 'Somebody');
git('config', 'user.email', 'someone.private@posteo.example');
const env = { ...process.env, CI: '' };
const check = (args = [], e = env) => { const r = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: 'utf8', env: e }); return { code: r.status, text: r.stdout + r.stderr }; };
const put = (name, content) => { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), content); git('add', '-f', name); };
const clear = () => { git('rm', '-rqf', '--ignore-unmatch', '.'); };
// put together here, so that this file itself holds nothing the check would stop
const j = (...x) => x.join('');
const HOME = j('C:', '\\Users\\', 'maria', '\\OneDrive\\Documents\\');
/** like Blender: many frames, the interesting one not first */
const blend = (text) => Buffer.concat([zstdCompressSync(Buffer.alloc(4000, 'BLENDER17-01')), zstdCompressSync(Buffer.from(`....${text}\0....`))]);

const LEAKS = {
  'user name in a compressed .blend': ['art/a.blend', blend(HOME), /user name/],
  'user name in a picture': ['art/a.png', Buffer.concat([Buffer.from([0x89, 0x50]), Buffer.from(`tEXtFile\0${HOME}a.blend`)]), /user name/],
  'user name in a model': ['src/a.glb', Buffer.from(`glTF{"uri":"${HOME}a.png"}`), /user name/],
  'a Mac or Linux home folder': ['docs/a.md', j('see /', 'home/', 'maria/game'), /user name/],
  'an absolute folder without a name, in a .blend': ['art/b.blend', blend(j('D:', '\\Work\\My games\\picture.png')), /folder of this computer/],
  'an absolute folder in a sound': ['src/a.ogg', j('OggS D:', '/Work/My games/sound.wav'), /folder of this computer/],
  'an e-mail address': ['docs/b.md', j('write to maria.k', '@', 'gmail.com'), /e-mail/],
  'the address Git signs with': ['docs/c.md', j('someone.private', '@', 'posteo.example'), /your e-mail/],
  'a GitHub token': ['src/a.ts', j('const t = "', 'ghp', '_', 'a1B2'.repeat(9), '"'), /key or token/],
  'a private key': ['a.txt', j('-----BEGIN ', 'RSA PRIVATE KEY-----'), /key or token/],
  'a password in a setting': ['src/b.json', j('{"pass', 'word": "', 'correct-horse-battery"}'), /password/],
  'a Cloudflare account': ['server/wrangler.toml', j('account', '_id = "', '0123456789abcdef'.repeat(2), '"'), /account number/],
  'an .env file': ['.env', 'A=1', /stays on your computer/],
  'private editor settings': ['.claude/settings.local.json', '{}', /stays on your computer/],
  "Blender's safety copy": ['art/a.blend1', 'x', /stays on your computer/],
  'a safety copy made by a script': ['art/blender/_autosave/a.blend', 'x', /stays on your computer/],
  'a backup folder': ['_backups/a.txt', 'x', /stays on your computer/],
};
for (const [what, [name, content, says]] of Object.entries(LEAKS))
  test(`stops ${what}`, () => {
    clear();
    put(name, content);
    for (const args of [[], ['--staged']]) {
      const r = check(args);
      assert.equal(r.code, 1, r.text);
      assert.match(r.text, says);
      assert.ok(r.text.includes(name));
      for (const secret of ['maria', 'a1B2a1B2', 'correct-horse', '0123456789abcdef', 'posteo']) assert.ok(!r.text.includes(secret), `the message repeats ${secret}`);
    }
  });

test('knows your own user name, but on a build server it does not look for it', (t) => {
  const me = userInfo().username;
  if (me.length <= 3 || /^(root|admin|user|runner|administrator)$/i.test(me)) return t.skip('this computer has a general user name');
  clear();
  put('docs/a.md', `made by ${me}`);
  assert.equal(check().code, 1);
  assert.equal(check([], { ...env, CI: 'true' }).code, 0);
});

test('lets ordinary files through', () => {
  clear();
  put('art/a.blend', blend('//previews/a.png'));
  put('docs/a.md', 'Open C:\\Users\\<name>\\Documents, or git@github.com. password: "your-password-here"');
  put('.env.example', 'KEY=');
  put('src/a.ts', "const secret = 'x'; const url = 'https://example.com/a:b/c';");
  const r = check();
  assert.equal(r.code, 0, r.text);
});

test('reminds you of the public e-mail address before a commit, without changing anything or showing it', () => {
  clear();
  put('a.md', 'x');
  const r = check(['--staged']);
  assert.equal(r.code, 0);
  assert.match(r.text, /e-mail address becomes public/);
  assert.ok(!r.text.includes('posteo'));
  assert.equal(git('config', 'user.email').toString().trim(), 'someone.private@posteo.example');
  git('config', 'user.email', '1+somebody@users.noreply.github.com');
  assert.ok(!/becomes public/.test(check(['--staged']).text));
});
