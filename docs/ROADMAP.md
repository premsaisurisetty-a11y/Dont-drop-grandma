# DON'T DROP GRANDMA! — Full development plan & checklist

*"One Grandma. Four Idiots. Zero Coordination."*
Browser 3D co-op physics comedy · TypeScript · Three.js · Rapier · Vite · Poki (Netlib + SDK) · $0 budget

How to use this file:
- Work top to bottom. Each milestone has a **Done when** line: don't start the next milestone's big work until it is met.
- Tick items (`[x]`) in the same commit that lands them.
- Before ticking anything, run: `npm run verify` (typecheck, unit tests, the three builds and all fifteen browser tests: smoke, endless, machines, platforms, multiplayer, peerjs, relay, grandma, chair, players, vehicles, environment, firsttime, presentation, robust).
- Tuning numbers go in `src/config/tuning.ts`; gameplay logic stays headless in `src/sim/Simulation.ts` (see `CLAUDE.md`).

---

## Where the game is today (Dec 2026)

| Area | State |
|---|---|
| Core carrying (chair physics, grip, balance, emergency catch, drops, checkpoints) | ✅ Playable |
| Grandma (moods, rage meter, dialogue, surprises, wig rescue, slipper tantrum) | ✅ Playable |
| Story route: house (living room, kitchen, hallway) → Road to Bingo (≈221 m, 8 checkpoints, traffic) | ✅ Playable |
| Endless mode (default): seeded chunks, 9 obstacle types, cars/lorries/bikes on crossings, 3 lives; from 100 m foam hammers, conveyor belts and water cannons (13 variations) | ✅ Playable; machines not yet played by people |
| Bots (1–3), Easy/Normal/Hard, achievements, best times/distances | ✅ |
| Touch controls, compact phone HUD | ✅ (not tested on real phones) |
| Online co-op: rooms, codes, Quick Play, host-authoritative sim, bot fill, drop-in, host migration; PeerJS / relay / Netlib | ✅ (not tested over the real internet) |
| Interface: animated menu, loading, HUD, results, lobby, settings, credits | ✅ One design system (not tested on real phones) |
| Audio | ✅ Synthesised placeholders, mixed; recordings needed are listed in `docs/AUDIO_NEEDS.md` |
| Art | ✅ Blender models for characters, chair, vehicles and town; ⚠️ indoor hazards still procedural |
| Poki SDK | ⚠️ Wrapper exists (`src/platform/Poki.ts`), not verified in Poki Inspector |
| Real-device performance | ❌ Not measured |
| Human playtests | ❌ None yet — **the biggest risk** |

---

## Milestone 0 — Clean up & safety net (≈ 3–4 days)

Goal: a tidy repo where every change is tested automatically.

