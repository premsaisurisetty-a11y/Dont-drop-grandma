# Technical QA report

25 December 2026, on top of commit `8ec60fd`. Nothing in this review is committed, pushed or published.

**Verdict: technically sound, not ready to sell yet.** The game passes every automated check there is. What stands between it and a commercial release cannot be tested from here: real phones and laptops, a real internet connection between two people, a green GitHub run, the Poki Inspector, and people who have never played it.

| Area | Result | What that rests on |
|---|---|---|
| Solo gameplay | **PASS** | smoke, players, chair, grandma and firsttime suites; fairness tests |
| Story mode | **PASS** | start to finish on Easy, Normal and Hard, by a self-playing team |
| Endless mode | **PASS** | 1,933 different chunks in half an hour, no errors |
| Multiplayer | **NOT TESTED** over the internet | passes with 2–4 players on one machine and on simulated bad connections |
| Desktop performance | **NOT TESTED** | no computer with a graphics card was available; drawing costs went down |
| Mobile performance | **NOT TESTED** | no phone was available; layouts pass on simulated screens |
| Browser compatibility | **PASS** in Chrome, Firefox and WebKitGTK on Linux; **NOT TESTED** in Edge, Safari on Mac or iPhone, and Chrome on Android | full checks in each |
| Production builds | **PASS** | all three build, start and play |
| Poki integration | **NOT TESTED** | the build works without the SDK; the live SDK and Inspector were not used |
| GitHub Actions | **FAIL** | the only run so far is red; the cause is fixed here, and only a new run can prove it |

## 1. Why GitHub Actions failed

**What failed:** one check in the browser tests, almost certainly this one in `players.py`: "brace + tilting chair: hands stay on the grips".

**How we know:** GitHub shows its full log only after signing in, so the log itself was not read and this is a reconstruction. The public page shows where in the log the failure is, and that position fits. Running the same commit at a high frame rate failed on exactly that check, three times out of three; a slow machine passes it every time.

**Why:** the test switched on the emergency flag without its countdown. The game rightly treated that as "time is up" and dropped Grandma at once, so the test measured hands on a chair that was crashing. A slow machine draws too few pictures to notice. The game was right and the test was wrong.

**Fixed:** the test now stages a real emergency, and three checks were added. Looking closer also showed a real flaw, hands trailing the handles when a sprint reversed, which is fixed too.

**Next time something fails**, the run keeps going through all eleven suites, names the suite and check on the run page, and saves screenshots, game state, console messages, failed downloads and a trace for seven days (`test-results/`). It then repeats the failed suite once *for evidence only*: the result stays failed.

## 2. Bugs found and fixed

| # | Problem | Who noticed it | Severity |
|---|---|---|---|
| 1 | Hard with three bots: bots hopped on the spot at the hallway baskets and dropped Grandma every time (0 of 20 tries; now 20 of 20) | Solo players | P0 |
| 2 | Every online game left its connection open after leaving | Anyone playing several rounds | P1 |
| 3 | A broken or hostile message could reach the physics, the screen or the save file | Online players | P1 |
| 4 | A guest whose connection stalled kept walking for ever, into traffic if need be | Online players | P1 |
| 5 | Losing the graphics (driver reset, phone short of memory) let the run carry on unseen | Anyone, rarely | P1 |
| 6 | A browser without WebGL or WebAssembly, or a failed download, showed a technical error | New players | P2 |
| 7 | "Auto" graphics only lowered the resolution, and forgot what it had learned | Slow devices | P2 |
| 8 | Hands trailed the handles when a sprint reversed | Everybody, briefly | P2 |
| 9 | A tap that arrived late on a slow phone could count as holding LET GO | Phones | P2 |
| 10 | The page could zoom under your fingers | Phones | P2 |
| 11 | F3 and the playtest button were reachable in the Poki build | Poki players | P2 |
| 12 | Bookkeeping for old crossing lights was never cleared | Very long runs | P3 |
| 13 | The menu could slide 10 pixels sideways on wide screens | Desktop and tablets | P3 |

