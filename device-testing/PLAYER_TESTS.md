# Testing with real players

**Status: no person has played with this kit yet.** Everything measured so far came from computer players.

No cost, no accounts, no names. You need your laptop, its charger, Wi-Fi or the laptop's own hotspot, and your friends' phones.

| To | Double-click, in the project folder |
|---|---|
| start a test | `START_PLAYER_TESTING.cmd` |
| look at old results, without a test | `OPEN_TEST_RESULTS.cmd` |

**To stop:** type **S** and press Enter in the black window. Everything is saved the moment it happens, so nothing gets lost even if the window is closed.

Jump to: 1 [My own phone](#1-with-my-own-android-phone) · 2 [Ten friends](#2-with-ten-college-friends) · 3 [Two](#3-with-two-players) · 4 [Three](#4-with-three-players) · 5 [Four](#5-with-four-players) · 6 [Different internet](#6-over-different-internet-connections) · 7 [Late platforms](#7-the-late-platforms) · 8 [Feedback](#8-collecting-feedback) · 9 [Export](#9-exporting-results) · 10 [Sharing](#10-sharing-results-without-names)

## Three rules

1. **A person can see the game for the first time only once.** So everybody plays alone first. Playing together comes after that.
2. **Say almost nothing.** If you explain, you test your explanation and not the game.
3. **Write down what you saw, not what you hoped.** Empty is better than guessed.

## 1. With my own Android phone

Ten minutes. Do this before you invite anybody.

1. Connect the laptop and the phone to the **same Wi-Fi**.
2. Double-click `START_PLAYER_TESTING.cmd`. If the game build is old, it builds a new one first. If Windows shows a blue warning about an unknown file, compare the name, then **More info**, **Run anyway**.
3. If Windows asks about Node.js, allow **Private networks** only.
4. Your page opens in the browser. In Chrome on the phone, open an **incognito tab**, then scan the code with the camera and copy the address into it, or type it. (Incognito, so that your phone doesn't keep a number that later belongs to a friend.)
5. Press **OK, let me play** and play for two minutes.
6. On the laptop, open **Watch and note**: your number is there and the metres count up. Press **Laughed** once.
7. On the phone, press **I'M DONE**, answer, and press **Send**.
8. On the laptop, open **Results**. Are your number, the time, the metres and your answers there? Then everything works.
9. **Clean up, so that your friends start at P01:** stop the server, then delete the folder `device-testing\results`. It contains only your own try.

### The phone can't open the page

Try these in this order:

1. Is the phone really on the same Wi-Fi, and not on mobile data?
2. **College Wi-Fi often keeps devices apart.** Use the laptop's hotspot: Settings, Network and internet, **Mobile hotspot**. Connect the phone to it, stop the server and start it again, because the address changes. If the phone says "no internet", choose to stay connected.
3. Windows treats new networks as *public* and then blocks the phone. For your own home Wi-Fi or your own hotspot, you can choose **Private network** under Settings, Network and internet, in the properties of that network. Don't do this for the college network.
4. Did you once press Cancel when Windows asked about Node.js? Then look under "Allow an app through Windows Firewall" for Node.js and tick **Private**. Never switch the firewall off.
5. The black window lists other addresses if it found more than one. The wrong one may have been chosen.

## 2. With ten college friends

About 3 hours. Print the **Checklist for watching** (button on your page, or open `OBSERVER_CHECKLIST.html`), one per person.

| When | Who | What |
|---|---|---|
| first 15 minutes | you | start, scan with your own phone, sound check |
| next 100 minutes | 5 friends, one after the other | **Full test**, 15 minutes each, 5 minutes in between |
| next 40 minutes | the other 5, one after the other | **Quick test**, 5 minutes each plus the questions |
| last 45 minutes | the same people in groups | parts 3 to 5 |
| the next day | everybody | part 8 |

About half on their own phones, the rest on laptops. At least one iPhone. Who waits should not watch: otherwise it's no longer their first time.

Everybody gets a number by themselves, P01 to P10. On the laptop, press **A player on this laptop** for each new person, and **I'm somebody else** if it still shows the last number.

**Notes on your own phone:** on your page press **Show the code** under "Notes on your own phone" and scan it. Useful when somebody plays on the laptop. Don't show that code to players.

### The quick test, 5 minutes

*What it tells you: do people understand the game by themselves?*

| Minute | You |
|---|---|
| before | On the first page choose **Quick test, 5 minutes**. |
| 0 | Hand over the phone with the code scanned, or the laptop with **A player on this laptop**. Say only: *"This is a game about carrying a grandma. Think out loud. I can't help you, sorry!"* |
| 0 to 5 | Be silent. Open **Watch and note** and press a button whenever something happens. |
| stuck for a full minute | Help once, in one sentence, and press **I had to help**. |
| after each of the first two falls | Ask: *"Why did she fall?"* Press **Knew why she fell** or **Did not know why she fell**. |
| 5 | Say: *"The five minutes are over. You can stop, or go on if you like."* Then say nothing. Whoever goes on tells you more than any mark. |
| at the end | **I'M DONE**, questions, **Send**. Look away while they answer. |

### The full test, 15 minutes

*What it tells you: does it stay fun, and where does it stop?*

Choose **Full test, 15 minutes**. Everything as in the quick test, but:

- Say at the start: *"You can stop whenever you like."* When somebody stops early, that is a result. Don't talk them out of it.
- **When the run is over, say nothing for 20 seconds.** Do they press RETRY by themselves? This is the most important moment of the test. If you do have to say something, press **I asked them to go on**, and that new run isn't counted as voluntary.
- At 15 minutes: *"Time's up. You can stop, or go on if you like."*
- After the questions, ask one thing: *"When would you have put it away, if I hadn't been here?"* Write the answer as a note.

## 3. With two players

For parts 3 to 5: only people who have already played alone. Choose **Playing together** on your page. All phones and the laptop need internet, because the phones find each other through it.

1. Both scan the code, or press **Go on as P03**, and wait in the menu.
2. One person: **PLAY WITH FRIENDS**, **CREATE ROOM**, **TEAM SIZE** 2, and reads the code aloud. The other types it in. Use the code, not the invite link, because a link can open in a second browser that doesn't know their number.
3. Both **I'M READY**, then **START**. Play 8 minutes on Normal.
4. Watch: do they talk to each other? Who leads? Who catches her?
5. Afterwards both press **I'M DONE** and answer, also the question about playing together.

Then once more with one on a phone and one on a laptop, and swap after 5 minutes. Is one of them clearly worse off?

## 4. With three players

The most important group, because three people probably have a harder time: one corner of the chair is empty. Computer players dropped her 0.98 times per km as two, **1.44 as three** and 0.46 as four. Nobody knows yet whether people feel it.

As in part 3, with **TEAM SIZE** 3 for three people, and 4 for three people and one bot. With the **same people**, 8 minutes each, on Normal:

| Group | First | Then | Last |
|---|---|---|---|
| A | two people | three people | three people and one bot |
| B | three people and one bot | three people | two people |

Two groups in a different order, so that practice doesn't decide the result. Watch during the round with three:

- All stand still for 10 seconds. How far does the chair lean, and to which side? Take a photo of the screen.
- Which corner is empty, and do they notice it?
- Who gets the blame when she falls?
- Afterwards, each alone: *"Which of the rounds was the hardest? Why?"* Don't say "three" yourself.

**Results, By team size** shows drops per km from 500 m on. Below that it stays empty on purpose.

## 5. With four players

As in part 3, with **TEAM SIZE** 4. Two rounds of 8 minutes. Watch:

- Does everybody get into the room, and how long does it take? Note the seconds.
- Is it funnier or just more chaotic? Count the loud laughs in both rounds.
- Does anybody have nothing to do?
- Does the slowest phone stay playable? Look at **By device** afterwards.
- In the second round one guest closes the page. Does a bot take over, and do they go on?

## 6. Over different internet connections

On your page under **Multiplayer checks** there are 14 tests, all NOT TESTED. Press PASS or FAIL only for what you have seen.

Phones in other networks can't reach your laptop. So these tests run on your public website, `https://dont-drop-grandma.vercel.app`. **Nothing is measured there:** use the checklist and a watch. That website connects people through your relay, while your laptop's address connects the phones directly. Always note which one you tested.

| Test | How | Should happen |
|---|---|---|
| Laptop and phone | one each, swap after 5 minutes | nobody is clearly worse off |
| Different Wi-Fi | one at home or on another network, on the phone together | room opens, joining works |
| Wi-Fi and mobile data | one switches Wi-Fi off; note the provider | the same |
| Internet gone for 5 seconds | a guest: flight mode on, count, off | back in the game, or a clear message |
| Internet gone for 30 seconds | the same, then join again with the code | a bot helps after 15 to 20 seconds; joining works |
| The host leaves | closes the page | the others go on after a short pause. On the laptop's own address the room ends with a message |
| A guest leaves | closes the page while carrying | she isn't lost for that reason; a bot takes the handle |
| A bot takes over | play on for 2 minutes | it really helps |

Write down the seconds and the exact words on the screen. "Didn't work" can't be repaired.

## 7. The late platforms

Ten minutes, **only after the person has done everything else**, because it gives the surprises away. The first two-stage bridge never comes before about 760 m, so most beginners won't meet it. The practice page starts right in front of it. It's a developer tool and isn't in your public game.

1. Open the project folder in Explorer, click into the address line at the top, type `powershell` and press Enter. Then type `npm.cmd run dev`.
2. On the laptop open `http://localhost:5173/?obstacle=trampBig`. Press **PLAY SOLO**, then in the small OBSTACLE LAB box **Again, exactly the same**: the team stands right in front of the trampoline. Play about 3 minutes.
3. Do the same with `http://localhost:5173/?obstacle=bridgeTwo`. Leave the other buttons in the box alone, because they change how hard things hit.
4. Nothing is measured here. Write down the first reaction on the trampoline. For the bridge: the seconds from stepping on to stepping off, and the second at which they look away.
5. Ask: *"Too long, too short or right?"* for the bridge, *"Again?"* for the trampoline.
6. Close it with **Ctrl + C**.

Keep these results apart from the normal ones: starting right at an obstacle is a different game.

## 8. Collecting feedback

- **On the phone:** the questions open after **I'M DONE**. Marks from 1 to 10 and a few open questions. Everything can be skipped.
- **On paper:** print the **Paper sheets**. Type the answers in later under **Afterwards**. They are marked as typed in by you.
- **The next day:** send this about 24 hours later, to each person alone:

> Thanks for testing yesterday! Three quick questions, honest answers please. 1) Have you played the grandma game again since then? How often? 2) Did you tell or show anybody? 3) What do you still remember first? Here is the game if you want it: https://dont-drop-grandma.vercel.app

