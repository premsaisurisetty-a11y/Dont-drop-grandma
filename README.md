# DON'T DROP GRANDMA! — prototype (Phase 1 + 2)

*One Grandma. Four Idiots. Zero Coordination.*

A browser-first 3D co-op physics comedy. This build is the **core-mechanic prototype**: you and an AI teammate (Blue Bot) carry Grandma's chair across her living room without dropping her.

## Quick start

```bash
npm install
npm run dev            # http://localhost:5173  (add ?autopilot to watch a bot play)
npm test               # 23 unit + headless-physics tests (Vitest)
npm run build          # type-check + production build → dist/
npm run build:single   # one self-contained HTML file → dist-single/index.html
python3 tests/e2e/smoke.py --shots shots/   # browser test (needs `pip install playwright` + Chrome; run after npm run build)
```

Node 22+ recommended. No accounts, servers or paid services.

## Controls

| Action | Key |
|---|---|
| Move (camera-relative) | W A S D |
| Grab / release handle | E (near a glowing handle) |
| Jump | Space |
| Stabilise chair | Q (hold) |
| Sprint (drains grip) | Shift |
| Camera | Mouse (click to lock) or ← → |
| Retry from checkpoint | R |
| Pause | Esc / P |

## The room

Start → **furniture slalom** (sofa, bookshelf) → **toy truck** sweeping across the floor → ✔ checkpoint → **knitting-basket hurdle** (everyone jumps) → front door.

## What's in the prototype

- Three.js rendering with interpolated 60 Hz fixed-step Rapier physics
- Chair = one dynamic rigid body; each carrier pulls on their handle with a spring-damper, plus a lift share and a self-levelling torque that weakens as Grandma's rage climbs
- Grab/release, grip meters, balance bubble, Grandma slip → **emergency catch** window → fall
- AI teammate that copies your intent with a human-like delay, hops obstacles and sometimes helps stabilise
- Grandma moods, facial expressions, dialogue with cooldowns and priorities, a rage meter
- Checkpoint, instant restart, failure and victory screens (time, drops, teamwork, stars)

See `docs/ROADMAP.md` for the progress checklist, `docs/ARCHITECTURE.md` for how it fits together and `docs/PERFORMANCE.md` for measurements.

## Dependency versions (locked in package-lock.json)

three 0.187 · @dimforge/rapier3d-compat 0.21 · vite 8.4 · typescript 7.1 · vitest 5.1 · vite-plugin-singlefile 2.3
