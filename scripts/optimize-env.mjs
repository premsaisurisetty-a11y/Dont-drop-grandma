// Optimise the Blender environment kits and the Endless obstacle and platform kits for the web:
//   art/blender/environment/export/<kit>.glb  (written by build_environment.py)
//   -> src/assets/models/environment/<kit>.glb (what the game ships); the same for obstacles and platforms
// gltfpack (MIT, devDependency): vertex quantisation (KHR_mesh_quantization) + Meshopt compression.
// -kn keeps the named prop nodes, -km keeps the shared DDG_Env* materials. Three.js decodes both
// extensions with the Meshopt decoder the AssetManager already uses.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bin = join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'gltfpack.cmd' : 'gltfpack');
const KITS = { environment: ['env_house', 'env_street', 'env_town', 'env_signs'], obstacles: ['hammer', 'conveyor', 'water_cannon'], platforms: ['seesaw', 'trampoline', 'moving_bridge'] };
// The obstacle files share materials (one palette, one sticker sheet, a belt that scrolls), so their texture
// coordinates must mean the same in each: -vtf keeps them as they are instead of packing them per file.
const EXTRA = { obstacles: ['-vtf'], platforms: ['-vtf'] };
for (const [group, kits] of Object.entries(KITS)) {
  const src = join(root, 'art', 'blender', group, 'export');
  const dst = join(root, 'src', 'assets', 'models', group);
  mkdirSync(dst, { recursive: true });
  for (const kit of kits) {
    const input = join(src, `${kit}.glb`);
    if (!existsSync(input)) {
      console.warn(`skip ${kit}: ${input} not found (run its build script in Blender first)`);
      continue;
    }
    const output = join(dst, `${kit}.glb`);
    execFileSync(bin, ['-i', input, '-o', output, '-kn', '-km', '-cc', ...(EXTRA[group] ?? [])], { stdio: 'inherit', shell: process.platform === 'win32' });
    console.log(`${kit}: ${(statSync(input).size / 1024).toFixed(1)} KB -> ${(statSync(output).size / 1024).toFixed(1)} KB`);
  }
}
