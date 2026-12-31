# Performance

## With the platforms (development copy, 29 December 2026)

Same cloud computer without a graphics card, 1280×720, Medium, four carriers, same seed and sections; before and after measured one after the other. **On real laptops and phones: NOT TESTED.**

| | Before | After |
|---|---|---|
| Draw calls, Endless sections | 220–268 | 222–257 |
| Triangles | 95–141k | 103–142k |
| One step of the simulation | 0.07–0.27 ms | 0.07–0.29 ms |
| Memory (JavaScript) after clearing up | 25.9–26.5 MB | 26.8–27.5 MB |
| Everything over the wire, compressed | 5,837 kB | 5,966 kB (+129: three models 111, code 15) |
| JavaScript, compressed: `dist` / `dist-poki` / `dist-single` | 366 / 338 / 2,713 kB | 381 / 353 / 2,785 kB |
| On disk: `dist` / `dist-poki` / `dist-single` | 6.89 / 6.79 / 7.14 MB | 7.05 / 6.94 / 7.34 MB |
| Network, host to each guest | 9.2 KB/s | 9.7–10.8 KB/s beside a platform |

- Busiest platform (all seen in the playground): 177–180 draw calls, 81–102k triangles.
- Nine trips past all twelve platforms leave the same 116 shapes, 187 textures and 52 programs (`tests/e2e/platforms.py` repeats it).

## With the Endless machines (28 December 2026)

Same cloud computer without a graphics card, 1280×720, Medium. "Before" is `87307d4`; both were measured one after the other. **On real laptops and phones: NOT TESTED.** Pictures per second here (3–5) mean nothing for players.

| Scene | Draw calls | Triangles | Memory (JavaScript), MB |
|---|---|---|---|
| Story: five places | same, market 189 → 195 | same, market 93.6k → 96.4k | same within noise |
| Endless, early | 189 → 196 | 85.3k → 88.4k | 26 → 29 |
| Section 5: hammer | 200 → 191 | 84.4k → 90.7k | 30 → 31 |
| Section 7: belt | 213 → 226 | 98.5k → 101.3k | 29 → 31 |
| Section 11: water cannon | 217 → 218 | 84.4k → 94.3k | 30 → 31 |
| Section 35: deep in a run | 222 → 239 | 85.4k → 89.9k | 31 → 33 |
| Busy crossing, Hard | 247 → 260 | 106.7k → 110.1k | 26 → 29 |
| Two players, host | 162 → 162 | 63.9k → 58.0k | 21 → 21 |

The market in Story did not change; its small difference is traffic passing at another moment. Endless sections 5 and up hold different obstacles than before, so they compare "what is there now" with "what was there".

| | Before | After |
|---|---|---|
| First visit, downloaded | 2,574 kB | 2,751 kB (+177: three models and their code) |
| Menu usable, slow 4G | 13.4 s | 14.3 s |
| Playing, slow 4G | 18.0 s | 18.6 s |
| JavaScript, compressed: `dist` / `dist-poki` / `dist-single` | 337 / 309 / 2,534 kB | 351 / 323 / 2,681 kB |
| On disk: `dist` / `dist-poki` / `dist-single` | 6.67 / 6.56 / 6.86 MB | 6.87 / 6.76 / 7.12 MB |
| One step of the simulation | 0.2–0.4 ms | 0.2–0.4 ms |
| Network, host to each guest | 9.0 KB/s | 9.3–9.6 KB/s in front of a machine |

**After the entertainment pass** (same evening, measured one after the other): first visit 2,751 → 2,756 kB; draw calls and triangles in the four machine sections 191 / 226 / 223 / 240 → 191 / 226 / 227 / 241 and 90.7k / 101.3k / 96.0k / 90.0k → 90.7k / 101.3k / 96.8k / 91.1k; memory within 1 MB; a simulation step 0.2–0.5 ms in both. The new effects draw nothing until something happens: water is one more draw call while it flies, the dizzy stars one, a comic star three. Snapshots are the same size.

**After the toy truck and ball pass** (29 December, no graphics card, high quality, four carriers, six sections with toys): 220–268 → 226–272 draw calls (a section with toys paints its lane in one draw call and its arrows in another), 95–126k → 97–126k triangles, a simulation step 0.1–0.2 → 0.1–0.3 ms (noisy), scripts 1,359 → 1,371 kB before compression, no new files. Lane shapes are freed with the last lane.

- The machines share materials and shapes: barriers, rails and rollers are drawn in one call each, and small parts cast no shadow.
- Repeated trips past 60 sections of machines leave no shape or texture behind (`tests/e2e/machines.py`; the check was tried with a planted leak and catches it).
- **If the download has to shrink:** load the three kits after the menu is up. The stand-ins cover the time until they arrive.

## Where it stands (25 December 2026)

**Frame rates on real laptops and phones: NOT TESTED.** Goals: 60 FPS on a mid-range laptop, 30 on a mid-range phone. They stay goals until somebody fills in `docs/DEVICE_TESTING.md`.