Ask the question before the link, and don't ask anybody to play. Type the answers in under **Afterwards**; `OPEN_TEST_RESULTS.cmd` is enough for that. Somebody who doesn't answer is "no answer", not "no".

## 9. Exporting results

1. Double-click `OPEN_TEST_RESULTS.cmd`.
2. Press the CSV buttons: players, runs, drops, obstacles, teams, notes. They open in Excel with a double-click.
3. The files are called `ddg-test-….csv`. Git ignores that name and the results folder everywhere in this project, so they can't get to GitHub by accident. If you rename a file, move it out of the project.

## 10. Sharing results without names

1. On **Results**, read the written answers and your notes. Did somebody write a name?
2. At the bottom, under **One file to send**, choose *without* or *with* written answers.
3. If there is a name in it, open the file in Notepad and take it out.
4. Send me that one file. Don't upload it to GitHub, and don't send the folder `results`: it also holds times of day and graphics chips.

## What to note

One press is enough. Time, metres and obstacle are added by themselves.

| Button | When |
|---|---|
| Laughed | out loud, not a polite smile |
| Excited | "oh no!", jumping up, leaning in |
| Confused | "what do I do now?", tries keys, asks you |
| Bored or waiting | sighs, looks away, phone, "how long does this take?" |
| Called it unfair | "that wasn't me!", "I couldn't see that" |
| Frustrated | annoyed and not laughing |
| Camera problem | turns the view for a long time, runs the wrong way, something blocks the view |
| I had to help | you explained something |
| Knew / did not know why she fell | compare with the reason on the screen |
| I asked them to go on | you suggested playing on |

