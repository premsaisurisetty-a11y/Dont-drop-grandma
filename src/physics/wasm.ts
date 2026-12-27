/** "\0asm": what every WebAssembly file starts with. */
const isWasm = (b: ArrayBuffer) => b.byteLength > 8 && new DataView(b).getUint32(0) === 0x0061736d;

/**
 * Fetches the physics engine for the normal and Poki builds (see scripts/physics-wasm.mjs): the small gzipped
 * file, unzipped here, or the plain one when the browser can't unzip or the small one didn't arrive intact.
 */
export async function loadPhysicsWasm(gzUrl: string, plainUrl: string): Promise<ArrayBuffer> {
  if (typeof DecompressionStream === 'function') {
    try {
      const res = await fetch(gzUrl);
      if (res.ok && res.body) {
        const bytes = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
        if (isWasm(bytes)) return bytes;
      }
    } catch {
      /* the plain file below */
    }
  }
  const res = await fetch(plainUrl);
  const bytes = res.ok ? await res.arrayBuffer() : new ArrayBuffer(0);
  if (!isWasm(bytes)) throw new Error('part of the game did not download. Check your connection and reload the page.');
  return bytes;
}