Everything below was measured on a cloud computer **without a graphics card** (Chrome drawing with the processor, 1280×720, Medium). Draw calls, triangles, memory and download sizes mean the same everywhere. Frames per second (2–5 here) and milliseconds do not carry over to players' devices. On a computer with a graphics card: `npm run report:perf -- --hardware`.

"Before" is commit `8ec60fd`.

| Scene | Draw calls | Triangles | Memory (JavaScript), MB |
|---|---|---|---|
| Menu | 154 → **137** | 84.5k → **76.2k** | 29 → 21 |
| Living room | 175 → **155** | 72.5k → **69.2k** | 34 → 27 |
| Kitchen | 368 → **294** | 109.0k → **89.4k** | 34 → 26 |
| Neighbourhood | 286 → **255** | 116.7k → **110.1k** | 33 → 26 |
| Market | 198 → **172** | 92.1k → **86.7k** | 33 → 26 |
| Bingo Hall | 143 → **124** | 65.2k → **61.9k** | 34 → 26 |
| Endless | 212 → **188** | 89.7k → **85.3k** | 32 → 24 |
| Busy crossing, Hard | 247 → **221** | 103.2k → **98.5k** | 33 → 25 |
| Four carriers | 226 → **200** | 105.4k → **100.3k** | 37 → 27 |
| Emergency | 231 → **206** | 104.9k → **99.8k** | 31 → 27 |
| Without the face window | 217 → **194** | 105.2k → **100.0k** | 32 → 23 |
| With the face window | 230 → **203** | 105.1k → **99.8k** | 31 → 23 |
| Two players, host | 177 → **162** | 61.9k → **61.1k** | 29 → 23 |
| Two players, guest | 177 → **160** | 61.9k → **61.0k** | 28 → 20 |

| First visit | Downloaded | Menu usable | Playing |
|---|---|---|---|
| No limit | 3,000 → **2,573 kB** | 1.3 → **1.1 s** | 10.1 → 9.4 s |
| Fast 4G (9 Mbit/s, 60 ms) | 3,000 → **2,573 kB** | 3.7 → **2.7 s** | 12.4 → 10.0 s |
| Slow 4G (1.6 Mbit/s, 150 ms) | 3,000 → **2,573 kB** | 16.1 → **13.5 s** | 25.4 → 22.3 s |

| Build | Size on disk | JavaScript | JavaScript, compressed |
|---|---|---|---|
| dist | 6.50 → 6.66 MB | 5.40 → 1.30 MB | 1941 → 338 kB |
| dist-poki | 6.40 → 6.56 MB | 5.30 → 1.20 MB | 1914 → 311 kB |
| dist-single | 6.85 → 6.86 MB | 6.85 → 6.86 MB | 2527 → 2530 kB |

The JavaScript needed to prepare a picture did not change (9.7 → 9.6 ms on average on this slow machine, with much noise): the gain is in what the graphics card has to do and in the download. The build folders grew by 0.16 MB because they also hold an uncompressed copy of the physics engine, which only old browsers fetch.

Endless and multiplayer scenes vary a little between runs, because routes differ.

- **What cost the most:** drawing calls, above all the kitchen, where every small object was also drawn a second time for its shadow. The physics takes 0.3–0.5 ms a step and is not a bottleneck.
- **What changed:** small parts cast no shadow; vehicles behind the fog, far cookies and far story boxes are not drawn; the little window with Grandma's face skips what it can't show; menus draw 30 pictures a second; the physics engine is its own compressed file instead of text inside the JavaScript.
- **What did not:** anything you can bump into, every hazard and warning, the collision shapes and the 60 steps a second of the simulation.
- **Grandma's face window** costs 8–13 draw calls.
- **Auto graphics** has five steps. It needs two slow readings to go down and ten good seconds to go up, remembers a step that was too much, and starts from the last good one next time. A level you choose yourself is never changed.
- **Half an hour of play** (`npm run report:stress`, 31.5 min, 1,933 chunks): memory levels off at 18 MB, textures 69, shapes about 232, frame time 51 → 54 ms. Nothing grows.

# Earlier measurements

Kept for comparison; some of it has been overtaken by the above.

## 23 December 2026, after the environment kits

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
- Auto graphics in five steps (`src/rendering/AutoQuality.ts`)
- One 1024² shadow map that follows the chair; no post-processing
- Environment: InstancedMesh per prop part, 4 shared materials for all kits, story sections + Endless
  chunks hidden beyond the fog, light repeated props in one shared batch, only big props cast shadows
- Sky: one gradient dome (1 draw call), fog matching the horizon, indoor/outdoor light blend
- GLBs: Meshopt (all) + vertex quantisation (environment kits, gltfpack)

## To do
- Measure on a low-end laptop and a mid-range phone (Chrome DevTools Performance plus the in-game fps counter)
- LOD / impostors for trees and houses far away if real devices need it
- Reuse temporary vectors in `Renderer.updateCamera` and in `Simulation` to stop per-frame allocations
- KTX2 textures if texture memory ever matters (today: one 256×64 atlas + one 1024×768 sign texture for the environment)
