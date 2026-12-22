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

## Phase 3 — Local gameplay ✅
- [x] 6+ obstacles: slalom, toy truck, sliding doors, spilled milk, swinging lamp, ramp, rolling balls, hurdle
- [x] Three rooms, two checkpoints, eight cookies
- [x] Living-room runner and contextual grab, carry, and steady lessons before the toy truck
- [x] Audio: synthesised SFX, Grandma's voice babble, music loop, volume sliders and mute
- [x] Grandma's surprise moves with warnings
- [x] Wig rescue, cookies
- [x] Slipper tantrum at rage 100
- [x] Team size: you + 1–3 bots (changeable from the title screen)
- [x] Achievements and best times saved locally
- [ ] Human playtests: collect the funniest and the most frustrating moments, then tune `tuning.ts`

## Phase 6 (pulled forward) — Mobile
- [x] Touch joystick and buttons, camera drag, no page scroll or zoom
- [x] Compact HUD for short and narrow screens
- [ ] Test on real phones (Android Chrome, iOS Safari) and measure FPS

## Phase 4 — Online multiplayer (next) — Online multiplayer
- [ ] Verify Poki Netlib's current API in the official docs before writing `NetlibTransport`
- [ ] `NetworkTransport` abstraction, host runs `Simulation`, clients send `PlayerInput`
- [ ] 20 Hz snapshots, client interpolation, latency test harness

## Later phases (5–9)
Visual polish (Blender GLBs) · production testing · Poki SDK and ads · Roblox port.
