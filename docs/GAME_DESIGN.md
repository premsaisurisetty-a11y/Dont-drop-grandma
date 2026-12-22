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
