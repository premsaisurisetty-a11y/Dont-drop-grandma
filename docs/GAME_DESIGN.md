# Don’t Drop Grandma

## The game

A 3D physics comedy for one to four friends. Carry Grandma to bingo in her favorite chair. Getting there means agreeing when to turn, when to wait, and who’s going to catch her when somebody gets it wrong. Each level is one part of the trip, from squeezing out the front door to arriving at the bingo hall just as the doors open.

The moment this game should own is when the chair is almost over, someone steadies it at the last second, and the whole group takes a breath before moving again. Build obstacles, controls, and Grandma’s reactions around that moment.

## A run

1. **Grab.** Take a highlighted handle. Empty handles are filled by bots. Players can start solo immediately or invite friends into a room.
2. **Carry.** Align your movement with the other carriers. Moving at different speeds twists the chair, and sprinting trades grip for speed. Steadying slows the chair and gives the team a way to recover.
3. **Read the room.** Observe a hazard, pick a moment to cross, and respond to Grandma’s tells. The safe route should be visible. Optional cookies ask the team to decide whether the detour is worth it.
4. **Save or reset.** A slip gives players a brief chance to recover. A drop gives a specific reason and offers an immediate checkpoint retry. One player can request a reset. Restarting the entire level in co-op should require agreement from the team.
5. **Finish.** Grandma reacts to the run. Show stars, best time, and one real highlight when it happened, such as a last-second catch or a wig rescue. Put **Play Again** and **Next Level** within easy reach.

### The first minute

Start the tutorial beside a handle in the living room. The nearby handle highlights, a bot takes the opposite handle, and Grandma points at the exit. Teach grab, movement, and steadying in that order, using one short prompt at a time. A wide turn around the sofa gives the team a safe chance to feel the chair’s weight. The toy truck introduces timing once players can carry. Start the first run without asking new players to choose a difficulty or read a controls screen.

- **Target** for a first solo player is grabbing the chair in 15 seconds and reaching the first checkpoint within 90 seconds.
- The first room forgives oversteer and allows recovery. The kitchen introduces timing and opposing forces. The hallway uses the same controls in faster combinations.
- Sprint, jump, and cookie detours can be discovered later. Each required obstacle has a route that works with the core controls on a phone.

## Grandma and the chair

- **Readable physics.** The chair’s lean, the threatened handle’s visual pulse, and the balance cue communicate which way it’s going. Shape and motion carry the message alongside color. Camera framing keeps Grandma and nearby hazards readable, with adjustable shake and a reduced-motion option.
- **A character with intentions.** Grandma spots cookies, scolds reckless drivers, and compliments a good save. A wind-up precedes a sneeze or weight shift. Pair the animation with a distinct sound and a short subtitle. Schedule surprises outside the tightest crossings and keep the strongest effects out of the tutorial.
- **Fair failure.** Keep a visible recovery window. Log the primary cause of a drop, such as a collision, a lost grip, or a missed catch, so the game can show one useful line after a fall. A checkpoint restores the team to a stable position with one clear direction to go.
- **Co-op without voice.** Add one contextual signal that points at a hazard or asks the team to steady. Grandma’s cues, colored handle icons with shape markers, and the signal should let strangers coordinate without opening a chat.
- **Room for mastery.** New players can carry cautiously. Experienced players time turns, sprint through safe windows, and catch mistakes before a drop. Match difficulty to the carriers present, particularly when a bot replaces a person mid-run.

## Campaign

Each chapter adds one team decision, then combines it with something familiar. The locations tell the story with props and Grandma’s comments during play. Start with one polished chapter for Poki, then build out the trip using the same chair, characters, camera, UI, and hazard behaviors.

| Chapter | Main coordination challenge | Signature moment |
|---|---|---|
| **1. Out the Front Door** | Match pace and agree when to turn through Grandma’s living room, kitchen, and hallway. | Carry past the swinging kitchen lamp, then catch the chair if someone slides on spilled milk. Rework the existing map. |
| **2. The Garden Shortcut** | Carry across narrow ground and change pace together at moving gates. | Cross a wobbling plank just as sprinklers turn on. The team can wait or take a longer, safer path. |
| **3. The Market Detour** | Read predictable crossing traffic and decide whether to take a cookie detour. | Duck between rolling produce carts while Grandma points at a biscuit stall. |
| **4. Bingo Night** | Combine turning, timing, and recovery in a longer team challenge. | Time the last crossing through sweeping spotlight rigs and rolling prize trolleys, then carry Grandma to her seat for the final call. |

Aim for **two to four minutes per chapter** on a clean run, with checkpoints between major obstacle groups. Reuse sliding, rolling, swinging, and slippery-surface behaviors with new spacing and timing. Build each chapter around one new prop or interaction that players can describe afterward.

## Progression and replay

**Story** unlocks the next chapter on completion. Give one star for finishing, two for finishing within a generous drop allowance, and three for a clean run under a chapter-specific time. Show the thresholds on the results screen. Preserve personal bests by chapter and distinguish assisted practice from standard records if assists are added.

**Challenge runs** arrive after Story is fun. Start with three handcrafted combinations using the same map and assets, such as a no-drop run, a cookie route, and a timed run. Use the existing achievements and wig rescue as reasons to return. Later cosmetic rewards can change chair paint or Grandma’s cardigan while keeping handle colors and silhouettes legible.

For solo, bots should reliably hold formation at low speed and recover behind the player. Turn or steady with enough delay for the player to lead. An all-human team should feel more expressive and unpredictable, without changing the rules players learned solo.

## Art, sound, and interface

- **Art.** A warm, handmade household with chunky silhouettes, patterned textiles, and soft lighting. Grandma’s bun, glasses, slippers, and sturdy chair should read at thumbnail size. Use a calmer palette for the background and reserve strong colors for active obstacles, handles, and danger cues.
- **Animation.** Spend the first polish pass on the chair’s weight, the carriers bracing into turns, Grandma gripping the armrests on a near miss, and the release of tension on a save. Use exaggerated poses that read at gameplay distance.
- **Sound.** Give wood creaks, grunts, and the catch a distinct rhythm. Drop the music intensity during a close save so the cue is easy to hear. Keep subtitles, sound settings, and readable touch targets usable during play.
- **Interface.** Prioritize the balance cue and the player’s own grip. Keep secondary scores out of the center until the results screen. Give **Play Solo** and **Play With Friends** clear entry points. Show the room code and ready state together, and return players to their room after a match.

## Production order for a $0 budget

| Milestone | Deliverable | How to judge it |
|---|---|---|
| **First-room polish** | Rework the spawn, sofa turn, first hazard, and first checkpoint in the current house. | Four of five first-time players grab and carry without coaching. They can explain their first drop and retry without help. |
| **Poki playtest build** | Finish one polished house chapter, including its results screen, touch layout, and two-player flow. | A solo run and a two-player run on different networks reach the finish. Check real Android and iOS devices, the Poki Inspector event and ad flow, and rejoining after disconnects. |
| **Campaign expansion** | Build the garden, market, and bingo hall in that order, using the tested obstacle library. | Each chapter adds a distinct cooperation problem. Players understand its new rule and can finish without precision inputs. |
| **Roblox version** | Rebuild the polished first room in Roblox Studio with two carriers, including drops and retries. Expand once the chair feels right on that platform. | Two players on separate devices join, carry, drop, and retry. The mobile inputs and camera give the same clear information as the browser version. |