Tests that were wrong, not the game: the emergency in `players.py` and `chair.py` (above); reading the pause volume from a value Chrome does not refresh, in `presentation.py` (it now listens to the sound itself); a wig that can land on you and become the "best moment", in the same file; and fixed waits of 5 seconds in several files, now "until it happens". No check was removed.

## 3. Performance

Details and method: `docs/PERFORMANCE.md`. The same scenes, before → after:

| Scene | Draw calls | Triangles | Memory (JavaScript), MB |
|---|---|---|---|
| Menu | 154 → **137** | 84.5k → **76.2k** | 29 → 21 |
| Living room | 175 → **155** | 72.5k → **69.2k** | 34 → 27 |
| Kitchen | 368 → **294** | 109.0k → **89.4k** | 34 → 26 |
| Neighbourhood | 286 → **255** | 116.7k → **110.1k** | 33 → 26 |
| Market | 198 → **172** | 92.1k → **86.7k** | 33 → 26 |
| Bingo Hall | 143 → **124** | 65.2k → **61.9k** | 34 → 26 |
| Endless | 212 → **188** | 89.7k → **85.3k** | 32 → 24 |
| Busy crossing, Hard | 247 → **221** | 103.2k → **98.5k** | 33 → 25 |
| Four carriers | 226 → **200** | 105.4k → **100.3k** | 37 → 27 |
| Emergency | 231 → **206** | 104.9k → **99.8k** | 31 → 27 |
| Without the face window | 217 → **194** | 105.2k → **100.0k** | 32 → 23 |
| With the face window | 230 → **203** | 105.1k → **99.8k** | 31 → 23 |
| Two players, host | 177 → **162** | 61.9k → **61.1k** | 29 → 23 |
| Two players, guest | 177 → **160** | 61.9k → **61.0k** | 28 → 20 |

| First visit | Downloaded | Menu usable | Playing |
|---|---|---|---|
| No limit | 3,000 → **2,573 kB** | 1.3 → **1.1 s** | 10.1 → 9.4 s |
| Fast 4G (9 Mbit/s, 60 ms) | 3,000 → **2,573 kB** | 3.7 → **2.7 s** | 12.4 → 10.0 s |
| Slow 4G (1.6 Mbit/s, 150 ms) | 3,000 → **2,573 kB** | 16.1 → **13.5 s** | 25.4 → 22.3 s |

| Build | Size on disk | JavaScript | JavaScript, compressed |
|---|---|---|---|
| dist | 6.50 → 6.66 MB | 5.40 → 1.30 MB | 1941 → 338 kB |
| dist-poki | 6.40 → 6.56 MB | 5.30 → 1.20 MB | 1914 → 311 kB |
| dist-single | 6.85 → 6.86 MB | 6.85 → 6.86 MB | 2527 → 2530 kB |

The JavaScript needed to prepare a picture did not change (9.7 → 9.6 ms on average on this slow machine, with much noise): the gain is in what the graphics card has to do and in the download. The build folders grew by 0.16 MB because they also hold an uncompressed copy of the physics engine, which only old browsers fetch.

**Frame rates on real devices: NOT TESTED.** 60 FPS on a mid-range laptop and 30 on a mid-range phone are goals. Here everything is drawn by the processor at 2–5 pictures a second, which says nothing about players.

## 4. Half an hour without a break

`npm run report:stress`: 31.5 minutes, 1,933 different chunks, 100 trips to the menu, 150 retries, 12 online games, resizing, graphics changes and hidden tabs. **No errors, and nothing keeps growing.**

| | First ten minutes | Last ten minutes |
|---|---|---|
| Memory (JavaScript) | 16.5 MB | 17.8 MB, levelling off |
| Textures / 3D shapes on the graphics card | 69 / 232 | 69 / 232 |
| Page listeners | 123 | 124 |
| Time per frame (software) | 51 ms | 54 ms |

The old leak of skeleton textures stays fixed. The first of the two half-hour runs is what exposed bug 2. The second, shown here, was made before the last small fixes of the day (menu width, test network time limit, tests).

## 5. Multiplayer on bad connections (simulated)