Measured by itself: session length, first grab, first 5 metres under their own control, tutorial, first checkpoint, metres, drops with the reason, emergencies and saves, restarts, time and waiting at every obstacle, speed of the device.

## How to judge it

Look at **three things together**: what was measured, what you noted, what they said. One alone is only a hint.

| Question | Measured | Your notes | Their answers | Look closer if |
|---|---|---|---|---|
| Confusing? | 5 m under their own control, first grab | Confused, I had to help | controls | the median for the first 5 m is over 45 s, or you helped 2 of 10 |
| Funny? | – | Laughed | funniest moment, comedy | nobody laughed in the first 3 minutes |
| Too much waiting? | waiting for each obstacle | Bored | where bored | more than 8 s of waiting each time |
| Repetitive? | distance at which they stop | Bored | variety | they stop at the same distance |
| Unfair? | drops per 100 meetings, missed catch | Called it unfair, Did not know why | felt unfair | 2 people name the same obstacle |
| Camera? | – | Camera problem | change | it happens at the same place twice |
| Trampoline exciting? | drops there | Excited, Laughed | enjoyed most | nobody reacts |
| Two-stage bridge too long? | time and longest wait there | Bored at the bridge | where bored | most look away during the ride (about 24 s with computer players) |
| Traffic right? | waiting at roads, hit by a car | Bored, unfair at the road | felt unfair | roads are first in both lists |
| Harder in the right way? | drops per km by distance | Frustrated | difficulty | it jumps at one distance, or is high right at the start |
| Do they want more? | **played again by themselves** | I asked them to go on | play again, recommend | fewer than 4 of 5 |

