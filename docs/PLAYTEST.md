# Playtest plan

**Status: no human playtests have been run yet.** Every number elsewhere in these docs comes from scripted
or simulated players. Fill in the results tables below only with real sessions.

**The kit for it is in `device-testing/`, and `device-testing/PLAYER_TESTS.md` says minute by minute what to do.** It measures, collects marks from 1 to 10 and shows the results. The pages below are the older plan: the groups and goals still hold, its questions and its 1 to 5 scale are replaced.

What we want to learn, in order:
1. Do new players understand how to carry Grandma without being told?
2. When they drop her, do they know why, and do they want another go?
3. Where do they get frustrated rather than amused?

## Before you start

- Build: `npm run build && npm run preview` (or `dist-single/index.html`). Add **`?playtest`** to the address: the
  pause menu then has a **Copy playtest notes** button with the timings, drops and causes from that session. They stay on
  the device; nothing is sent anywhere.
- Use a fresh browser profile or private window for each new player, so the tutorial runs.
- Leave difficulty on Normal unless the row says otherwise.
- Ask before recording a screen or a face, and don't write down real names: use P1, P2…

## How to run a session (15–20 minutes)

1. Say only: *"This is a game about carrying a grandma. Think out loud. I can't help you, sorry!"*
2. Press nothing and explain nothing. If they are stuck for a full 60 seconds, help once and write down where.
3. Let them play for 10 minutes, or until they stop. **Whether they press RETRY by themselves is the best signal.**
4. Copy the playtest notes, then ask the questions below in this order.

### Questions
- What was the funniest moment?
- What was the most frustrating moment?
- Were any controls confusing? Which?
- *(after a drop, before they retry)* "Why did she fall?" Tick if their answer matches the reason on the screen.
- Would you play again? (yes / maybe / no)
- Overall, 1 to 5?

### Platforms (only for the build that has them)
Watch before you ask. Start with `/?obstacle=platforms`, then let them play from 150 m on by themselves.
- Seesaw: do they find the spot to wait without the tip? What do they think tipped it?
- Trampoline: laugh, fright or shrug? Do they hold Q in the air? Is it too safe?
- Bridge: do they wait at the gate? Is the ride a rest or boring? The two-stage one takes 24 seconds.
- Did anybody get stuck, or feel robbed? Note the platform and the second.

## The four groups

| Group | Who | Setup | Watch for |
|---|---|---|---|
| **A. First-time solo** | 5 people who have never seen the game | Laptop, keyboard, Duo, default route | Do they follow the tutorial or fight it? Does anyone press Skip? Do they notice the arrow, the ring with "!" and the floor arrows? |
| **B. Two-player co-op** | 3 pairs of college friends, two devices | Play With Friends → Create room; one pair on the same Wi-Fi, one on two different networks | Do they talk to each other? Who gets blamed? Any lag, stutter or "it didn't let me grab"? |
| **C. Mobile** | 4 people on their **own phones** (at least one Android, one iPhone, one small screen) | Two in portrait, two in landscape | Thumb covering things, accidental LET GO / RUN / JUMP, joystick reach, text size, heat, frame rate (F3 is keyboard only: note "smooth / choppy") |
| **D. New to physics games** | 3 people who rarely play games | Laptop, **Easy**, Squad (3 bots) | Is Easy easy enough? Do they give up or laugh? |

Phone layouts have only been checked in simulated screen sizes with synthetic touches. Group C is the first real test of touch.

## Targets

| Target | Where it comes from |
|---|---|
| First grab within 15 s | tutorial goal |
| First checkpoint within 90 s | tutorial goal |
| 4 of 5 can say why she fell | drop reasons |
| "Play again" is yes for at least 4 of 5 | fun |
| Average satisfaction 4 or more | fun |

## Results (one row per player; copy this table per group)

| Player | Group / device | First grab (s) | First checkpoint (s) | Drops and causes | Knew why? | Confusing controls | Funniest moment | Most frustrating | Play again? | Score 1–5 |
|---|---|---|---|---|---|---|---|---|---|---|
| P1 | | | | | | | | | | |
| P2 | | | | | | | | | | |
| P3 | | | | | | | | | | |
| P4 | | | | | | | | | | |
| P5 | | | | | | | | | | |

## Turning results into changes

- Change something only when **two or more** players hit the same problem.
- Change one number at a time in `src/config/tuning.ts` or `src/config/difficulty.ts`, run `npm run report:feel` and `npm test`,
  and record old value, new value and reason in `docs/GAME_DESIGN.md`.
- If one cause makes up more than half the drops in a group, look at that hazard first.
- If people skip the tutorial and then fail the first obstacle, the tutorial is too slow; if they finish it and still don't use
  STEADY, the catch lesson isn't landing.