Latency is **one way**; ping is double. Full table: `docs/NETWORK_PROTOCOL.md`.

| Connection | Guest sees the host's world after | Jumps | Freezes |
|---|---|---|---|
| 50 / 100 / 200 / 300 ms | 166 / 216 / 316 / 416 ms | none | none |
| 50 ms and 1 / 5 / 10% lost | 166 / 166 / 168 ms | none | none |
| 50 ms and up to 150 ms jitter | 225 ms | none | none |
| PeerJS or relay style, 10% lost | 189 ms, at worst 533 | 18 cm | 5 a minute |

Everybody sees the same world to within 1 mm, only later. The host sends 8 kB/s to one guest and 36 to three. No message changed, so the protocol version stays 3. A game between two homes has **not** been played.

## 6. Phones (simulated)

All eleven screens fit, and every main button is in reach and at least 44 pixels, on 16 screen sizes in both directions, 320×568 to 1024×768. Three fingers at once, lifted fingers, interrupted touches, turning the phone and leaving the app are tested. Real phones: `docs/DEVICE_TESTING.md`.

## 7. Browsers

| Browser | Result |
|---|---|
| Chrome (Linux) | PASS, all suites |
| Firefox 162 (Linux) | PASS, with a virtual sound card |
| WebKitGTK 2.52.6 (Linux; Safari's engine, not Safari) | PASS |
| Edge, Safari on Mac, Safari on iPhone, Chrome on Android | NOT TESTED |

`.github/workflows/browsers.yml` can repeat the Firefox and WebKit checks on GitHub by hand. It has never been run there.

## 8. Fairness

Story can be finished on every difficulty with one and with three bots. In Endless, 1,600 generated chunks all leave a way through for the whole team, 540 were walked with the lives a player has, every road has a gap long enough to cross, and the place you restart from is kept clear (`tests/integration/routes.test.ts`, `endless.test.ts`, `fairness.test.ts`). Graphics quality cannot change the game: the simulation does not know about it. A simulated beginner drops her about as often as before (per 100 m: Easy 0.11 → 0.11, Normal 0.16 → 0.18, Hard 0.21 → 0.22). These are simulated players, not people.

## 9. Verification

One complete, uninterrupted `npm run verify` on the final source files, 25 December 2026: **275 unit and integration tests (233 before), three builds and all eleven browser suites passed**, 300 browser checks, none failed.

Repeated on their own afterwards, every run had to pass:

| Suite | Runs | Why |
|---|---|---|
| players | 5 of 5 at normal speed, 5 of 5 at a high frame rate | the suite that failed on GitHub |
| chair | 5 of 5 | the same mistake was in its emergency |
| smoke | 2 of 2 | failed today while the machine was slow, on a fixed 5 s wait |
| presentation | 2 of 2 | failed today; causes in section 2 |

Earlier attempts today did fail, in `smoke` and `presentation`. Every failure was traced to a cause before anything was changed. The GitHub setup was matched as closely as possible, but GitHub's own machines are the only proof.

## 10. What is still open

**P0, stops a release:** none known.

**P1, before a commercial release**
- GitHub Actions has to turn green on the new commit.
- Frame rate and touch on a real Android phone, iPhone and laptop.
- A game over the real internet between two networks.
- The Poki SDK, in the Poki Inspector.
- No human has been watched playing it yet.

**P2, soon**
- Outside Poki, the room ends when the host leaves, and there is no quick play.
- After a lost connection you join again by hand.
- A guest feels their own keys a full round trip plus about 0.1 s late. Fine below about 100 ms ping; unknown above.
- The public relay has no rate limit. It is not in use.
- Slow 4G: 13 seconds until the menu.

**P3, some day**
- The kitchen is still the most expensive room to draw.
- Hands can be 15–19 cm off a handle for a quarter of a second when somebody is dragged at the end of their reach.
- Basket and weave obstacles on Hard: watch them in the first playtests.
- On a phone held sideways, a distance celebration ("100 m!") can cover Grandma's speech bubble for a moment.
- Sounds are stand-ins (`docs/AUDIO_NEEDS.md`).
