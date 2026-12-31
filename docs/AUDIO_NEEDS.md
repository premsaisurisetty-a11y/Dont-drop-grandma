# Sounds still needed

Everything you hear today is a placeholder synthesised in `src/audio/AudioManager.ts`. The mix around it (loudness, gaps,
ducking, pause) is final and will apply to recordings too. This is the list to record or commission. Nothing here has been made.

**Format:** original or openly licensed (keep the licence in the repo), mono, 48 kHz WAV masters, delivered as `.webm`/`.m4a`
at about 64 kbps, peaks at −3 dB, no silence at the start. Budget for the whole set: about 600 KB.

| Priority | Sound | Name in code | Takes | Length | Notes |
|---|---|---|---|---|---|
| 1 | Grandma's voice: mutters, scolds, gasps, giggles | `babble()` | 25–40 | 0.5–1.5 s | Wordless, so no translation needed. The subtitles carry the words |
| 1 | Grandma sneeze, wind-up and release | `sneeze` | 3 | 1 s | |
| 1 | Grandma snore | `snore` | 2 | 1 s | |
| 1 | Catch: cloth whoomp and a team grunt | `catch` | 3 | 0.6 s | The best sound in the game: make it feel strong |
| 1 | Grip slipping: hands on leather | `gripWarn` | 3 | 0.4 s | Must cut through traffic without being shrill |
| 2 | Chair bump: wood and rattle, soft and hard | `thud` | 3 + 3 | 0.4 s | Chosen by how hard the hit was |
| 2 | Wood creak under load | `creak` | 5 | 0.5 s | |
| 2 | Hands take the handle, let go | `grab`, `release` | 3 + 3 | 0.2 s | |
| 2 | Horns: car, lorry, motorbike | `horn_*` | 2 each | 0.3–0.7 s | Three clearly different pitches |
| 2 | Vehicle passing by | new | 3 | 1.5 s | Not in the game yet |
| 2 | Fall: slide whistle, then landing | `fallWhistle`, `smack` | 2 + 3 | 1 s | |
| 2 | Foam hammer: soft whoomp of a hit, swish as it passes | new | 3 + 3 | 0.4 s | Hits borrow `bonk` today; no swish yet |
| 2 | Water cannon: pressure building, spray, drip as it stops | new | 2, 1 loop, 2 | 1.4 s, 2 s, 1 s | Borrows `creak`, `release` and `smack` today |
| 2 | Trampoline: springs being pressed, the throw (a big soft "boing"), landing on a mat | new | 2, 3, 3 | 1 s, 0.5 s, 0.4 s | Borrow `creak`, `jump` and `thud` today |
| 2 | Seesaw: long wooden creak as it tips, soft knock at the end | new | 3 + 2 | 0.8 s, 0.2 s | Borrow `creak` and `thud` today |
| 2 | Moving bridge: hand bell, gate, quiet motor | new | 1, 2, 1 loop | 0.5 s, 0.3 s, 3 s | Borrow `step` and `pop` today; no motor yet |
| 2 | Splash in the duck pond, a quack or two | new | 3 + 3 | 0.6 s, 0.3 s | Splash borrows `smack` today; no quack yet |
| 3 | Conveyor belt: motor hum, two beeps before it turns | new | 1 loop, 1 | 3 s, 0.6 s | Borrows `horn_bike` for the beeps; no hum yet |
| 3 | Footsteps: wood, pavement, grass | new | 4 each | 0.15 s | Not in the game yet |
| 3 | Cookie crunch | `cookie` | 3 | 0.3 s | |
| 3 | Wig pop | `pop` | 2 | 0.2 s | |
| 3 | Slipper slap, knock on the head | `smack`, `bonk` | 3 + 3 | 0.2 s | |
| 3 | Button tap | `click` | 2 | 0.05 s | |
| 3 | Checkpoint, milestone, award | `checkpoint`, `milestone`, `achievement` | 1 each | 1 s | Same key as the music |
| 3 | Run over, delivered | `fail`, `win` | 1 each | 2–3 s | |
| 3 | Bingo hall crowd | new | 1 loop | 8 s | Not in the game yet |

**Music:** a menu loop, an Endless loop with a calm and a busy layer, and a Road to Bingo loop (60–90 s each, seamless), by a
composer or from an openly licensed source.
