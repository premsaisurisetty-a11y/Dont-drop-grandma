# Roadmap & progress checklist

## Phase 1 — Foundation ✅
- [x] Vite + TypeScript project, locked dependencies
- [x] Three.js scene, lighting, soft shadows, fog
- [x] Rapier integration, fixed 60 Hz step with render interpolation
- [x] Game loop (accumulator, max 5 steps per frame)
- [x] Third-person camera (mouse/pointer-lock or arrow keys, stays inside the room)
- [x] Player movement, sprint and jump with ground check

## Phase 2 — Carrying prototype ✅
- [x] Placeholder Grandma (glasses, bun, cardigan, slippers, expressive brows and mouth, waving arms)
- [x] Physical carrying chair with four handles
- [x] Grab / release, regrab lockout
- [x] Spring-based carrying forces, lift sharing, self-levelling
- [x] Balance indicator, grip meters
- [x] Failure detection (slip → emergency catch → fall)
- [x] Checkpoint and instant retry
- [x] Three obstacles: furniture slalom, toy truck, basket hurdle
- [x] Completion detection and victory screen

## Pulled forward (cheap, needed for the "is it fun?" test)
- [x] AI teammate (Phase 3)
- [x] Grandma dialogue and moods, rage meter (Phase 3)

## Phase 3 — Local gameplay (next)
- [ ] Human playtests: collect the funniest and the most frustrating moments, then tune `tuning.ts`
- [ ] Audio: synthesised voice barks, chair creaks, thuds (Web Audio, no assets needed)
- [ ] 6–10 test obstacles (moving doors, slippery rug, rolling toys, stairs)
- [ ] Grandma unexpected movements (sneeze, weight shift) with warnings
- [ ] Wig rescue, cookies
- [ ] Rage 100 chaos event (slipper tantrum)
- [ ] 2–3 AI bots for 4-carrier solo play (the sim already supports `aiTeammates: 3`)

## Phase 4 — Online multiplayer
- [ ] Verify Poki Netlib's current API in the official docs before writing `NetlibTransport`
- [ ] `NetworkTransport` abstraction, host runs `Simulation`, clients send `PlayerInput`
- [ ] 20 Hz snapshots, client interpolation, latency test harness

## Later phases (5–9)
Visual polish (Blender GLBs) · mobile touch controls · production testing · Poki SDK · Roblox port.
