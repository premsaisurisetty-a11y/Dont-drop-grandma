# Performance (re-measured 2026-12-20, after Phase 3)

| Metric | Value | Notes |
|---|---|---|
| Production JS bundle | 4.9 MB raw / **1.8 MB gzip** | Mostly Rapier WASM, inlined as base64 by the `-compat` package |
| CSS | 12 KB | |
| Audio assets | 0 KB | Everything synthesised |
| Netlib (previously measured) | 23 KB | Bundled with the game to keep multiplayer available in open tabs during deployments |
| Network: snapshot | ~350 bytes JSON, 20 Hz → **~7 KB/s per client** | Measured in `tests/integration/multiplayer.test.ts` |
| Network: input | ~60 bytes, 30 Hz → ~2 KB/s per client | |
| Headless sim speed | ~32 s of game time in ~1 s of CPU | Node, autopilot test, full house |
| Browser FPS | 15 fps | **Not representative.** Headless Chrome, software WebGL, 2 CPU cores, no GPU |
| Real desktop / mobile FPS | **not yet measured** | Needs a real device; see below |

## Already in place
- Fixed-step physics with interpolation (render rate independent of physics)
- Adaptive pixel ratio (drops to 0.75× below 45 fps, recovers above 58)
- One 1024² shadow map that follows the chair; no post-processing
- Primitive geometry only, no textures

## To do
- Measure on a low-end laptop and a mid-range phone (Chrome DevTools Performance plus the in-game fps counter, to be added)
- Switch to `@dimforge/rapier3d` (non-compat, separate .wasm file) to cut about 30% of download and allow streaming compilation
- Reuse temporary vectors in `Renderer.updateCamera` and in `Simulation` to stop per-frame allocations
- KTX2 / Meshopt once real GLB assets arrive
