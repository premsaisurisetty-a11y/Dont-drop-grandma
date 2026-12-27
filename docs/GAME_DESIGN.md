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
