import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { physicsWasm } from './scripts/physics-wasm.mjs';

// `npm run build` → normal multi-file build in dist/.
// `npm run build:poki` → Poki SDK-enabled build in dist-poki/.
// `npm run build:single` → one self-contained HTML file in dist-single/ (easy sharing/testing).
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'single' ? [viteSingleFile()] : [physicsWasm()],
  // Blender exports (src/assets/models/**/*.glb) are static assets: hashed URLs in dist/dist-poki,
  // inlined in the single-file build.
  assetsInclude: ['**/*.glb'],
  build: {
    outDir: mode === 'poki' ? 'dist-poki' : mode === 'single' ? 'dist-single' : 'dist',
    // Wipe the output folder on every build so old hashed files never pile up, and write
    // .vite/manifest.json: the exact list of files this build uses (anything else is stale).
    emptyOutDir: true,
    manifest: mode !== 'single',
    target: 'es2022',
    chunkSizeWarningLimit: 3000,
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
  },
}));
