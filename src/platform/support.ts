/** What the game can't do without, checked before anything is loaded. Null = this browser can play. */
export function missingSupport(doc: Document = document): string | null {
  if (typeof WebAssembly !== 'object') return 'This browser is too old for the game. Please update it, or try a recent Chrome, Edge, Firefox or Safari.';
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = doc.createElement('canvas').getContext('webgl2');
  } catch {
    /* some browsers throw when graphics are switched off */
  }
  if (!gl) return 'This browser can’t draw 3D right now. Turn on “hardware acceleration” in its settings, update it, or try a recent Chrome, Edge, Firefox or Safari.';
  gl.getExtension('WEBGL_lose_context')?.loseContext(); // browsers only allow a few of these at once
  return null;
}

/** The technical reason a start failed → something a player can act on. */
export function explainStart(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e);
  if (/did not download|failed to fetch|networkerror|load failed/i.test(raw)) return 'Part of the game didn’t download. Check your internet connection and reload the page.';
  if (/webgl/i.test(raw)) return 'This browser couldn’t start 3D graphics. Close other games or tabs, then reload the page.';
  if (/memory|allocation/i.test(raw)) return 'This device ran out of memory. Close other tabs, then reload the page.';
  return 'The game couldn’t start. Please reload the page.';
}
