# CLAUDE.md — working on DON'T DROP GRANDMA!

- Gameplay logic lives in `src/sim/Simulation.ts` and must stay **headless** (no DOM, no Three.js scene). Rendering and UI only read sim state and listen to `sim.events`.
- All tuning numbers go in `src/config/tuning.ts`. After changing them, run `npm test`: the autopilot must still win with 0 drops, and the difficulty guard must still drop Grandma under sloppy play.
- Run before claiming anything works: `npm run verify` — i.e. `npm run typecheck && npm test && npm run build && npm run build:poki && npm run build:single`, then the browser tests `python3 tests/e2e/smoke.py`, `endless.py`, `multiplayer.py`, `grandma.py`, `chair.py`, `players.py`, `vehicles.py`, `environment.py` and `firsttime.py` (all in `tests/e2e/`).
- Feel and difficulty changes need evidence: run `npm run report:feel` before and after, and record old value, new value and reason in `docs/GAME_DESIGN.md` ("Feel and difficulty: values and evidence"). Those are simulated players; never present them as human playtests (`docs/PLAYTEST.md`).
- Drop reasons come only from `DropTracker` (`src/sim/DropCause.ts`). When adding something that can upset the chair, `note()` it there and give it words in `src/ui/DropText.ts`; never guess a reason in the UI.
- The tutorial (`src/sim/Tutorial.ts`) is headless, solo only, and one line at a time (`src/ui/Hints.ts`). Its two hand-made Endless chunks must never be used online: clients only get the seed.
- Browser tests that aren't about the tutorial add the `RETURNING` init script (`tests/e2e/returning.py`).
- Never move the gameplay camera to show Grandma's face; the HUD portrait does that. New cues need shape or motion as well as colour, stay under 2 pulses a second, and hold still with reduced motion.
- Multiplayer: the host runs the sim; clients set `sim.remote = true` and mirror snapshots. Anything a client must see has to be in `Snapshot` or relayed as an event (`FORWARDED` in `MatchManager`).
- Models in `src/rendering/Models.ts` are **placeholders / fallbacks**. Blender GLBs replace them one at a time (`docs/ASSET_MANIFEST.md`); keep origins and dimensions in sync with the colliders in `Simulation.buildChair`, and never change physics to fit a model.
- Carriers share one skeleton and one clip library (`carrier_anims.glb`): keep bone names, rest orientations and the root at the origin identical across `carrier_0…3`, and keep translations on `root` only. Hand IK (`PlayerAnimator`) is visual only and must never feed back into the simulation.
- Blender build scripts reset the open scene: `ddg_pipeline.reset_scene()` first saves a copy of unsaved work to `art/blender/_autosave/`.
- Never invent Poki SDK or Netlib methods. Check developers.poki.com first.
- Keep the MVP small: follow `docs/ROADMAP.md` and update its checklist as items land.
