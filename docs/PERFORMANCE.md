# Performance (re-measured 2026-12-23, after the environment kits)

| Metric | Value | Notes |
|---|---|---|
| Production JS bundle | 5.3 MB raw / **1.9 MB gzip** | Mostly Rapier WASM, inlined as base64 by the `-compat` package |
| CSS + typeface | 39 KB raw / 8.4 KB gzip + 30 KB Fredoka (woff2) | |
| Blender assets (GLB) | characters + chair + cookie 567 KB, vehicles 155 KB, **environment kits 283 KB / 124 KB gzip** | each file downloaded once and cached; see docs/ASSET_MANIFEST.md |
| Audio assets | 0 KB | Everything synthesised |
| Netlib (previously measured) | 23 KB | Bundled with the game to keep multiplayer available in open tabs during deployments |
| Network: snapshot | ~350 bytes JSON, 20 Hz → **~7 KB/s per client** | Measured in `tests/integration/multiplayer.test.ts`; scenery adds nothing (derived from the seed) |
| Network: input | ~60 bytes, 30 Hz → ~2 KB/s per client | |
| Headless sim speed | ~32 s of game time in ~1 s of CPU | Node, autopilot test, full house |
| Browser FPS | 7–15 fps | **Not representative.** Headless Chrome, software WebGL (SwiftShader), 2 CPU cores, no GPU |
| Real desktop / mobile FPS | **not yet measured** | Needs a real device; see below |

## Environment: before / after (software rendering)

`python3 tests/e2e/environment.py --json out.json` puts the team at every story checkpoint and at
several Endless chunks (seed 4242) and reads `renderer.info` after a few frames (1280×720, shadows on).
"Before" = the procedural scenery (the same build with the kits blocked looks the same).

| View | Draw calls | Triangles / frame | Meshes in scene | Live geometries | Textures |
|---|---|---|---|---|---|
| living room | 124 → **124** | 32.1k → 60.8k | 523 → 480 | 132 → 146 | 30 → 33 |
| kitchen | 454 → **355** | 62.6k → 108.9k | 523 → 480 | 336 → 246 | 35 → 37 |
| hallway | 404 → **331** | 63.0k → 115.9k | 523 → 480 | 336 → 249 | 35 → 37 |
| front garden | 346 → **280** | 53.6k → 110.0k | 523 → 480 | 336 → 255 | 35 → 37 |
| Maple Street | 282 → **272** | 51.2k → 116.3k | 523 → 480 | 336 → 256 | 35 → 37 |
| Pocket Park | 234 → **236** | 43.4k → 102.5k | 523 → 480 | 336 → 260 | 35 → 37 |
| Market Avenue | 200 → **207** | 46.3k → 101.4k | 523 → 480 | 336 → 260 | 35 → 37 |
| Market Square | 147 → **158** | 34.7k → 84.1k | 523 → 480 | 336 → 260 | 35 → 37 |
| Bingo Plaza | 103 → **130** | 33.0k → 65.2k | 523 → 480 | 336 → 260 | 35 → 37 |
| Endless chunk 1 | 262 → **216** | 48.6k → 85.2k | 319 → 272 | 222 → 230 | 45 → 48 |
| Endless chunk 4 | 274 → **213** | 54.4k → 91.1k | 336 → 292 | 243 → 250 | 46 → 49 |
| Endless chunk 9 | 268 → **212** | 52.1k → 100.5k | 330 → 271 | 243 → 235 | 46 → 49 |
| Endless Main Road (since removed) | 291 → **242** | 57.8k → 97.1k | 336 → 288 | 222 → 236 | 44 → 47 |
| Endless long run (chunks 10–130), mean / max | 283 / 319 → **250 / 271** | 53.6k → 95.8k | | 248→265 vs 251→273 over the run | |

- **Draw calls:** lower or equal in 9 of 13 views (up to −22 %); +7 to +27 in the market and plaza,
  where the old scene was nearly empty and now has shops, stalls, bunting and the Bingo Hall.
- **Triangles roughly double** (≈ 55k → ≈ 100k per frame). This is the trade-off for a furnished
  house and a real neighbourhood: every visible kit prop is a real model instead of a box, and the
  houses/shops outside the fences did not exist before. ≈ 100k triangles in ≈ 250 draw calls is a
  moderate load for current mobile GPUs, but this is an estimate, not a measurement. Next lever if
  real devices struggle: LOD for trees/houses beyond ~40 m (see ROADMAP).
- **Memory:** JS heap 28.8 → 31.3 MB (before) vs 29.3 → 30.8 MB (after) over a 120-chunk Endless run;
  GPU geometries stay flat (251 → 273, same drift as before). No growth from the kits: each chunk's
  batch frees its instance buffers when it streams out, and kit geometry is shared.
- **Download:** +283 KB raw / +124 KB gzipped for the four kits (81 props).
- Mobile viewport (390×844 @2×, market): 202 calls, 100.9k triangles.

## Interface upgrade: before / after (2026-12-24, software rendering, 1280×720)

| Download, gzipped, without models | Before | After | Added |
|---|---|---|---|
| Normal build | 1,951 KB | 1,999 KB | **+48 KB** (30 typeface, 12 script, 4 styles, 2 page) |
| Poki build | 1,925 KB | 1,973 KB | +48 KB |
| Single file | 2,500 KB | 2,551 KB | +51 KB |

| View | Draw calls | Triangles |
|---|---|---|
| Menu, Endless | 164 → 147 | 65.5k → 77.3k |
| Menu, Road to Bingo (looks down the furnished house) | 164 → 322 | 73.3k → 116.5k |
| Playing, Endless | 175 → 164 | 70.2k → 70.8k |
| Playing, Road to Bingo | 175 → 175 | 78.0k → 78.0k |

- Endless views vary by a few dozen calls between runs because every route is random. Every particle on screen at once adds
  at most 2 draw calls and about 6,000 triangles; none are drawn when nothing is happening.
- Script time per frame: HUD 0.22 → 0.23 ms in Endless and 0.24 → 0.54 ms in the story house; effects under 0.1 ms.
- The menu's four carriers exist only while a menu is open. Going to the menu and back 14 times: textures level off at 63.
  (The first version leaked about 13 per visit; `AssetManager.release` now frees each character's skeleton.)
- Graphics levels: Low = 0.75× resolution, no shadows, 30 particles per pool; Medium = 1×, 1024² shadows; High = up to 1.75×,
  2048² shadows; Auto = as before, lowers the resolution when frames are slow.
- Frame rate on real devices is still unmeasured.

## Already in place
- Fixed-step physics with interpolation (render rate independent of physics)
- Adaptive pixel ratio (drops to 0.75× below 45 fps, recovers above 58)
- One 1024² shadow map that follows the chair; no post-processing
- Environment: InstancedMesh per prop part, 4 shared materials for all kits, story sections + Endless
  chunks hidden beyond the fog, light repeated props in one shared batch, only big props cast shadows
- Sky: one gradient dome (1 draw call), fog matching the horizon, indoor/outdoor light blend
- GLBs: Meshopt (all) + vertex quantisation (environment kits, gltfpack)

## To do
- Measure on a low-end laptop and a mid-range phone (Chrome DevTools Performance plus the in-game fps counter)
- LOD / impostors for trees and houses far away if real devices need it
- Switch to `@dimforge/rapier3d` (non-compat, separate .wasm file) to cut about 30% of download and allow streaming compilation
- Reuse temporary vectors in `Renderer.updateCamera` and in `Simulation` to stop per-frame allocations
- KTX2 textures if texture memory ever matters (today: one 256×64 atlas + one 1024×768 sign texture for the environment)
