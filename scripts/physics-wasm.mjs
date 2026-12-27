import { gzipSync } from 'node:zlib';

/**
 * Vite plugin: ships the physics engine as a file instead of as text inside the JavaScript.
 *
 * @dimforge/rapier3d-compat carries its 3 MB WebAssembly as a base64 string, which compresses badly
 * (about 450 kB more to download) and makes the browser parse a 4 MB string first. At build time this takes
 * that string out, writes it as two files, and lets src/physics/wasm.ts fetch them:
 *   physics-gz-….bin   gzipped by us, so it is small on every host, whatever that host compresses
 *   physics-….wasm     as it is, only fetched by browsers that can't unzip, or if the first one fails
 * The bytes are the package's own, so they always match its version. Not used for the single-file build
 * (which must stay one file), the dev server or the tests: those keep the package's built-in copy.
 */
export function physicsWasm() {
  let gzRef = '';
  return {
    name: 'ddg-physics-wasm',
    apply: 'build',
    transform(code, id) {
      if (!/rapier3d-compat[\\/]dist[\\/]rapier\.mjs/.test(id)) return null;
      const found = /[\w$]+\.toByteArray\((["'`])([A-Za-z0-9+/=]{100000,})\1\)\.buffer/.exec(code);
      if (!found) this.error('The physics package no longer carries its WebAssembly the way scripts/physics-wasm.mjs expects. Check the package version.');
      const bytes = Buffer.from(found[2], 'base64');
      gzRef = this.emitFile({ type: 'asset', name: 'physics-gz.bin', source: gzipSync(bytes, { level: 9 }) });
      const rawRef = this.emitFile({ type: 'asset', name: 'physics.wasm', source: bytes });
      const loader = `(yield __ddgPhysicsWasm(import.meta.ROLLUP_FILE_URL_${gzRef}, import.meta.ROLLUP_FILE_URL_${rawRef}))`;
      const out = code.slice(0, found.index) + loader + code.slice(found.index + found[0].length);
      return { code: `import { loadPhysicsWasm as __ddgPhysicsWasm } from '/src/physics/wasm.ts';\n${out}`, map: null };
    },
    /** Start that download together with the JavaScript instead of after it. */
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const file = Object.keys(ctx.bundle ?? {}).find((f) => /physics-gz-.*\.bin$/.test(f));
        return file ? [{ tag: 'link', attrs: { rel: 'preload', as: 'fetch', crossorigin: true, href: `./${file}` }, injectTo: 'head' }] : [];
      },
    },
  };
}
