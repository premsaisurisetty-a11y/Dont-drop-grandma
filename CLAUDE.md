# CLAUDE.md — working on DON'T DROP GRANDMA!

- Gameplay logic lives in `src/sim/Simulation.ts` and must stay **headless** (no DOM, no Three.js scene). Rendering and UI only read sim state and listen to `sim.events`.
- All tuning numbers go in `src/config/tuning.ts`. After changing them, run `npm test`: the autopilot must still win with 0 drops, and the difficulty guard must still drop Grandma under sloppy play.
- Run before claiming anything works: `npm run verify` — i.e. `npm run typecheck && npm test && npm run build && npm run build:poki && npm run build:single`, then the browser tests `python3 tests/e2e/smoke.py`, `endless.py`, `multiplayer.py`, `grandma.py`, `chair.py`, `players.py`, `vehicles.py` and `environment.py` (all in `tests/e2e/`).
- Multiplayer: the host runs the sim; clients set `sim.remote = true` and mirror snapshots. Anything a client must see has to be in `Snapshot` or relayed as an event (`FORWARDED` in `MatchManager`).
- Models in `src/rendering/Models.ts` are **placeholders / fallbacks**. Blender GLBs replace them one at a time (`docs/ASSET_MANIFEST.md`); keep origins and dimensions in sync with the colliders in `Simulation.buildChair`, and never change physics to fit a model.
- Carriers share one skeleton and one clip library (`carrier_anims.glb`): keep bone names, rest orientations and the root at the origin identical across `carrier_0…3`, and keep translations on `root` only. Hand IK (`PlayerAnimator`) is visual only and must never feed back into the simulation.
- Blender build scripts reset the open scene: `ddg_pipeline.reset_scene()` first saves a copy of unsaved work to `art/blender/_autosave/`.
- Never invent Poki SDK or Netlib methods. Check developers.poki.com first.
- Keep the MVP small: follow `docs/ROADMAP.md` and update its checklist as items land.
