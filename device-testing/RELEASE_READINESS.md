# Release readiness: v1.0.0-rc.1 with the multiplayer fix and relay version 2

27 December 2026. "NOT TESTED" means nobody has seen it on real hardware or a real network yet. Update this only from results that are in `device-testing/results`.

| # | Area | Result | Why |
|---|---|---|---|
| 1 | GitHub Actions | **FAIL** | The only run (on `8ec60fd`) is red. The four new commits are not made or pushed yet |
| 2 | Desktop performance | **NOT TESTED** | Test kit ready |
| 3 | Mobile performance | **NOT TESTED** | Test kit ready |
| 4 | Internet multiplayer | **NOT TESTED** | Works on an emulated network on one machine. The live relay is still the old one (it answers without a version number) |
| 5 | Human playtesting | **NOT TESTED** | Form and links for ten players ready |
| 6 | Commercial release | **FAIL** (not ready) | The blockers below |

## Verified: tree `a9b572d72e350bf1b45c6a122f9c570214616c05`
The files in the project folder, checked on an exact copy on a cloud test machine, not on this PC.

| Check | Result |
|---|---|
| `npm run verify` | PASS: 302 of 302 tests, 3 builds, 13 of 13 browser suites |
| `relay` suite repeated | PASS: 5 of 5, silent players noticed after 15 to 17 s every time |
| Relay, network and multiplayer integration tests repeated | PASS: 5 of 5 (61 tests each) |
| Device-testing kit with this build | PASS |
| Four commits, rehearsed on a separate clone and on this folder with a temporary index | PASS: every tree as expected |
| Poki build does not depend on the relay | PASS: identical with and without a relay address |
| Poki Netlib and SDK, live | **NOT TESTED** |

## Relay: corrected figures
The report of 26 December, morning, said 19 / 51 / 80 freezes a minute at 1 / 5 / 10% loss. **Those were too high:** a setting in my own test proxy caused most of it. Measured again with a realistic emulated network, 50 ms one way, five windows of 45 seconds (all in `docs/RELAY.md`):

| Gaps over 0.2 s a minute (longest) | Old relay | New relay | Direct |
|---|---|---|---|
| No loss | 0 | 0 | 0 |
| 1% loss | 0.3 (0.25 s) | 0 (0.15 s) | 0 (0.15 s) |
| 5% loss | 10.4 (0.49 s) | 0.3 (0.30 s) | 0.5 (0.20 s) |
| 10% loss | 31.7 (1.76 s) | 7.2 (0.34 s) | 6.1 (1.00 s) |
| 5% loss, 200 ms one way | 72.8 (0.79 s) | 10.7 (0.40 s) | 75.5 (1.08 s) |
| Player or host vanishes | not noticed in 40 s | 15 to 17 s | 15 to 17 s |

## What blocks a commercial release
1. A green GitHub run.
2. Relay version 2 online (`device-testing/DEPLOYMENT_CHECKLIST.md`).
3. A game between two different networks, and real phones and a real laptop.
4. The relay's free plan: enough for trying the game with friends, not for a launch. If Cloudflare counts every message, two people can play about 48 minutes a day in all. When it is used up, online play can stop until 5:30 in the morning (India). Poki does not use the relay.
5. Hosting: the public site serves the version from before the QA fixes, and Vercel's free plan is for non-commercial use only.
6. The Poki Inspector, the live Poki SDK and Netlib.
7. Ten people who have never played it.