Use the existing procedural art to test timing and readability. Upgrade Grandma, the chair, and the living room first with original work in Blender and the current codebase. Defer public leaderboards, matchmaking expansion, and additional modes until the first chapter can sustain repeat play. The current browser build already supplies the chair simulation, Grandma reactions, checkpoints, bots, and hosted co-op needed to start the first milestone.

---

## First-time experience, feedback and feel (as built, Dec 2026)

### Tutorial
Seven lessons on the real route, one line at a time: approach → grab → carry together → turn → steady → first obstacle → catch.
Nothing blocks the player and there are no intro screens. It runs once for solo players (saved locally), can be skipped with **T** or a
button, and replayed from the pause menu. While it runs Grandma's surprises are off, rules are as forgiving as Easy, and drops cost no life.
The practice slip gives 6 s; after three misses it moves on. In Endless the first two chunks are laid out by hand for it; every later chunk is seeded as usual.

### What tells you something is wrong

| Problem | In the world | On the HUD | Sound | What helps |
|---|---|---|---|---|
| Low grip | Ring over the handle empties, turns red with "!" | Your bar shakes, "!" | squeak | stop sprinting, hold STEADY |
| Leaning | 1–3 arrows on the floor, on the side she's sliding to | balance bubble | creak | STEADY |
| Traffic | crossing light | red arrow on the side it's coming from, with seconds | horn while you're on the road | wait, or keep moving |
| Surprise | her animation | what, which side, time left | her voice | STEADY |
| Slipping | carriers brace, amber grips | timer plus two ticks: steady held, chair level | quickening heartbeat, music dips | STEADY and stand still |
| Off the chair | bouncing arrow on the nearest free handle | "Run back to a handle!" | | GRAB |

Grandma's face: she looks away from the camera, so her real face is drawn live in a small HUD window (a drawn face on slow devices).
The gameplay camera is never taken away.

### Why did she fall?
The simulation blames each bit of sliding on whatever was upsetting the chair at that moment; the largest share is the cause. Reasons: traffic,
hazard, collision, lost grip, let go, tantrum, surprise, jump, sprint, or simply tilted too far. If the catch window ran out, the screen says so first
and then how it began. The host decides; guests get the same reason in the event and the snapshot.

## Machines on the Endless road (as built, 28 December 2026)

Foam hammers, conveyor belts and water cannons, in Endless only. Story is unchanged. All three are our own designs, built in Blender (`docs/ASSET_MANIFEST.md`).

| From | Machines |
|---|---|
| 0–100 m | none: the first four sections are exactly as before |
| 100 m | single hammer; belts running backwards and forwards |
| 250 m | single water jet; sideways belt |
| 500 m | double-ended hammer, pendulum; jets from left and right |
| 750 m | alternating pair of hammers; belts running two ways at once, belts that turn round; sweeping jet, timed bursts |
| 1,000 m | nine tested combinations, for example pendulum + hurdle, jet + ramp, backward belt + hurdle |

**What they do.** Nobody is ever dropped just for touching a machine: machines push, and the ordinary balance and grip rules decide.
- **Hammers.** Three kinds of hit: a brush rocks the chair; a shove pushes you aside and makes you stumble for half a second, still holding on; a square hit takes you off your feet for 0.6 s. Walking away from the head softens it. One swing counts once per person. Stripes on the ground show exactly where the head goes, and which way.
- **Belts** are added to where your feet want to go. Walking against them works, and stepping off ends it. A belt leans the chair its way and rocks it. Carriers on two belts that run against each other are pulled apart: Grandma slides to the edge within about two seconds, and one side of the belt is the way out. A belt that turns round counts 3, 2, 1 at its far corners and in the tip, every time.
- **Water** goes idle → pressure (1.4 s: lamp, shaking hose, dashes on the ground) → spray → recovery. It pushes, drains grip, makes the seat slippery and leaves the ground wet for 2.4 s. Whoever isn't steadying stumbles. STEADY leaves 38% of push and drain; what reaches the chair falls to 30% when everybody steadies, so your own Q counts even when a bot is already bracing.

**Fairness rules**, all kept by tests:
- Every machine has a moment when a whole team can cross from a standing start without being touched, and it comes round within 9 s, on every difficulty.
- Never on a checkpoint, a road or a finish; the first moving part is at least 5 m past the checkpoint line.
- Two sections with machines never follow each other. After a combination comes a section with one simple obstacle.
- Barriers close the sides, so there is no way round a machine.
- Everything follows from the seed and the shared clock; there is no chance in it once a run has begun.
- A machine can bring Grandma to the edge but never throws her straight out: its push fades between 20° and 44° of tilt, so there is always the catch.
- One mishap doesn't become three: for 1.6 s after a hard hit or a save, and while she is slipping, machines push 40%.
- When a machine has knocked every human off the poles, the catch window almost stands still until one of them is back.
- Around a machine, the only bot changes corners when you grab a handle on its side: two on one side can't be levelled by anybody.

**Tips** (one line, the first two times you meet each family): "Wait for the hammer to pass!", "Now! Right behind the hammer", "Walk against the belt!" (or "It carries you along: small steps"), "Brace before the water hits! Hold Q" (on a phone: STEADY).

**Trying one:** `npm run dev`, then `http://localhost:5173/?obstacle` for a panel with every variation, or `?obstacle=jetSweep`, `?obstacle=hammerSwing+jet`. `?obstacle=course` is a fixed course with all 13. The keys 1, 2, 3 (or A, B, C in the panel) switch the impact and start the same course again from the same moment; `&impact=chaos` starts with C. Add `&autopilot` to watch. None of it is in any public build (`tests/e2e/machines.py` checks all three).

## Platforms on the Endless road (development copy, 29 December 2026)

Giant seesaws, giant trampolines and moving bridges, in Endless only. Story is unchanged: the same 72 runs give the same hash. All three are our own designs (`docs/ASSET_MANIFEST.md`). Definitions: `src/maps/Platforms.ts`; behaviour: `src/sim/PlatformForces.ts`; numbers: `TUNING.platforms`.

| From | Platform |
|---|---|
| 0–150 m | none |
| 150 m | seesaw: straight |
| 300 m | trampoline: plain |
| 450 m | moving bridge: straight across the pond |
| 600 m | long and narrow seesaw, rocker that leans sideways; extra-large and angled trampoline; bridge that swings to the side, lift, two bridges with a stop between them |
| 850 m | double seesaw, two trampolines in a row |
| 1,000 m | also two platform sections straight after one another, only in the tested orders `SEQUENCES` |

One in every six sections, sometimes two (20%; half of the time beyond about 1,000 m). A platform never shares its section with a machine, a toy or a crossing.

**Seesaw.** Tips by weight and lever, slowly, with soft ends. The best place to wait is just past the middle. Tipping rocks the chair; steadying more than halves it. A carrier who runs ahead tips it early. The sideways one leans to the heavy side: spread out.
**Trampoline.** 1.0–1.15 s of warning (0.7 s for the second one), then chair, Grandma and everybody who is on it leave at the same moment with the same speed. **Gravity never changes.** Everybody lands on a padded mat within about 30 cm of its mark, at 2.4 m/s or less. It waits up to 5 s for somebody who isn't holding on, and needs the whole team; one visit is one throw. In the air you can hold Grandma level and steer a little.
**Moving bridge.** Sets off to fetch you when you are 20 m away, opens its gate, waits until all are aboard, rings, closes, carries you across with a soft start and stop. It waits up to 6 s for a straggler; whoever is left behind or falls into the pond is brought to the team by the ducks in about a second. If Grandma goes in, that is a drop.

