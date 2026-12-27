# Testing on real devices

Everything automated so far ran on a computer in the cloud, drawing without a graphics card, with **simulated** phones. Nobody has yet written down what happens on a real phone or laptop. This page is that missing half. It takes about 15 minutes per device, and needs no tools.

**Do at least:** one Android phone (Chrome), one iPhone (Safari), one ordinary Windows laptop (Chrome and Edge). A cheap or old phone tells us more than a new one.

## Getting the game onto a device

1. On the computer with the project, in the project folder: `npm run build`, then `npx vite preview --host`. It prints an address such as `http://192.168.1.5:4173`.
2. On a phone **on the same Wi-Fi**, open that address. (Windows may ask to allow Node through the firewall: allow it for private networks.)
3. For the frame rate, add `?debug` to the end of the address. A small panel in the corner shows FPS. On a laptop you can press **F3** instead.

## The 15-minute test

Turn the sound on. Use the phone the way you normally would. Write **yes**, **no** or a number.

| # | Do this | Write down |
|---|---|---|
| 1 | Open the page on a first visit | Seconds until you can press PLAY |
| 2 | Press PLAY and follow the tutorial | Could you do it without help? |
| 3 | Walk, turn the view, grab, run, jump and hold STEADY | Did every button do what it says, each time? |
| 4 | Walk **and** turn the view **and** hold STEADY at the same time (three fingers) | Did it work? |
| 5 | Play Endless for 3 minutes | FPS: usual, and the lowest you saw |
| 6 | Play Story to the first road | FPS: usual, and the lowest you saw |
| 7 | Settings → Graphics: Low, Medium, High, then Auto | FPS on each. Does Auto settle within 20 seconds and stay? |
| 8 | Turn the phone sideways and back while playing | Does everything still fit? Anything under the notch or the home bar? |
| 9 | Swipe, pinch and double-tap anywhere | Did the page ever scroll, bounce or zoom? |
| 10 | While walking, go to the home screen, wait 10 seconds, come back | Paused? Does the sound come back? Is anyone still walking by themselves? |
| 11 | Lock the phone while playing, unlock it | Same questions |
| 12 | Get somebody to ring you while playing | Same questions |
| 13 | Close the page and open it again | Are your settings and best distance still there? |
| 14 | Play for 15 minutes without stopping | Does it get slower? Does the phone get hot? Battery at the start and end |
| 15 | Drop Grandma on purpose | Does the reason on the screen match what happened? |

iPhone only: does sound work with the silent switch off, and does the page survive the address bar sliding away?
Windows only: change the window size, press F11 for full screen, and play once with the laptop unplugged.

## Two players

Do this twice: once on the same Wi-Fi, and once with **one person on mobile data**. The second is the one that has never been done.
The address above only works inside your own Wi-Fi, so for the second round the game has to be on a website both can open (ask before putting it anywhere).

1. One creates a room, the other opens the invite link or types the code. Write down how long it took, and any message word for word.
2. Carry her 200 m together. Does the guest see the same traffic, chair and Grandma as the host? How late do the guest's own keys feel: fine, noticeable, or annoying? Note the ms figure in the corner.
3. The guest switches to another app for 5 seconds and comes back.
4. The guest closes the page. Does a bot take over? Join again with the same code.
5. The host closes the page. What does the guest see?
6. If you can: three and four players.

## What to send back

Copy this once per device:

```
Device and year:                    Browser and version:
1 seconds to PLAY:      2 tutorial:      3 buttons:      4 three fingers:
5 Endless FPS usual/lowest:         6 Story FPS usual/lowest:
7 Low/Medium/High/Auto FPS:         Auto settles:
8 turning:    9 scroll or zoom:    10 home screen:    11 lock:    12 call:
13 saved:     14 after 15 min (slower / hot / battery):     15 reason right:
Two players (same Wi-Fi / different networks):
Anything odd, in your own words:
```

A photo or screen recording of anything strange is worth more than a description.

## What we are hoping for

| | Goal | If it isn't reached |
|---|---|---|
| Mid-range laptop | 60 FPS on Auto | P1 if usually below 45 |
| Mid-range phone | 30 FPS or more on Auto | P1 if usually below 25 |
| Anything | no slowing down over 15 minutes | P1 |
| Anything | no button stuck, no page moving under your thumbs | P1 |

These are goals, not results. Results go into `docs/PERFORMANCE.md` with the name of the device.