**Few will get as far as the platforms.** Counted on 1,000 generated routes: the first seesaw comes at about 190 m, the first trampoline at about 330 m, the first moving bridge at about 450 to 500 m. The two-stage bridge never comes before about 760 m, and in half of the routes not before about 1,460 m. If nobody meets an obstacle, its row is missing. That means *not tested*, not *fine*. Part 7 is for exactly that.

### What ten people can tell you, and what not

- They find the big problems: what 2 or 3 people stumble over is real.
- They can't prove small differences. 7.2 or 7.6 for enjoyment is the same.
- Friends are kind. Trust what they **do** more than the marks they give.
- Change nothing during the day. First collect everything, then change **one** thing, then test with new people.

## People, programs and privacy

**People and simulated players are never mixed.** If a program plays, it gets a number with S instead of P, and appears only under **Simulated**, with a striped warning. Its files start with `SIMULATED-`.

**What is stored:** a number, when they played, the kind of device and browser, the graphics chip, how the game went, and what was said. No names, no network addresses, and nothing leaves the laptop by itself. Whoever wants it deleted: **Afterwards, Delete a player**. Delete the whole folder `device-testing\results` when you no longer need it.

**Who can see it:** phones get only the game, the welcome page and the questions. Results, notes and CSV files open only on the laptop itself. So don't leave a player alone with the laptop while your page is open.