**Fairness rules**, all kept by tests:
- Never in the first 150 m, never on a checkpoint; barriers close the sides; the whole team fits through the entrance.
- A platform tips her, it doesn't throw her over: what it does to the chair fades between 20° and 42° of tilt.
- A team that touches no key on a platform keeps Grandma on Easy and Normal.
- Nothing catapults one person: a throw takes the whole team or nobody.
- However silly the team is, the chair never hangs up somewhere for good.
- After a drop the team starts on dry land in front of the platform, and the platform starts afresh.
- No colour stands alone: bridges have gates that open and an arrow or a bar on the signal, the angled trampoline has an arrow on its fabric, the bed sinks visibly before it throws.

**Tips**, the first two times each: "Walk on together", "Wait here until it tips over", "Everybody onto the middle", "Wait: the bridge is coming", "Everybody right on board". What is about to throw or carry you is said every time: "Here we go! Hold Q", "Hold Q: keep her level!", "Stand still and hold Q". **Grandma** (three lines each, so they don't wear out): "Are we going up or down?", "I CAN FLY!", "Again! Again!", "Is this thing insured?", "Come out, those are the ducks’!".

**Trying one:** `/?obstacle` in `npm run dev`: a list with all 12, team size, difficulty, seed, restart. `/?obstacle=platforms` is a course with all of them. Not in any public build (`tests/e2e/machines.py` and `platforms.py` check).

### Big words
One at a time, 1.6 s, never while she is slipping (`src/ui/Cheers.ts`). News (a save) beats trouble (BONK!, NOT AGAIN!), then a moment (THAT WAS CLOSE!, WHO'S DRIVING?), then a place (checkpoint). Praise (PERFECT TIMING!, WHAT A TEAM!) only fills a silence of 2.5 s and doesn't come back for 22 s.

## Feel and difficulty: values and evidence

All measurements are **simulated players** (`npm run report:feel`), useful for comparing settings, not proof of fun. Human results go in `docs/PLAYTEST.md`.

### Carrying and bots (Duo)

| Change | Before → after | Why | Measured before → after |
|---|---|---|---|
| `carry.armLift` | none → 0.16 m | a plain walking corner tipped her more than a sprinting one | 90° corner 28° → 21°; weave 27° → 20° |
| `carry.aloneSpeed`, `liftOff` | none → 0.12, 0.45 s | grabbing and setting off before the bot had hold reared the chair over: exactly what beginners do | drops in 112 such grabs 12 → 0 |
| `ai.brakeDelay` | 0.22 (same as starts) → 0.10 s | bots kept pushing after you turned back | speed mismatch 8.4 → 6.7 m/s; lowest grip 0.27 → 0.50 |
| bots drift back into formation (max 0.9 m/s) | none | lag added up | stop from walk 0.37 → 0.28 s |
| `ai.holdForLeader` | 0.5 → 3 s, only when you were knocked off | bots dropped her when you were bumped | tested |
| bots back out of a lane while you wait | none | the front bot stood in the road | hits while waiting: 0 in 4 timings |
| bots steady with you, and 0.25–0.6 s into an emergency | 60 % chance when wobbly (kept) | bots ignored your STEADY | tested |
| `balance.fallTime` | 2.0 → 1.5 s | quicker retry | |

Reviewed and left alone: walk and sprint speed, acceleration (0.35 s to full speed), reaction delay for starting off (0.22 s), sprint grip drain, stabilise strength.
Bots also "daydream" now and then (an extra 0.14 s for about a second) so they stay human.

### Difficulty

| Setting | Easy | Normal | Hard |
|---|---|---|---|
| Traffic speed | 0.72 (same) | 1 (same) | 1.3 (same) |
| Catch window × 1.6 s | 1.35 → **1.5** | 1 → **1.1** | 0.72 → **0.75** |
| Grip drain | 1 → **0.75** | 1 (same) | 1 → **1.25** |
| Sliding speed | 1 → **0.75** | 1 → **1.35** | 1 → **1.6** |
| Surprise strength | 1 → **0.7** | 1 → **1.1** | 1 → **1.25** |
| Hammers and jets, pace (new) | 0.75 | 1 | 1.22 |
| Belts, speed (new) | 0.75 | 1 | 1.2 |
| Thrown out at | 60° → **72°** | 60° (same) | 60° → **55°** |

Reason: the modes hardly differed. Drops per 100 m of Endless, 40 runs each (small samples: read the order, not the second decimal):

| Simulated player (Duo) | Easy | Normal | Hard |
|---|---|---|---|
| Average, before | 0.16 | 0.16 | 0.21 |
| Average, after | 0.08 | 0.09 | 0.20 |
| Clumsy, before | 0.36 | 0.35 | 0.57 |
| Clumsy, after | 0.22 | 0.31 | 0.42 |

Normal keeps its near-disasters (clumsy player: 67 → 75 emergencies, 55 → 51 caught) while drops fall. The careful autopilot finishes the story with
0 drops on all three, and all four sloppy-play tests still drop her.

### Endless fairness
- **Crossings.** Both lanes now share one repeating pattern, so a safe gap always comes round. Longest wait anywhere: 122 s → under 9 s. Before, 21 of 423 sampled roads on Hard never had one.
- **Milk spills** are never followed straight away by the truck, balls, doors or a road: the rear carriers had no footing exactly when timing mattered.
- Surprises never start while the chair is on a road.
- The ramp itself (more and faster obstacles over 25 chunks) is unchanged.

### Bots at a hurdle: no more hopping on the spot (Dec 2026)

Found while checking that Story can be finished on every difficulty: on **Hard with three bots** the self-playing team dropped Grandma at the hallway baskets every time, for ever. A bot's rule was "moving faster than 0.6 m/s with something low ahead: jump". The rocking of a tilted chair alone moves a bot that fast, so while you stood still and steadied her, a bot in front of the baskets kept hopping and tipped the chair to about 30° each time. No reaction could save her.

**Rule now** (`src/player/AIPlayerController.ts`): a bot hops only while the leader is taking the team that way, and never during an emergency. No tuning number changed.

| Hard, three bots, 20 tries over the baskets | Before | After |
|---|---|---|
| holds STEADY as soon as she tilts, stops when she slides | 0 / 20 | **20 / 20** |
| keeps walking all the time (autopilot) | 0 / 20 | **20 / 20** |
| only reacts, 0.35 s after she starts to slide | 20 / 20 | 20 / 20 |
| only reacts, 0.8 s after | 0 / 20 | 20 / 20 |

Normal and one-bot teams were 20 / 20 before and after. The general difficulty did not get easier (`npm run report:feel`, simulated novice, drops per 100 m): Easy 0.11 → 0.11, Normal 0.16 → 0.18, Hard 0.21 → 0.22. Simulated players, not people. Kept by `tests/integration/fairness.test.ts`.

### Endless routes: can everything be got through? (Dec 2026)

A browser test that only holds W could not reach 100 m on 3 of routes 1 to 40 (seeds 2, 31, 37). All three put a weave (stall, then planter) across the 100 m mark. The way through was open; the test never steered. **No generation change was made.**

| Check (`tests/integration/routes.test.ts`, fixed seeds) | Result |
|---|---|
| Layout of 1,600 chunks: room for chair and carriers plus 25 cm on every side, without turning the chair | all passable |
| What blocks a team that only walks straight on | the weave, and nothing else |
| 540 chunks walked with real physics, three lives each | 540 passed, 537 on the first try |
| The three routes above, walked with steering | all passed on the first try |
| Weaves walked with full key presses only, 6 decisions a second, 0.2 s late | 93% passed within three lives |

These are simulated walkers, not human playtests. The tightest spot is the turn between stall and planter: 4.5 m long for a team 3.8 m long, so players need to slow down there. Watch it in the first playtests.

### Machines: values and evidence (28 December 2026)

All numbers are in `TUNING.machines`. **Simulated players, not people**: nobody has played these obstacles yet.

**Openings** (`npm run report:machines`, geometry only). Share of moments at which a walking team may set off, and the longest wait:

| Machine | Easy, first met | Normal, first met | Normal, deep in a run | Hard, deep in a run |
|---|---|---|---|---|
| Single hammer | 55%, 5.7 s | 47%, 5.1 s | 43%, 4.9 s | 31%, 4.6 s |
| Double-ended hammer | 44%, 4.1 s | 41%, 3.2 s | 40%, 3.0 s | 37%, 2.5 s |
| Alternating pair | 63%, 3.5 s | 61%, 2.8 s | 55%, 2.8 s | 36%, 3.3 s |
| Pendulum | 39%, 3.7 s | 28%, 3.3 s | 23%, 3.1 s | 13%, 2.9 s |
| Single jet | 43%, 3.7 s | 33%, 3.2 s | 33%, 3.2 s | 25%, 3.0 s |
| Left and right | 35%, 4.2 s | 32%, 3.3 s | 32%, 3.3 s | 18%, 3.3 s |
| Sweeping jet | 55%, 3.8 s | 51%, 3.1 s | 51%, 3.1 s | 47%, 2.7 s |
| Timed bursts | 45%, 3.6 s | 42%, 2.8 s | 42%, 2.8 s | 26%, 3.0 s |

**Crossing them with physics** (`tests/integration/machines.test.ts`). All 13 variations and 9 combinations, three difficulties, one and three bots, four seeds each: every one crossed at the first try without a touch.

**What a careless player pays.** A walker who never waits and never steadies, 40 tries each, next to the hazards that were already there:

| | Drops, Normal, 1 bot | Normal, 3 bots | Hard, 1 bot | Hard, 3 bots |
|---|---|---|---|---|
| Beach balls (old) | 19 | 8 | 23 | 14 |
| Toy truck (old) | 10 | 5 | 12 | 8 |
| Lamp (old) | 4 | 0 | 5 | 1 |
| Pendulum | 2 | 0 | 5 | 0 |
| Alternating pair | 3 | 0 | 4 | 0 |
| Sweeping jet | 1 | 0 | 4 | 0 |
| Single, double hammer | 0 | 0 | 2 | 0 |
| Other jets, all belts | 0 | 0 | 0 | 0 |

So the machines are **milder than the old hazards**, on purpose for a first version. They cost grip, time and emergencies more than lives. Belts alone never cost a life in this test; they matter with something else. Bigger teams shrug most of it off. Whether that is funny or merely harmless is a question for the first playtest. The knobs: `hammer.foam.maxForce`, `hammer.knock`, `water.chairForce`, `belt.dip`.

| Value | First try → now | Why |
|---|---|---|
| `hammer.foam.maxForce` | 520 → 950 N | a hit on the chair could hardly be felt |
| `hammer.swing.omega` | 0.78 → 0.7 | the opening was too short on Hard |
| `water.push`, `chairForce` | 9 → 16 m/s², 170 → 820 N | the jet looked strong and did nothing |
| `belt.dip` | none → 210 N per m/s | opposite belts had no effect on Grandma |
| sweep direction of double hammer, pair and sweeping jet | either → always along with the team | against it there was no opening at all |

**The game as a whole** (`npm run report:feel`, 12 runs of 150 s, before → after):

| | Drops per 100 m, Easy | Normal | Hard |
|---|---|---|---|
| Simulated novice | 0.11 → 0.19 (4 → 7 drops) | 0.18 → 0.16 (7 → 6) | 0.22 → 0.15 (8 → 6) |
| Careful autopilot | 0 → 0.02 (0 → 1) | 0 → 0 | 0 → 0 |

These are too few drops to call it easier or harder. Carrying itself did not change: all ten manoeuvres give the same numbers as before. The autopilot's one drop was the old toy truck. Over 120 further runs (40 routes, three difficulties, about 49 km) it dropped her 4 times against 2 before, every time at the toy truck and never at a machine.

One thing to watch: on Easy, 4 of the novice's 7 drops happened in hammer sections.

### Impact: how hard the machines hit (28 December 2026)

Numbers are in `TUNING.impact`. The question was not "harder?" but "more moments of panic that end well?". Measured with `npm run report:impact`: 17 obstacles × 6 kinds of simulated player × 3 difficulties × 1 and 3 bots × 16 routes = 9,792 crossings for each tuning. **Scripts, not people. They can't say whether it is fun.**

A = before this pass, B = enhanced (what the game now uses), C = high chaos (experiment, development only). Each cell reads A / B / C. Columns with * count only crossings where something happened. "few" = fewer than 8 near-drops.

| | Something happens | Grip lost* | Most tilt* | Off their place*, m | Near-drop | Saved | Dropped | Recovery*, s | 24 m in, s |
|---|---|---|---|---|---|---|---|---|---|
| Easy | 22% / 23% / 26% | 40% / 35% / 40% | 19° / 19° / 22° | 1.1 / 1.0 / 1.2 | 1.1% / 0.4% / 1.5% | 26% / 50% / 82% | 1.0% / 0.3% / 0.7% | 1.1 / 1.0 / 1.0 | 10.3 / 10.4 / 10.4 |
| Normal | 23% / 26% / 30% | 48% / 45% / 44% | 20° / 21° / 23° | 1.3 / 1.3 / 1.6 | 2.4% / 3.7% / 6.0% | 51% / 76% / 68% | 1.3% / 0.9% / 2.3% | 1.2 / 1.2 / 1.3 | 10.2 / 10.3 / 10.2 |
| Hard | 23% / 34% / 48% | 57% / 51% / 48% | 20° / 21° / 23° | 1.4 / 1.4 / 1.5 | 3.0% / 6.0% / 9.9% | 34% / 62% / 62% | 2.1% / 2.5% / 4.6% | 1.3 / 1.4 / 1.4 | 10.4 / 10.5 / 10.5 |

The obstacles that were already there, for comparison (untouched, identical in A and B):

| | Something happens | Grip lost* | Most tilt* | Off their place*, m | Near-drop | Saved | Dropped | Recovery*, s | 24 m in, s |
|---|---|---|---|---|---|---|---|---|---|
| Toy truck | 60% | 90% | 34° | 3.9 | 25.4% | 20% | 23.5% | 2.2 | 11.3 |
| Beach balls | 83% | 91% | 32° | 4.5 | 29.0% | 39% | 21.5% | 2.0 | 12.4 |
| Lamp | 14% | 21% | 21° | 0.5 | 0.0% | few | 0.0% | 1.1 | 9.5 |
| Traffic | 36% | 64% | 24° | 2.2 | 3.5% | 6% | 4.6% | 1.4 | 11.7 |

| | Something happens | Grip lost* | Most tilt* | Off their place*, m | Near-drop | Saved | Dropped | Recovery*, s | 24 m in, s |
|---|---|---|---|---|---|---|---|---|---|
| Single hammer | 31% / 31% / 31% | 63% / 62% / 66% | 19° / 20° / 23° | 1.6 / 2.0 / 3.1 | 4.2% / 5.6% / 10.0% | 59% / 55% / 58% | 1.9% / 2.9% / 5.8% | 1.4 / 1.6 / 1.8 | 10.5 / 10.6 / 10.4 |
| Double-ended | 41% / 41% / 41% | 63% / 57% / 63% | 17° / 17° / 21° | 1.5 / 1.6 / 2.5 | 4.6% / 5.6% / 11.0% | 30% / 77% / 65% | 3.5% / 1.5% / 4.8% | 1.5 / 1.5 / 1.7 | 10.5 / 10.9 / 10.6 |
| Alternating pair | 42% / 42% / 42% | 71% / 68% / 72% | 19° / 21° / 25° | 2.0 / 2.3 / 3.1 | 7.7% / 7.7% / 15.4% | 35% / 69% / 64% | 5.8% / 3.1% / 8.3% | 1.6 / 1.7 / 1.8 | 10.0 / 10.5 / 9.9 |
| Pendulum | 40% / 40% / 40% | 60% / 59% / 64% | 18° / 19° / 24° | 1.6 / 1.7 / 2.6 | 3.3% / 8.5% / 13.5% | 59% / 75% / 68% | 1.5% / 2.3% / 5.0% | 1.3 / 1.4 / 1.4 | 11.5 / 11.8 / 11.6 |
| Belt back | 10% / 26% / 43% | 24% / 28% / 33% | 21° / 18° / 19° | 0.6 / 0.5 / 0.6 | 0.2% / 0.2% / 0.4% | few / few / few | 0.2% / 0.2% / 0.2% | 0.7 / 1.2 / 1.6 | 11.0 / 11.0 / 11.1 |
| Belt forward | 17% / 24% / 42% | 24% / 26% / 28% | 20° / 19° / 19° | 0.9 / 0.8 / 0.7 | 0.2% / 0.4% / 0.6% | few / few / few | 0.0% / 0.0% / 0.0% | 0.8 / 1.2 / 1.2 | 8.8 / 8.8 / 8.9 |
| Belt sideways | 11% / 25% / 32% | 27% / 19% / 17% | 20° / 22° / 24° | 0.6 / 0.5 / 0.5 | 0.4% / 0.8% / 2.1% | few / few / 80% | 0.0% / 0.0% / 0.4% | 0.9 / 0.8 / 0.9 | 9.1 / 9.1 / 9.1 |
| Two ways at once | 22% / 29% / 46% | 48% / 46% / 37% | 23° / 23° / 21° | 1.6 / 1.4 / 1.0 | 4.2% / 6.0% / 8.3% | 5% / 57% / 76% | 4.2% / 3.1% / 3.1% | 1.4 / 1.3 / 1.2 | 9.0 / 9.1 / 9.1 |
| Reversing belt | 14% / 22% / 39% | 19% / 23% / 28% | 20° / 19° / 19° | 0.5 / 0.5 / 0.5 | 0.2% / 0.4% / 0.6% | few / few / few | 0.2% / 0.0% / 0.0% | 0.9 / 1.0 / 1.1 | 9.4 / 9.3 / 9.4 |
| Single jet | 16% / 21% / 23% | 30% / 35% / 40% | 21° / 24° / 27° | 0.6 / 0.6 / 0.7 | 0.4% / 1.0% / 3.3% | few / few / 69% | 0.2% / 0.4% / 1.0% | 1.0 / 1.0 / 1.0 | 11.1 / 11.1 / 11.1 |
| Left and right | 16% / 23% / 25% | 31% / 36% / 44% | 22° / 23° / 27° | 0.6 / 0.7 / 0.8 | 1.0% / 1.9% / 2.9% | few / 44% / 64% | 0.6% / 1.0% / 1.0% | 1.0 / 0.9 / 1.0 | 11.5 / 11.6 / 11.5 |
| Sweeping jet | 14% / 18% / 20% | 31% / 40% / 45% | 22° / 24° / 26° | 0.6 / 0.7 / 0.8 | 0.8% / 3.1% / 4.2% | few / 67% / 55% | 0.4% / 1.0% / 1.9% | 1.1 / 1.1 / 1.2 | 10.5 / 10.6 / 10.7 |
| Timed bursts | 17% / 21% / 24% | 30% / 37% / 43% | 22° / 24° / 26° | 0.6 / 0.7 / 0.8 | 0.6% / 1.9% / 2.9% | few / 56% / 71% | 0.2% / 0.8% / 1.2% | 1.0 / 1.0 / 1.0 | 10.8 / 10.9 / 10.9 |

| | Something happens | Grip lost* | Most tilt* | Off their place*, m | Near-drop | Saved | Dropped | Recovery*, s | 24 m in, s |
|---|---|---|---|---|---|---|---|---|---|
| Expert | 0% / 0% / 5% | – / – / 17% | – / – / 17° | – / – / 0.3 | 0.0% / 0.0% / 0.0% | few / few / few | 0.0% / 0.0% / 0.0% | – / – / 1.1 | 8.1 / 8.1 / 8.1 |
| Careful | 1% / 4% / 12% | 28% / 11% / 15% | 7° / 16° / 18° | 0.5 / 0.4 / 0.4 | 0.0% / 0.0% / 0.0% | few / few / few | 0.0% / 0.0% / 0.0% | 0.3 / 0.9 / 1.0 | 8.5 / 8.5 / 8.6 |
| Average | 26% / 28% / 35% | 40% / 37% / 38% | 19° / 19° / 20° | 1.0 / 1.1 / 1.3 | 0.7% / 1.0% / 2.2% | 33% / 80% / 73% | 0.5% / 0.3% / 0.9% | 1.1 / 1.1 / 1.2 | 11.1 / 11.1 / 11.1 |
| Impatient | 17% / 23% / 31% | 60% / 53% / 52% | 18° / 18° / 21° | 1.3 / 1.3 / 1.5 | 1.5% / 1.9% / 3.2% | 70% / 88% / 78% | 0.5% / 0.2% / 0.9% | 1.4 / 1.2 / 1.2 | 7.9 / 8.0 / 8.0 |
| Clumsy | 50% / 55% / 58% | 48% / 48% / 50% | 21° / 22° / 24° | 1.4 / 1.5 / 1.8 | 6.0% / 7.6% / 12.4% | 30% / 69% / 72% | 4.7% / 2.8% / 5.2% | 1.2 / 1.3 / 1.3 | 16.3 / 16.6 / 16.3 |
| Careless | 19% / 30% / 38% | 52% / 45% / 48% | 19° / 23° / 26° | 1.2 / 1.0 / 1.3 | 2.5% / 6.2% / 11.1% | 44% / 53% / 52% | 1.5% / 3.0% / 5.7% | 1.1 / 1.2 / 1.4 | 7.9 / 8.0 / 8.0 |

**What was wrong with A, and what changed**

| Found | Change |
|---|---|
| Four carriers shrugged off every hit (0 near-drops in 24 hits) | what reaches the chair grows by 0.9 for every carrier over two |
| Most hits knocked you clean off, the bot put the chair down, and nothing more happened | a middle kind of hit: shoved and stumbling, still holding on |
| You and the only bot could end up on the same side: 22–40° of tilt that nobody can level | the bot changes corners (near machines only; the guard for sloppy play elsewhere is unchanged) |
| Jets tipped her past the point of no return without a catch | the push fades with the tilt |
| Your own Q against a jet hardly mattered: one bracing bot already counted for everybody | everybody who steadies takes their share (standing in a jet with one bot: 41° of tilt without Q, 20° with) |
| Water blamed the "tilt" for her first slide | the water is named first |
| On opposite belts "hold Q and stand still" could not work | in an emergency, whoever steadies digs in: 25% of the belt |
| Easy, Normal and Hard felt the same | impact × 0.7 / 1 / 1.25 |

| Value | A → B | (C) |
|---|---|---|
| Square hit: speed, up, stun, grip | 5, 3, 0.55 s, 0.5 → 6.2, 3.8, 0.6 s, 0.42 | 8.6, 5.4, 0.85 s, 0.5 |
| Shove: speed, stumble | 2.8, none → 4.3, 0.55 s | 5, 0.8 s |
| Same hammer, same person again after | 0.8 → 2.4 s | 2.4 s |
| Foam on the chair, most | 950 → 1,500 N | 2,200 N |
| Belts: sag, lean, sliding apart | 210, 0, 0 → 380, 90, 0.55 | 520, 135, 0.75 |
| Water: push, on the chair, seat | 16 m/s², 820 N, 1.1 → 26, 1,950 N, 2.1 | 30, 2,100 N, 2.3 |
| Warning before a belt turns | 1.7 → 3 s (all three) | 3 s |

**Whole runs** (`report:feel`, simulated novice, 40 runs of 150 s, A → B): drops per 100 m Easy 0.18 → 0.08, Normal 0.15 → 0.08, Hard 0.21 → 0.19; near-drops saved 5 of 25 → 6 of 14, 33 of 53 → 38 of 49, 59 of 85 → 56 of 79. Hammer sections cost her 12 → 1 lives on Easy. All ten carrying manoeuvres are unchanged.

A first version of B dropped her on plain belts on Hard (6 of 12 drops in 12 runs), because stepping on one after the other counted as being pulled apart. Now only belts running against each other do.

The toy truck and the beach balls were left alone in this pass and were by far the hardest things on the road. They got their own pass a day later:

### Platforms: values and evidence (29 December 2026, Endless only)
**Simulated players** (`npm run report:platforms`, 6 seeds, 3,888 crossings: 12 platforms × 3 difficulties × 2, 3 and 4 carriers × 6 kinds of player). This says that they can be crossed and how settings compare, not that they are fun. Nobody has played them yet.

| | Across first time | Near-drops | Saved | Dropped | Waiting | Time |
|---|---|---|---|---|---|---|
| **All** | 98.6% | 2.6% | 54% | 1.4% | 0.3 s | 11.7 s |
| Easy / Normal / Hard | 99.7 / 99.0 / 97.2% | 0.3 / 2.5 / 4.9% | 0 / 62 / 53% | 0.3 / 1.0 / 2.8% | 0.3 s | 11.7 s |
| 2 / 3 / 4 carriers | 98.1 / 98.3 / 99.5% | 3.8 / 3.3 / 0.7% | 56 / 54 / 33% | 1.9 / 1.7 / 0.5% | 0.3 s | 11.5–11.9 s |
| Expert and careful | 100% | 0% | – | 0% | 0.5–0.8 s | 11.2 s |
| Average / impatient / clumsy | 98.6 / 98.5 / 98.3% | 2.6 / 2.0 / 3.2% | 53 / 23 / 64% | 1.4 / 1.5 / 1.7% | 0–0.2 s | 10–15 s |
| Careless (never steadies in time) | 96.5% | 7.7% | 57% | 3.5% | 0.2 s | 10.2 s |

| Platform (324 crossings each) | Near-drops | Dropped | Most tilt, mean (worst) | Time | Waiting | Lands off by, mean (worst) |
|---|---|---|---|---|---|---|
| Seesaw / long / sideways / double | 2.2 / 3.1 / 4.3 / 4.9% | 1.9 / 1.5 / 3.4 / 1.9% | 16 / 15 / 18 / 20° (54 / 71 / 45 / 49°) | 9.4–11.5 s | none | – |
| Trampoline / extra-large / angled / double | 0 / 0.3 / 0.3 / 0.9% | 0.3 / 0 / 0 / 0% | 13 / 14 / 15 / 15° (55 / 46 / 42 / 42°) | 7.1–8.9 s | none | 0.25 / 0.27 / 0.29 / 0.14 m (0.40) |
| Bridge / sideways / lift / two | 2.2 / 1.5 / 2.5 / 9.0% | 0.3 / 1.5 / 1.9 / 3.7% | 12 / 13 / 17 / 16° (38 / 41 / 34 / 51°) | 13.8–23.6 s | 0.5 / 0.2 / 0.5 / 2.7 s | – |

- **Hardest:** two bridges in a row on Hard (18.5% near-drops, 11.1% drops). It never appears before 600 m; whether it should come later still is a question for people.
- **Gentlest:** trampolines. They look wild but seldom cost her: people decide whether that is right.
- Fastest anybody moved 13.3 m/s, fastest the chair turned 10.6 rad/s, difference between two people right after a throw 0.000 m/s. Nobody was ever stuck.
- Nobody touching a key, 8 runs per case: no emergency on Easy; on Normal one (double seesaw, three carriers); on Hard 11 of 288.

- **Fooling about** (running to the side and jumping with the chair, twice; 288 runs, 216 of them kept as a test). At first 39 never ended. In most of them the scripted player waited on a seesaw it had left, but there were real traps too: the chair could hang on a mat's padding or be shut in between the two barriers of the double seesaw, and, seen while filming, sit astride the rail of a bridge. Now all 288 end, across or dropped: above rails, shut gates and padding there is an invisible wall that stops the chair and nobody else, and the second seesaw's barriers are short.

**What was changed while tuning, and why**

| | First value | Now | Reason |
|---|---|---|---|
| Force of a tipping seesaw on the chair | tens of N·m | 2,700 per rad/s (sideways 1,500) | arms hold the chair about ten times stiffer than it balances by itself: nothing was felt |
| The same with more carriers | – | + 0.7 (seesaw), 0.4 (trampoline), 1.5 (bridge) per carrier over two | four carriers felt nothing, two got everything |
| Shaking near the edge | always full | fades from 20° to 42° | it could throw her straight out |
| First one of each family | 1 | 0.6 / 0.7 / 0.6 | a kind first meeting |
| Extra-large, angled, double trampoline | 1 | 1.5 / 1.5 / 1.4 | no wobble at all in the air |
| Bridge, sideways force | same as lengthways | 85 against 320 | two carriers who only stood there leaned to 36° |
| Two platform sections in one block | up to 40% | 20% (50% beyond about 1,000 m) | the route no longer got harder with distance (caught by an existing test) |

### Toy truck and beach balls (29 December 2026, Endless only)
They were walls moving at 6–11 m/s: they pushed the chair with unlimited force, had one speed for all difficulties (twice as fast as in Story, because Endless is wider), no marks on the ground, and a hit usually took the very hand that could have saved her. Slowing them down alone hardly helped (drops 23.5 → 22.7% and 21.5 → 24.4% in a trial). Story's own truck and balls are untouched.

**Now** (`TUNING.toys`, `src/sim/ToyForces.ts`, `src/maps/Toys.ts`, `src/rendering/ToyVisuals.ts`):
- One run across the path is one hit: a brush (a wobble), a shove (you stumble, still holding on) or a full hit. How squarely it lands and how fast it closes in on you decide which. Then the toy leaps over everybody.
- The push is a single impulse with a ceiling, and it fades between 20° and 44° of tilt, so a toy never throws her straight out. The truck can knock you off your feet; balls never do.
- After a proper hit toys only brush past for a few seconds, and the catch window waits while the truck has every human off the poles.
- Painted on the ground: the lane, and a red and cream line to wait at. Arrows run ahead of each toy: three big red ones when it is coming at you, one small yellow one when it is leaving. A toot or a bounce just before it arrives. A tip the first two times.
- Bots step back from a toy that is coming, and the only bot changes corners when it is on your side.
- **Promise, kept by tests:** from the line there is always a moment to walk past untouched on Easy and Normal, and at least to run past on Hard.

| | Before | Easy | Normal | Hard |
|---|---|---|---|---|
| Pace, truck / balls | 1 / 1 everywhere | 0.72 / 0.6 | 0.85 / 0.7 | 1 / 0.88 |
| Everything a hit does | – | × 0.7 | × 1 | × 1.2 |
| Only brushes for | – | 3.6 s | 3.2 s | 2.4 s |

| | Before | Brush | Shove | Full hit | Ceiling |
|---|---|---|---|---|---|
| Truck, impulse on the chair | unlimited | 30 N·s | 100 | 175 (3.9 m/s) | 420 (four carriers) |
| Balls, impulse on the chair | unlimited | 20 N·s | 60 | 95 (2.1 m/s) | 230 (four carriers) |
| Grip lost, truck / balls | 0.45 | 0.06 / 0.04 | 0.2 / 0.12 | 0.3 / 0.18 | |

**Evidence** (`npm run report:toys`, simulated players, 480 crossings each, everybody but the perfect one; same seeds, clock and waiting place). Each cell: original / limited push only / final. * = only crossings with a collision.

Toy truck
| | Collisions | Near-drops | Saved | Dropped | Grip lost* | Most tilt* | Recovery | Crossing |
|---|---|---|---|---|---|---|---|---|
| **All** | 50 / 52 / 35% | 25.4 / 18.3 / 14.6% | 20 / 84 / 86% | 23.5 / 3.1 / 2.3% | 98 / 51 / 59% | 37 / 21 / 21° | 2.2 / 0.9 / 1.0 s | 11.3 / 10.8 / 10.7 s |
| Easy | 49 / 51 / 23% | 15.0 / 0.0 / 0.0% | 46 / – / –% | 14.4 / 0.0 / 0.0% | 97 / 39 / 50% | 38 / 18 / 17° | 2.5 / 0.7 / 0.8 s | 11.6 / 10.8 / 10.9 s |
| Normal | 50 / 52 / 31% | 28.7 / 25.0 / 13.8% | 23 / 88 / 95% | 23.8 / 3.1 / 0.6% | 98 / 52 / 63% | 36 / 21 / 19° | 2.2 / 0.9 / 1.1 s | 11.4 / 10.8 / 10.7 s |
| Hard | 51 / 52 / 52% | 32.5 / 30.0 / 30.0% | 4 / 82 / 82% | 32.5 / 6.2 / 6.2% | 99 / 61 / 60% | 36 / 23 / 23° | 1.9 / 1.0 / 1.0 s | 10.8 / 10.6 / 10.6 s |
| 2 carriers | 51 / 52 / 32% | 30.4 / 15.4 / 10.0% | 23 / 89 / 88% | 27.5 / 2.1 / 1.7% | 97 / 37 / 45% | 43 / 22 / 23° | 1.4 / 0.7 / 0.7 s | 11.2 / 10.5 / 10.8 s |
| 4 carriers | 49 / 52 / 39% | 20.4 / 21.2 / 19.2% | 14 / 81 / 85% | 19.6 / 4.2 / 2.9% | 99 / 65 / 70% | 31 / 19 / 19° | 3.3 / 1.2 / 1.5 s | 11.4 / 11.1 / 10.7 s |

Beach balls
| | Collisions | Near-drops | Saved | Dropped | Grip lost* | Most tilt* | Recovery | Crossing |
|---|---|---|---|---|---|---|---|---|
| **All** | 81 / 81 / 36% | 29.0 / 12.1 / 7.7% | 39 / 95 / 84% | 21.5 / 0.6 / 1.2% | 93 / 41 / 48% | 32 / 21 / 23° | 2.0 / 0.8 / 0.8 s | 12.4 / 11.3 / 11.7 s |
| Easy | 81 / 81 / 30% | 13.1 / 0.0 / 0.0% | 43 / – / –% | 11.2 / 0.0 / 0.0% | 92 / 30 / 34% | 31 / 21 / 24° | 2.0 / 0.6 / 0.6 s | 12.6 / 11.2 / 12.4 s |
| Normal | 81 / 81 / 24% | 30.6 / 8.8 / 1.2% | 42 / 93 / 100% | 20.6 / 0.6 / 0.0% | 93 / 42 / 49% | 32 / 22 / 24° | 2.0 / 0.8 / 0.9 s | 12.2 / 11.4 / 11.3 s |
| Hard | 81 / 81 / 54% | 43.1 / 27.5 / 21.9% | 36 / 96 / 83% | 32.5 / 1.2 / 3.8% | 94 / 52 / 56% | 32 / 22 / 23° | 1.9 / 0.9 / 1.0 s | 12.2 / 11.4 / 11.4 s |
| 2 carriers | 78 / 78 / 30% | 37.1 / 5.4 / 3.8% | 32 / 85 / 78% | 29.6 / 0.8 / 0.8% | 88 / 32 / 36% | 38 / 18 / 22° | 1.3 / 0.6 / 0.6 s | 12.0 / 11.2 / 11.0 s |
| 4 carriers | 85 / 85 / 42% | 20.8 / 18.8 / 11.7% | 52 / 98 / 86% | 13.3 / 0.4 / 1.7% | 97 / 50 / 57% | 26 / 24 / 24° | 2.6 / 0.9 / 1.2 s | 12.6 / 11.4 / 12.4 s |

On Normal a full truck hit is an emergency every time; holding Q half a second later saves her every time, doing nothing drops her every time (10 of 10 each, `tests/integration/toys.test.ts`). The perfect player waiting at the line is never touched (it was 28% at the truck).
**Whole runs** (`report:feel`, 12 runs of 150 s): novice drops Easy 3 → 2, Normal 4 → 2, Hard 6 → 7; too few to call. All ten carrying manoeuvres give the same numbers as before.
**To compare by hand:** `npm run dev`, `/?obstacle=truck` or `/?obstacle=balls`, keys 4, 5, 6 (original, limited, final).

### Bots that lost their handle find their way back (31 December 2026, Endless only)

- **Baskets:** without a handle nothing made a bot jump, so it stood against the far side for ever. It now hops back.
- **Stalls and walls:** it walked straight at the chair and pushed against whatever stood there. After 0.6 s of getting nowhere (`ai.lookForWay`) it looks for the nearest free way round.

With one bot the player can't lift the chair alone, so either ended the run. Bots walk, run and jump by the same rules as people: nothing is moved by hand. Story has the same
weakness and is unchanged. SIMULATED players:

| | Before | After |
|---|---|---|
| 810 runs, same routes and players, one bot | 73 stuck | 0 |
| 6,000 runs on other routes, teams of 2, 3 and 4 | – | 0 |

Tests: `tests/integration/botrecovery.test.ts` (every level and team size, lost handles, spoiled jumps, checkpoints, somebody leaving online) and `teammates.test.ts`.

### Traffic: values and evidence (31 December 2026, Endless only)

Machines and platforms have three of every five sections to themselves, and roads come up only in the rest. So roads had gone from 6.0 per km (before the machines) to 3.6 and then 2.3.

| Value | Before | Now | Why |
|---|---|---|---|
| Odds of a road among ordinary obstacles (`POOL`) | 1.1 | 1.9 | 3.5 roads per km, as before the platforms |
| Roads in two sections in a row | allowed | never | something else in between, and room to recover |

1,000 routes with fixed seeds, 3 km each. The route is the same on Easy, Normal and Hard.

| | Before | Now |
|---|---|---|
| Roads per km; middle 80% of routes | 2.3; 1.3 to 3.3 | 3.5; 2.3 to 4.7 |
| Routes without a road in the first 500 m | 28% | 11% |
| Longest stretch without a road, typical / worst | 963 m / 3 km and more | 717 m / 2.4 km |
| Machines and platforms per km | 17.0 and 8.9 | the same |
| Other obstacles per km (truck, balls, lamp, milk, ramp, doors, weave) | 19.2 | 17.7 |
| Baskets per km | 9.9 | 10.2 |
| Most metres between two obstacles | 19 | 19 |
| Same obstacle twice running | 1.4% | 1.2% |
| Different kinds within 1.5 km, from 0 / 1.5 / 3 km on | 28 / 27 / 28 | 28 / 27 / 28 |

SIMULATED players (careful, average, impatient; teams of 2, 3 and 4), 1,000 other routes on every difficulty, runs of up to 1 km, 3,000 before and 3,000 after:

| | Before | Now | Difference, 95% range |
|---|---|---|---|
| Reached 1 km | 82.2% | 82.5% | -1.1 to +1.8 points |
| Drops per km | 0.96 | 0.94 | -0.07 to +0.03 |
| Near-drops per km | 6.2 | 6.1 | -0.3 to 0 |
| Roads crossed at the first try | 96.3% | 96.5% | -0.3 to +0.8 points |
| Waiting per km | 9.8 s | 10.4 s | +0.4 to +0.8 s |

So the roads are back and nothing got measurably harder or easier, on any difficulty.

Every road still leaves the whole team time to cross on Hard, and the first 5 m after a checkpoint stay free (`tests/integration/trafficb.test.ts`). Any change here changes every
route: raise `PROTOCOL_VERSION` (`docs/NETWORK_PROTOCOL.md`).

## Jump input (Dec 2026)

| Value | Before | Now | Reason |
|---|---|---|---|
| `player.jumpBuffer` | none | 0.1 s | A tap on JUMP that began and ended inside one slow frame was never seen. Reproduced in 6 of 12 tries on a loaded machine; exact timing in `tests/integration/jumpinput.test.ts` |

Jump speed (6.8), gravity (-20) and cooldown (0.35 s) are unchanged, and a tapped jump reaches exactly the same height as a held
one. The memory is shorter than the cooldown, so one tap is never two jumps. It also means a tap up to 0.1 s before landing counts.
Holding JUMP still repeats the jump on every landing, as before.

## Interface and presentation (as built, Dec 2026)

### Look
- **Colours.** Plum `#4a2a6b` and lavender `#cdb4ea` from Grandma's cardigan, warm cream paper `#fff7ea`, golden yellow `#ffc93c` for the one main action on a screen, coral `#f2644f` / `#c23a27` for danger only. Dark plum `#2b1840` for every outline.
- **Shapes.** Thick outlines, rounded panels and a hard little shadow that a button presses into. Type is Fredoka (SIL Open Font License, bundled, 30 KB). All icons, team badges and Grandma's drawn face are original SVG in `src/ui/icons.ts` and `GrandmaFace.ts`.
- **Logo.** The word starts level and tips over, like the chair.

### Screens
| Screen | What it is for |
|---|---|
| Loading | Real progress and a line about Grandma's morning. Never held longer than the loading takes; after 10 s the game starts with built-in models |
| Menu | The real game world behind it, with Grandma held up by all four carriers. Every 8 seconds somebody nearly loses her. One tap to play |
| HUD | Left: her face, rage. Middle: lives and distance, or the way to bingo, and one goal. Right: balance and grips. Clock, cookies and best sit small in the corner. The keys reminder leaves after 14 s |
| Drop | What happened and what to try. The full numbers wait for the end of the run |
| Results | Distance against your best (or stars and what the next one needs), six numbers, one best moment if there was one |
| Room | Code, invite link, four places with shape + colour, ready state, crown for the host, live connection line |

### Best moment
Chosen from what the simulation announced in this run, highest first: last-second catch (with the real time left), wig rescued by a player, every cookie, close shaves (lorry over bike over car), catches, then the longest stretch without a drop (80 m or more). An uneventful run shows none.

### Emphasis
Dust from running feet, chips from bumps, sweat when a grip is under 45%, crumbs from cookies, confetti either side of the team at checkpoints, milestones, a new best and the finish, a gold ring for a catch, and steady coral edges while she slips. Camera shake is at most 9 cm at 100%. None of it touches the simulation, and with reduced motion nothing flies, shakes or sways.

### Sound mix (existing sounds, new rules)
| Sound | Before | Now | Why |
|---|---|---|---|
| Bump | Same loudness always | 30% for a brush, 100% for a crash | A tap on the sofa sounded like a lorry |
| Low grip | Every 1.1 s | 1.4 s, then 2.1, 2.8, 3.5 s, and silent under the heartbeat | A warning you can't stop hearing stops being one |
| Horns | Crossing and near-miss could overlap | One at a time, 1.6 s apart | Two horns for one car |
| Drop in Endless | Full sad trombone each life | Short smack; trombone only when the run ends | Quicker retry, bigger ending |
| Teammates grabbing | Silent | 30% | You hear the team take hold |
| Music slider | Left the hi-hat playing | Silences all of the music | It was on the wrong channel |
| Pause, hidden tab | Nothing changed | Tune far away, voices off; hidden tab fully silent, solo run pauses | Expected behaviour |