- [ ] Commit and push all current work (Prem's changes + Endless) to GitHub
- [x] Stale build files: builds now empty their folder and write `.vite/manifest.json` (`vite.config.ts`); old copies in `dist/assets` / `dist-poki/assets` listed for deletion; `dist*/` is git-ignored
- [x] One-command verification: `npm run verify` (typecheck, tests, 3 builds, all browser tests)
- [ ] GitHub Actions workflow (`.github/workflows/ci.yml`): `typecheck`, `test`, the three builds and all browser suites on every push and pull request, with screenshots, game state and traces kept when something fails. First run (8ec60fd) failed in the browser suites; cause found and fixed (docs/FINAL_QA_REPORT.md) — tick when a run on GitHub is green
- [x] Two tabs on one computer (`?net=local`): a host that stands still no longer ends in two hosts (run #6 of GitHub, suite `machines`; `docs/NETWORK_PROTOCOL.md`, 1 January 2027)
- [x] `players.py` hand checks no longer flaky on slow software rendering (they wait for states, not milliseconds)
- [x] Fix the flaky two-window `tests/e2e/multiplayer.py` (now waits on game state instead of fixed timings)
- [x] In-game FPS / ping overlay (toggle with `F3` or `?debug`)
- [x] Error reporting: catch `window.onerror` / unhandled rejections and show a "something broke — reload" toast instead of a frozen screen
- [ ] Agree on a branch rule: `main` always builds; features in branches; one person reviews

**Done when:** CI is green on `main`, and both developers can clone, `npm ci`, `npm run dev` and play.

---

## Milestone 1 — Fun check: playtests & feel (≈ 1–2 weeks) ⭐ most important

Goal: prove that carrying Grandma is funny and fair with real people before spending time on art.

### Playtest setup
- [x] Write a short playtest plan and script: `docs/PLAYTEST.md` (add `?playtest` to the address for a "Copy playtest notes" button)
- [ ] Playtest sheet (Google Sheet): tester, device, mode, time to first grab, time to first checkpoint, drops + cause, funniest moment, most frustrating moment, "would you play again?" 1–5
- [ ] 5 solo testers (story + endless), 3 pairs in co-op on the same Wi-Fi, 2 pairs on different networks

### Targets (from `GAME_DESIGN.md`)
- [ ] New player grabs the chair within 15 s
- [ ] New player reaches the first checkpoint within 90 s
- [ ] 4 of 5 testers can explain why they dropped Grandma
- [ ] Average "play again" score ≥ 4

### Done before the playtests (simulated players only; see `GAME_DESIGN.md` for values and evidence)
- [x] First-run tutorial: seven lessons on the route, keyboard and touch, skippable, saved, replayable
- [x] Carrying feel, bot teamwork, difficulty modes and Endless crossings re-tuned with before/after measurements
- [x] Danger cues readable at gameplay distance (grip ring, lean arrows, traffic side arrows, catch checklist)
- [x] Camera rises over or moves in front of walls and lorries, looks slightly ahead, wider view on upright phones
- [x] Phone HUD: no overlaps on 10 simulated screen sizes; hold to let go; RUN shows when it's on
- [x] Endless: personal best during the run, milestones, NEW RUN, best kept when leaving early

### Tuning from the results
- [ ] Chair weight, spring strength, self-levelling (`tuning.ts` → chair/carry)
- [ ] Grip drain and emergency-catch window per difficulty (`config/difficulty.ts`)
- [ ] Traffic gaps on crossings (`tuning.ts` → traffic)
- [ ] Endless difficulty ramp (`generateChunk` in `src/maps/Endless.ts`)
- [x] Bot behaviour: brake with the leader, keep formation, wait when the leader is knocked off (re-check after playtests)
- [ ] Grandma surprise frequency (not during tight crossings, not in the tutorial)
- [ ] Re-run `npm test`: autopilot still wins with 0 drops; sloppy play still drops Grandma

### Feel features suggested by the design doc
- [x] Drop-cause line after every fall, from simulation events, same for co-op guests
- [ ] Ping / signal button for co-op without voice (point at hazard, "steady!")
- [x] Results screen: stars, time, drops, one highlight (last-second catch, wig rescue), taken only from simulation events
- [ ] Reset request in co-op needs team agreement

**Done when:** targets above are met and the team agrees the core loop is fun with placeholder art.

---

## Milestone 2 — Content: complete Story campaign + richer Endless (≈ 3–4 weeks)

Goal: enough game for 20–40 minutes of story plus endless replay.

### Story campaign (4 chapters, 2–4 min each, from `GAME_DESIGN.md`)
- [ ] Chapter select screen with lock/unlock and stars
- [ ] **Ch 1 — Out the Front Door:** rework the existing house (living room, kitchen lamp, milk spill, hallway)
- [ ] **Ch 2 — The Garden Shortcut:** wobbling plank, sprinklers, moving gates, a safe-but-long path option
- [ ] **Ch 3 — The Market Detour:** rolling produce carts, crossings, biscuit-stall cookie detour (reuse Road to Bingo pieces)
- [ ] **Ch 4 — Bingo Night:** sweeping spotlight rigs, prize trolleys, carry Grandma to her seat for the final call
- [ ] Star rules per chapter: 1★ finish, 2★ within drop allowance, 3★ clean run under par time
- [ ] Per-chapter best times and stars saved (`storage/ProgressManager.ts`)
- [ ] Ending scene
- [x] Credits screen (please check the names and roles)

### Endless additions
- [x] Giant seesaws, giant trampolines, moving bridges: 12 variations from 150 m to 1,000 m, Blender models, protocol 7 (`GAME_DESIGN.md`, 29 December 2026)
- [x] Traffic B: 3.5 roads per km instead of 2.3, never in two sections in a row, protocol 8 (`GAME_DESIGN.md`, "Traffic", 31 December 2026)
- [x] Bots come back over the baskets when they lost their handle beyond them (31 December 2026; Story has the same weakness and is unchanged)
- [ ] Teams of three: share the weight by position (own branch, plan ready)
- [ ] Play them with people: is the trampoline too safe, are two bridges in a row too long, does everybody see why the seesaw tips?
- [ ] Own recordings for spring, seesaw, bell and splash (`docs/AUDIO_NEEDS.md`)
- [x] Foam hammers, conveyor belts, water cannons: 13 variations and 9 tested combinations, Blender models, brought in step by step from 100 m to 1,000 m (`GAME_DESIGN.md`, 28 December 2026)
- [x] Entertainment pass: three kinds of hammer hit, stumbling, belts that pull apart, splashes, Grandma's reactions, big words, clear difficulties; three presets to compare (28 December 2026)
- [ ] Choose between B (enhanced) and more or less of it with people: are the machines funny, is the wait clear, is anything unfair? High chaos (C) stays an experiment until then
- [x] The toy truck and the beach balls: limited hits, a leap over the team, painted lanes and a line to wait at, a pace for each difficulty (29 December 2026)
- [ ] Ask playtesters: is the truck still scary, are the balls too harmless on Normal, does everybody see the line?
- [ ] Own recordings for foam, belt and water: today they borrow existing sounds (`docs/AUDIO_NEEDS.md`)
- [ ] More themes (rain/night street, festival, railway crossing with a gate and train)
- [ ] New templates: auto-rickshaw lane, speed breakers, stray dog/cow that wanders (pure time-function movers), narrow bridge, flyover underpass walk
- [ ] Two-way crossing with a central median (stop halfway)
- [ ] Weather pass: rain = slippery patches, night = headlights only
- [x] Endless milestones (100, 250, 500, 750, 1000 m, then every 500) with a Grandma line
- [x] Endless end-of-run summary card (distance against your best, six numbers, best moment)

### Challenge runs (after Story is fun)
- [ ] No-drop run, cookie route, timed run on existing maps
- [ ] Daily Endless seed (same seed for everyone each day, from the date — no server needed)

**Done when:** all 4 chapters can be finished by the autopilot test with 0 drops, and by human testers without coaching.

---

## Milestone 3 — Art & animation (≈ 4–6 weeks, can overlap Milestone 2)

Goal: replace placeholders with original Blender models without breaking physics.

### Pipeline
- [x] Blender → GLB export settings documented in `docs/ASSET_MANIFEST.md` (scale 1 unit = 1 m, +Y up, origin rules)
- [x] `AssetManager` (GLTFLoader + Meshopt, cache, fallbacks, animation, disposal); loading progress on the boot screen
- [x] Unit test that checks every registered GLB (root, size, clips, materials) against its spec (`tests/unit/assets.test.ts`)
- [x] Pipeline test prop: `cookie.glb` built by script in Blender and used in game

### Models (priority order)
- [x] Grandma (bun, glasses, cardigan, slippers, face shapes for moods, removable wig) — `grandma.glb`, rig, 8 shape keys, 8 clips driven by gameplay state
- [x] Carrying chair — `chair.glb`: open spindle backrest (Grandma's shoulders/arms visible from the game camera), wrapped grips with live free/held/low-grip/emergency colours, handles exactly at (±0.55, 0, ±1.15)
- [x] 4 player characters (`carrier_0…3.glb`: Red overconfident, Blue overthinker, Green strong, Yellow energetic; shared rig, own team material, floor marker shapes ▲ ● ■ ◆)
- [x] Vehicles: car, lorry, bike + rider — `car.glb`, `lorry.glb` (fictional "Crumbs & Co." branding), `bike.glb`; palette paint, wheel spin, suspension bob, rider lean (visual only)
- [ ] Auto-rickshaw
- [x] Environment kits (`env_house`, `env_street`, `env_town`, `env_signs`): Grandma's house furniture + kitchen + hallway, street kit (markings, kerbs, footpaths, signals, streetlights, signs, barriers, cones, roadworks, underpass portals), neighbourhood (houses, gardens, fences, trees, park), market stalls + shopfronts with original signs, Bingo Hall; instanced, deterministic in Endless, procedural fallback
- [x] Removed the Endless Main Road stretch (walk along the road, roadworks, underpass traffic) at the user's request; road crossings stay
- [x] Sky dome + warm indoor / bright outdoor light mood, distance culling of scenery beyond the fog
- [ ] Environment LOD (trees/houses beyond ~40 m) and house walls/floors as kit pieces (still procedural boxes)
- [x] Endless machines: `hammer.glb`, `conveyor.glb`, `water_cannon.glb` (8,942 triangles, 162 KB)
- [ ] Hazards: toy truck, doors, lamp, beach balls, carts, spotlights

### Animation
- [x] Carrier walk/brace/strain poses; stumble and knockdown (14 shared clips in `carrier_anims.glb`; hands held on the handles by `PlayerAnimator` IK)
- [x] Grandma idle, grip armrests on near miss, cheer on save, sneeze wind-up, sleeping (+ blink, angry/tantrum, wake-up)
- [x] Camera framing keeps the team and the next hazard visible; reduced motion follows the device setting
- [x] In-game shake / reduced-motion options

**Done when:** no placeholder models remain in Chapter 1 and Endless; FPS on the target phone is unchanged or better.

---

## Milestone 4 — Audio & juice (≈ 1–2 weeks)

- [ ] Replace or improve synth SFX: wood creak, grunts, catch "whoomp", horns (car/lorry/bike each different), crowd at bingo
- [ ] Grandma voice lines (original recordings or improved babble) with subtitles
- [ ] Music per chapter + endless; music ducks during a close save
- [x] Mix of the existing sounds: loudness follows the hit, horns and fanfares never pile up, low-grip warning backs off, pause/mute/hidden tab handled
- [x] Particles: running dust, bumps, sweat on low grip, crumbs, confetti (pooled, at most 160)
- [ ] Skid marks
- [ ] Slow-motion moment on a last-second catch (visual only; sim stays fixed-step)

**Done when:** testers can play with eyes on the chair and hear what's happening (danger, gap, save).

---

## Milestone 5 — UI, settings & accessibility (≈ 1–2 weeks)

- [x] Clear title flow: **Play Solo**, **Play With Friends**, route cards, Settings, Controls, Awards, Credits (chapters come with Milestone 2)
- [x] Settings: volume sliders, camera speed, shake, reduced motion, subtitles on/off, graphics quality (auto/low/medium/high), reset; saved on the device
- [ ] Settings: invert Y, subtitle size, language
- [x] Every menu works by keyboard alone (focus ring, arrows, Enter, Escape)
- [ ] Key rebinding; gamepad support (Gamepad API)
- [x] Team shapes ▲ ● ■ ◆ as well as colours, on the floor, in the grip list and in the lobby
- [x] Pause menu that works in co-op (a personal menu that says the game keeps going; no host pause)
- [ ] Localisation framework (strings in one file); English first, Hindi/Telugu later
- [x] All main touch targets ≥ 44 px, portrait and landscape, on 9 simulated screen sizes
- [ ] The same on real phones, including notches and home bars

**Done when:** a new player never needs to ask "how do I…?".

---

## Milestone 6 — Multiplayer for real (≈ 2 weeks)

- [ ] Playtest over the real internet: two PCs on different networks; PC + phone on mobile data
- [ ] Measure ping, snapshot bandwidth, desyncs over the real internet; record results in `docs/NETWORK_PROTOCOL.md` (done on a simulated network: `npm run report:net`)
- [ ] Client-side prediction for your own character if input lag > ~120 ms feels bad
- [ ] Reconnect after a short drop (same slot, same colour)
- [x] Cloudflare Worker relay (`relay/`) on the free plan: the public website plays through it
- [ ] Relay version 2 (notices vanished players, keeps snapshots moving when packets are lost): written and tested on one machine (`docs/RELAY.md`); put it online in the order of `docs/RELAY_DEPLOY.md`
- [ ] Come back by itself after a network change (Wi-Fi to mobile data) instead of joining again with the code
- [ ] Verify Netlib on the Poki build (only methods from Poki's docs/types — never invent any)
- [x] Validate all incoming messages: bad input can't crash the sim, bend it or reach the save file (rate limiting is still open for the public relay)
- [ ] Spectate while waiting to drop in

**Done when:** 4 players on 4 different networks finish a chapter and an endless run of 500 m+.

---

## Milestone 7 — Performance & devices (≈ 1–2 weeks)

Targets: 60 fps on a mid-range laptop, 30+ fps on a 3-year-old Android phone, first load < 5 s on 4G.

- [ ] Measure on: low-end laptop (integrated GPU), mid-range Android (Chrome), iPhone (Safari)
- [x] Ship the physics engine as its own compressed file instead of text in the JavaScript (`scripts/physics-wasm.mjs`)
- [ ] Code-split: load chapters and GLBs on demand
- [ ] Remove the remaining per-frame allocations in `Renderer.updateCamera` and `Simulation`
- [ ] Instanced meshes for repeated scenery; texture atlas; KTX2 textures
- [x] Quality presets drive pixel ratio, shadows and particles
- [ ] …and draw distance
- [ ] Update `docs/PERFORMANCE.md` with real numbers

**Done when:** targets met on all three devices.

---

## Milestone 8 — Poki release (≈ 1–2 weeks)

Read developers.poki.com first; follow their checklist exactly.

- [ ] Poki SDK events wired through `src/platform/Poki.ts` (loading finished, gameplay start/stop) — verify each call in the Poki Inspector
- [ ] Ads only at natural breaks (between chapters, after a run over); rewarded ad idea: "extra life" in Endless
- [ ] No external links, no tracking that Poki disallows; mute on ad start, resume after
- [ ] `npm run build:poki` passes size and loading checks in the Inspector
- [ ] Store page assets: thumbnail, GIF/video trailer, description, controls text
- [ ] Final QA pass (see Release checklist below)
- [ ] Submit to Poki; fix review feedback

**Done when:** the game is live on Poki (or accepted for their playtest program).

### Release QA checklist
- [ ] Chrome, Edge, Firefox, Safari (desktop); Chrome Android; Safari iOS
- [ ] Keyboard, mouse, touch, gamepad
- [ ] Solo story start-to-end, every chapter
- [ ] Endless 1,000 m on Easy, Normal, Hard
- [ ] Co-op: 2, 3, 4 players; host leaves; client leaves; drop-in; rejoin
- [ ] Tab hidden / phone locked / audio interruption (call) recovery
- [ ] Save data survives reload; old saves migrate
- [x] No console errors; no memory growth over a 30-minute session (software rendering, `npm run report:stress`; repeat on real devices)

---

## Milestone 9 — After launch

- [ ] Read Poki analytics (play time, retention, drop-off point) and fix the biggest drop-off first
- [ ] Monthly update: new endless theme or challenge
- [ ] Cosmetics (chair paint, Grandma cardigan) as unlocks, never pay-to-win
- [ ] Leaderboards for Daily Endless (free tier backend, e.g. the existing Cloudflare Worker + Durable Objects)
- [ ] Roblox version: rebuild Chapter 1 in Roblox Studio with 2 carriers, then expand

---

## Suggested order for a 2-person team

| Week | Praveen | Prem |
|---|---|---|
| 1 | M0 cleanup + CI | M0 multiplayer e2e fix + FPS overlay |
| 2–3 | M1 playtests + tuning | M1 results screen, drop-cause line, ping button |
| 4–7 | M2 Story chapters 1–2 | M3 Blender: Grandma, chair, players |
| 8–10 | M2 chapters 3–4 + endless themes | M3 vehicles + street/house kits |
| 11–12 | M4 audio & juice | M5 UI, settings, accessibility |
| 13–14 | M6 real-network multiplayer | M7 performance on devices |
| 15–16 | M8 Poki integration + QA | M8 trailer, thumbnails, QA |

≈ 4 months part-time. Milestones 1, 6 and 8 must happen in this order; art (M3) and content (M2) can run in parallel.

## Next 5 tasks (start here)
1. [ ] Commit + push everything; delete stale `dist` assets
2. [x] Add GitHub Actions CI
3. [x] Add the FPS/ping debug overlay
4. [ ] Run the first 5 solo playtests with the script and sheet
5. [ ] Run 1 co-op test on two different networks and note every problem

---

## Completed so far (history)

<details><summary>Phases 1–4 and Endless — all done</summary>

- [x] Vite + TypeScript, Three.js scene, Rapier fixed 60 Hz step with interpolation, third-person camera, movement/sprint/jump
- [x] Grandma placeholder, physical carrying chair, grab/release, spring carrying, self-levelling, balance and grip UI, slip → catch → fall, checkpoints, retry, victory
- [x] AI teammates (1–3 bots), Grandma moods, dialogue, rage meter, surprises, wig rescue, slipper tantrum, cookies
- [x] House: 3 rooms, 8+ obstacle types; Road to Bingo neighbourhood route with traffic crossings
- [x] Easy/Normal/Hard, synthesised audio, achievements, best times, touch controls, compact phone HUD
- [x] Online co-op: NetworkTransport (Netlib, PeerJS, relay, local), rooms/codes/Quick Play, host-authoritative sim, bot fill, drop-in, host migration
- [x] Endless: seeded 24 m chunks, streaming, 3 lives, run-over/NEW RUN, best distance, co-op seed sync, cars/lorries/bikes
- [x] Tests: 51 unit/integration tests, smoke/endless/multiplayer browser tests
</details>
