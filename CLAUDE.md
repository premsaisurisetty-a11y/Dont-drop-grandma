# CLAUDE.md — working on DON'T DROP GRANDMA!

- Gameplay logic lives in `src/sim/Simulation.ts` and must stay **headless** (no DOM, no Three.js scene). Rendering and UI only read sim state and listen to `sim.events`.
- All tuning numbers go in `src/config/tuning.ts`. After changing them, run `npm test`: the autopilot must still win with 0 drops, and the difficulty guard must still drop Grandma under sloppy play.
- Run before claiming anything works: `npm run typecheck && npm test && npm run build && python3 tests/e2e/smoke.py && python3 tests/e2e/multiplayer.py`.
- Multiplayer: the host runs the sim; clients set `sim.remote = true` and mirror snapshots. Anything a client must see has to be in `Snapshot` or relayed as an event (`FORWARDED` in `MatchManager`).
- Models in `src/rendering/Models.ts` are **placeholders**. Keep the origins and dimensions in sync with the colliders in `Simulation.buildChair` when replacing them with GLBs.
- Never invent Poki SDK or Netlib methods. Check developers.poki.com first.
- Keep the MVP small: follow `docs/ROADMAP.md` and update its checklist as items land.
