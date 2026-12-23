import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/** Every exported GLB, inlined by Vite as a data URL (no file system or network needed). */
const INLINE = import.meta.glob(['../../src/assets/models/**/*.glb', '../../src/assets/animations/*.glb'], { query: '?inline', import: 'default', eager: true }) as Record<string, string>;

export function inlineFor(id: string): string | undefined {
  const key = Object.keys(INLINE).find((k) => k.endsWith(`/${id}.glb`));
  return key ? INLINE[key] : undefined;
}

/** File size in KB of an exported GLB. */
export function kbOf(id: string): number {
  const d = inlineFor(id)!;
  return ((d.length - d.indexOf(',') - 1) * 3) / 4 / 1024;
}

/**
 * Parse a GLB the way the browser does (Meshopt included). Node has no image decoder, so textures
 * come back as empty placeholders — geometry, skins, morphs and animations are real.
 */
export function parseAsset(id: string): Promise<GLTF> {
  const dataUrl = inlineFor(id);
  if (!dataUrl) throw new Error(`${id}.glb not found under src/assets/models or src/assets/animations`);
  const bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'test_placeholder_textures', loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  return new Promise((ok, fail) => loader.parse(bytes.buffer, '', ok, fail));
}
