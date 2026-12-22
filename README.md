# DON'T DROP GRANDMA! — Phases 1–4 (online co-op)

*One Grandma. Four Idiots. Zero Coordination.*

A browser-first 3D co-op physics comedy. Carry Grandma's chair through her house (living room, kitchen, hallway) without dropping her: solo with 1–3 AI teammates, or online with up to 4 friends (Poki Netlib, peer-to-peer, with bots filling any empty handles).

## Quick start

```bash
npm install
npm run dev            # http://localhost:5173  (add ?autopilot to watch a bot play)
npm test               # 33 unit, physics and multiplayer tests (Vitest)
npm run build          # type-check + production build → dist/
npm run build:poki     # Poki SDK-enabled build → dist-poki/
npm run build:single   # one self-contained HTML file → dist-single/index.html
python3 tests/e2e/smoke.py --shots shots/        # browser test (needs `pip install playwright` + Chrome; run after npm run build)
python3 tests/e2e/multiplayer.py --shots shots/  # two-window online test over the local test network
```

Node 22+ recommended. No accounts, servers or paid services.

Use `dist-poki/` with the [Poki Inspector](https://developers.poki.com/guide/inspector) to check loading, gameplay, and commercial-break events. Start solo, pause and resume, then finish or retry a run. Commercial breaks occur when continuing solo play from a menu so an ad cannot interrupt a live co-op match.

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
| Mute | M |
| Pause (volume sliders) | Esc / P |

On phones and tablets: joystick on the left, GRAB / STEADY / RUN / JUMP buttons on the right, drag anywhere else to turn the camera.

## Online play

Title screen → **PLAY WITH FRIENDS** → *Create room* (share the code or the invite link), *Join* with a code, or *Quick Play*. Everyone presses READY and the host presses START. The host picks a team size and bots fill the empty handles. Someone who leaves is replaced by a bot; if the host leaves, another player takes over from the last checkpoint.

- **Real online play** uses Poki Netlib (free signalling and TURN from Poki). Run it with `npm run dev` or from a hosted build. It does **not** work inside the Claude artifact preview, which blocks WebRTC.
- **Test on one PC:** open `http://localhost:5173/?net=local` in two browser windows (add `&lag=120&loss=0.1` to simulate a bad connection).
- Before release, replace the development game ID in `src/config/network.ts` with your Poki game ID.

Details: `docs/NETWORK_PROTOCOL.md`.

## The house

**Living room:** furniture slalom, toy truck → ✔ checkpoint → **Kitchen:** automatic sliding doors, spilled milk, swinging ceiling lamp → ✔ checkpoint → **Hallway:** doorstep ramp, rolling beach balls, knitting-basket hurdle → front door. 8 cookies along the way.

## Features

- Three.js rendering with interpolated 60 Hz fixed-step Rapier physics
- Spring-based cooperative carrying for 2–4 carriers, grip meters, balance bubble, emergency catch
- AI teammates (1–3) that copy your intent with a human-like delay, hop obstacles and help stabilise
- Grandma: 9 moods with facial expressions, ~80 dialogue lines with cooldowns and priorities, and synthesised voice babble
- Grandma's surprise moves, always telegraphed: sneeze, weight shift, cookie reach, dozing off, "what was that?!"
- Rage meter → **slipper tantrum** at 100
- Flying wig on big crashes: grab it to calm her down (Wig Rescuer)
- Cookies, stars, teamwork score, best time, 10 achievements (saved locally, no account)
- Synthesised SFX and music (Web Audio, 0 KB of audio files), with master/music/SFX/voice volume
- Touch controls and a compact phone HUD

See `docs/ROADMAP.md` for the progress checklist, `docs/ARCHITECTURE.md` for how it fits together and `docs/PERFORMANCE.md` for measurements.

## Dependency versions (locked in package-lock.json)

three 0.187 · @dimforge/rapier3d-compat 0.21 · vite 8.4 · typescript 7.1 · vitest 5.1 · vite-plugin-singlefile 2.3
