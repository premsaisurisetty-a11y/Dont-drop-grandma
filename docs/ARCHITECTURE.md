# Architecture

```
            ┌─────────────── presentation (browser only) ───────────────┐
 keyboard → │ KeyboardInput ──PlayerInput──┐        Renderer (Three.js)  │
            │                              │        HUD / screens (DOM)  │
            └──────────────────────────────┼──────────▲──────────────────┘
                                           ▼          │ reads state + events
            ┌──────────────── Simulation (headless, no DOM) ─────────────┐
            │ Rapier world @ 60 Hz fixed step                            │
            │  players[] ─ controlPlayer (move, jump, tether, grab)      │
            │  CarryingSystem (springs at handles + lift + levelling)    │
            │  Balance → Grandma slip → emergency catch → fall           │
            │  GripSystem · RageSystem · DialogueSystem · AI controllers │
            │  checkpoints · finish · EventBus<GameEvents>               │
            └────────────────────────────────────────────────────────────┘
```

**Why a headless Simulation?** It runs identically in Node (tests) and the browser, and it is exactly what the host runs online: clients send `PlayerInput`, the host steps the sim and broadcasts snapshots. On clients the same class runs with `remote = true`: it doesn't simulate, it only mirrors snapshots, so the renderer and HUD work unchanged. See `docs/NETWORK_PROTOCOL.md`.

## Carrying model (src/sim/Simulation.ts → `applyCarrying`)

- The chair is **one dynamic rigid body** (poles, seat, backrest and legs as compound colliders). Grandma is extra mass and inertia, positioned so the centre of mass sits between the handles.
- Each carrier has a **hand target** (just in front of their capsule, at hand height). A spring-damper pulls the handle toward it (`addForceAtPoint`), plus a share of the chair's weight. Springs scale with √(2/n), so 1–4 carriers feel similar.
- Carriers are **tethered** back toward their handle (a velocity-level pull). This is how the chair drags people around and why pulling in opposite directions causes trouble.
- A **self-levelling torque** (people instinctively keep the chair flat) keeps it carryable. Holding Q boosts it; high rage weakens it.
- With teammates present, one carrier alone can't lift the chair: they hold their end low and wait.
- Players and the chair don't collide with each other (collision layers), which avoids jitter between carriers and the handles.

Stability note: explicit spring damping needs enough rotational inertia. The values in `src/config/tuning.ts` were found with the headless tests. If the chair starts spinning wildly after a tuning change, lower `cH`/`cV` or raise `grandmaInertia`.

## Failure flow

tilt > 15° → slip builds (wall impacts add slip too) → slip = 1 → **emergency window 1.6 s**: level the chair below 11° while the human holds Q → caught. Otherwise Grandma becomes her own rigid body and flies off → failure screen → R retries from the checkpoint, already carrying.

## Files

| Area | Files |
|---|---|
| Config | `config/tuning.ts` (every gameplay number) |
| Core | `core/EventBus.ts`, `core/types.ts` |
| Physics | `physics/PhysicsWorld.ts` (init, collision layers) |
| Sim | `sim/Simulation.ts` |
| Chair | `chair/BalanceSystem.ts`, `chair/GripSystem.ts` (pure functions) |
| Grandma | `grandma/RageSystem.ts`, `grandma/DialogueSystem.ts` |
| Players | `player/AIPlayerController.ts` |
| Map | `maps/GrandmaHouse.ts` (pure data), `maps/Movers.ts` (pure hazard motion) |
| Surprises | `grandma/GrandmaSurprises.ts` (telegraphed weight shifts, returns torques) |
| Audio | `audio/AudioManager.ts` (Web Audio synthesis, no files) |
| Storage | `storage/ProgressManager.ts` (localStorage, guarded) |
| Rendering | `rendering/Renderer.ts`, `rendering/Models.ts` (original procedural characters and props) |
| UI / input | `ui/HUD.ts`, `input/KeyboardInput.ts`, `input/TouchInput.ts`, `index.html`, `styles/main.css` |
| Multiplayer | `multiplayer/MatchManager.ts` (lobby, host authority, migration), `NetworkProtocol.ts`, `Snapshot.ts`, `NetworkTransport.ts`, `NetlibTransport.ts`, `LocalTransport.ts`; `ui/LobbyScreen.ts`; `config/network.ts` |
| Dev | `dev/Autopilot.ts` (scripted player for tests and `?autopilot`) |

The master prompt's folder layout was simplified for the prototype. Carrying lives inside `Simulation` until a second consumer needs it split out. The platform (Poki SDK) folder arrives with Phase 8.

## Hazards

Moving hazards are kinematic bodies whose pose is a pure function of time (`maps/Movers.ts`: `sweepX`, `door`, `pendulum`). That keeps them deterministic, which multiplayer needs: every peer can compute the same pose from the shared clock instead of syncing it. Hazards flagged `knock` stun players and cost them grip.

## Endless mode (`src/maps/Endless.ts`)

`generateChunk(seed, index)` is a pure function that returns everything in one 24 m slice of road: boxes, hazards, cookies, hurdles, slippery zones, roads, a checkpoint, scenery, and the suggested line through it (used by the autopilot). `Simulation.setCourse('endless', seed)` swaps the course; `streamCourse()` keeps chunks `[current − 1, current + 3]` loaded, creating and removing Rapier bodies and rewriting `level.hurdles/slippery/roads`. Checkpoints are append-only so `checkpointIndex` stays valid. The renderer mirrors this: it keeps one `THREE.Group` per loaded chunk and tracks hazards and cookies by object, so meshes appear and disappear with the sim. Network clients call the same `streamCourse()` from the mirrored chair position, so the world is never sent over the network: only the seed is.
