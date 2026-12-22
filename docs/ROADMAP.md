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
- [x] Extend the route through the garden, two traffic crossings, park, market, and bingo plaza
- [x] Easy, Normal, and Hard change traffic speed and emergency catch time. The co-op host selects the difficulty.
- [ ] Playtest traffic timing with two players on separate networks and on real phones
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

## Phase 4 — Online multiplayer ✅ (needs a real-network playtest)
- [x] Netlib API checked against @poki/netlib 0.0.21's type definitions and Poki's docs
- [x] `NetworkTransport` abstraction: Netlib (Poki build), PeerJS (default web build), Cloudflare Worker WebSocket relay (`VITE_RELAY_URL`), local BroadcastChannel test network
- [x] Rooms with codes and invite links, Quick Play, ready/start, team size with bot fill, host-chosen difficulty
- [x] Host-authoritative sim; clients send inputs (30 Hz) and receive snapshots (20 Hz) with 100 ms interpolation
- [x] Disconnects: bot replacement, drop-in joining, host migration from the last checkpoint
- [ ] Playtest over the real internet (two PCs, or a PC and a phone)
- [ ] Client-side prediction for your own character, if playtests show input lag

## Endless mode ✅
- [x] Seeded chunk generator (24 m chunks, 9 obstacle templates, rising difficulty), pure and deterministic
- [x] Chunks stream in ahead and out behind (sim colliders + renderer meshes); world size stays bounded
- [x] Checkpoint and distance board per chunk, 3 lives, run-over screen, NEW RUN with a fresh seed
- [x] Best distance per difficulty, Marathon Gran / Ultra Gran achievements
- [x] Co-op: host picks the route; clients generate the same chunks from the host's seed
- [x] Tests: generator, streaming, ~1 km autopilot runs on Normal and Hard, co-op chunk sync, browser test
- [ ] Human playtests: is the difficulty ramp right? (tune `generateChunk` in `src/maps/Endless.ts`)

## Later phases (5–9)
Visual polish (Blender GLBs) · production testing · Poki SDK and ads · Roblox port.
