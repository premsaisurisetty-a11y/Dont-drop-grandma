// Optimise the Blender environment kits for the web:
//   art/blender/environment/export/<kit>.glb  (written by build_environment.py)
//   -> src/assets/models/environment/<kit>.glb (what the game ships)
// gltfpack (MIT, devDependency): vertex quantisation (KHR_mesh_quantization) + Meshopt compression.
// -kn keeps the named prop nodes, -km keeps the shared DDG_Env* materials. Three.js decodes both
// extensions with the Meshopt decoder the AssetManager already uses.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'art', 'blender', 'environment', 'export');
const dst = join(root, 'src', 'assets', 'models', 'environment');
mkdirSync(dst, { recursive: true });
const bin = join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'gltfpack.cmd' : 'gltfpack');
for (const kit of ['env_house', 'env_street', 'env_town', 'env_signs']) {
  const input = join(src, `${kit}.glb`);
  if (!existsSync(input)) {
    console.warn(`skip ${kit}: ${input} not found (run build_environment.py in Blender first)`);
    continue;
  }
  const output = join(dst, `${kit}.glb`);
  execFileSync(bin, ['-i', input, '-o', output, '-kn', '-km', '-cc'], { stdio: 'inherit', shell: process.platform === 'win32' });
  console.log(`${kit}: ${(statSync(input).size / 1024).toFixed(1)} KB -> ${(statSync(output).size / 1024).toFixed(1)} KB`);
}
