# Testing on real devices

This folder is only for testing. It is not part of the game: the game's files are never changed, and no build contains it.
A small server on your laptop serves the finished build to phones on your own Wi-Fi and adds a button to the copies it sends out: **TEST** for you, **I'M DONE** for players.

**Testing with players, step by step: `PLAYER_TESTS.md`.** This page is about devices.

## 1. Start

**Double-click `START_PLAYER_TESTING.cmd`** in the project folder. It checks Node.js, the packages and the build, builds the game if the build is old, starts the server and opens your page. `OPEN_TEST_RESULTS.cmd` only shows old results. Neither changes the firewall or any other Windows setting.

The same by hand, in Windows PowerShell:

```powershell
cd "D:\Documents\Don't Drop Grandma\dont-drop-grandma"
npm.cmd run build
node device-testing/serve.mjs
```

It prints a QR code for players, the address for testing a device (it ends in `/?test`) and the page for results. Keep the window open.

- **Windows Firewall may ask about Node.js.** Tick **Private networks** only and allow it. Leave the firewall on.
- **Your laptop's own address,** if you want to check it:
  ```powershell
  Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -like "*Wi-Fi*" } | Select-Object InterfaceAlias, IPAddress
  ```
  The phone address is then `http://THAT-ADDRESS:4173/?test`.
- **Wrong network picked?** `node device-testing/serve.mjs --ip 192.168.1.5`
- **Stop:** type **S** and Enter in the launcher's window, or press **Ctrl + C**. If you closed the window and it still runs, this stops only that program:
  ```powershell
  Get-NetTCPConnection -LocalPort 4173 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Get-Process -Id $_ }
  Stop-Process -Id NUMBER     # the Id shown above, after checking that its name is node
  ```

### The phone can't open the page

1. Is the phone on the **same Wi-Fi**, with mobile data and any VPN off? Turn off a VPN on the laptop too.
2. Is that Wi-Fi marked **Private** on the laptop? Settings, Network and internet, Wi-Fi, the network's properties. Do this only for a network you trust, such as home.
3. College and guest Wi-Fi often keep devices apart. Use the laptop's **Mobile hotspot** (Settings, Network and internet), connect the phone to it, then start the server again.
4. Type the address with `http://` in front. Some phones try `https://` by themselves.

## 2. The numbers

Press **TEST** on the left edge, then **Numbers**: FPS now, average FPS, slowest 1%, frame time, draw calls, triangles, graphics quality, network delay, memory, and which graphics card draws the picture. *Show numbers while playing* keeps them small under the TEST button.

- Averages count only real play: no menus, no pauses.
- iPhones and Firefox do not tell pages how much memory they use.
- **Drawn by** must name a real graphics chip. If it says "NO graphics card", those FPS do not count.

Without this kit, **F3** or `?debug` still shows the game's own small overlay (FPS, slowest frame, ping).

## 3. One device, 15 minutes

Do this on: Android Chrome, iPhone Safari, Windows Chrome, Windows Edge, and a laptop with integrated graphics (the laptop can be the same as one of the Windows ones).

1. Open the address that ends in **`/?test`** in a **private window**, so it is a real first visit. Sound on, battery saver off.
2. **TEST**, **Test session**, type the device's model and year, then **This device, 15 minutes**.
3. Read a step, press **Back to the game**, do it, open **TEST** again and answer. The speed of each step is measured for you.
   Steps: loading, tutorial, moving, grabbing, jumping, emergency catch, Story, Endless, heavy traffic, graphics levels, sound, turning or resizing, away and back, on battery (laptops), starting again.
4. At the end: **Send to the laptop**. Results appear on `http://localhost:4173/device-testing/` and in `device-testing/results`.

| | Goal | Tell me if |
|---|---|---|
| Mid-range laptop, Auto | 60 FPS | usually below 45 |
| Mid-range phone, Auto | 30 FPS | usually below 25 |
| 15 minutes of play | no slower at the end | it slows down or gets hot |

Private windows forget everything when closed, so do the last step ("Starting again") with *reload*, not by closing the window.

## 4. Two players

**First on the same Wi-Fi:** both open the address that ends in `/?test`, then **Test session**, **Two players, same Wi-Fi**. The game introduces the two players through the free public PeerJS server, so both need internet.

**Then on two different networks.** The Wi-Fi address can't work here, so both players need a website. *Nothing has been put online for this; it needs your go-ahead first.*

Your public site sends online games through **your relay** (`ddg-relay`, a Vercel setting called `VITE_RELAY_URL`). A plain local build has no such setting and connects players directly, through PeerJS. They behave differently, so say which one you tested: the panel shows it as *transport* (`ws` = relay, `peerjs` = direct).

*The plan, free of charge, using a protected preview of your existing Vercel project. Your public site is not touched:*

1. In Vercel, open the project, then **Deployment Protection**: check that **Vercel Authentication** is on for previews (Standard Protection).
2. Make a test copy with the panel that uses the **staging relay** (step 3 of `DEPLOYMENT_CHECKLIST.md` comes first), and upload it as a **preview**: never with `--prod`, and never as a new project (Vercel makes a new project's first upload public):
   ```powershell
   $env:VITE_RELAY_URL = "https://ddg-relay-staging.premsaisurisetty.workers.dev"
   npm.cmd run build
   Remove-Item Env:VITE_RELAY_URL
   node device-testing/serve.mjs --export "$env:TEMP\ddg-private-test"
   npx.cmd vercel deploy "$env:TEMP\ddg-private-test" --prebuilt --project dont-drop-grandma --environment=preview
   ```
   Leave out the first and third line to test the direct connection instead.
3. In Vercel: **Deployments**, that preview, **Share**, **Anyone with the link**. A free account has one such link at a time. Copy it.
4. **Both** players open that link first. Only then create the room, and join by link or code. (The game's own invite link leaves the access part out, so on its own it ends at Vercel's login.)
5. Afterwards set **Share** back to **Only people with access**, delete the preview, and run `npm.cmd run build` again.

These upload commands follow Vercel's documentation and have not been run.

**The test itself, about 20 minutes.** Player 1 on home Wi-Fi with the laptop, player 2 on **mobile data with Wi-Fi off**, talking on a phone call. Both open **TEST**, **Test session**, **Two players, different networks**, and answer every step: making a room, invite link, joining by code, moving together, own keys, chair, traffic, catching together, another app, player 2 disappears, coming back, player 1 leaves, clean start. Then **Share the results**, both of you.

Note in particular:

- **Can't connect at all?** Write down the exact message and the mobile provider. With direct connections (`peerjs`), some mobile networks do not let players through. That is a result, not your mistake: try the relay build then.
- **Pauses in the connection** (in Numbers): how many, and the longest.
- **Player 2 disappears / player 1 leaves:** if the player loses signal without closing the page, a bot takes over (or a friend becomes host) after 15 to 20 seconds with the new relay. The live relay of 27 December is still the old one and does not notice.
- Then swap: player 1 on mobile data.

## 5. Players

See `PLAYER_TESTS.md`. In short: players scan the code, get a number (P01, P02 …), play, press **I'M DONE** and answer. You take notes, and everything lands on `http://localhost:4173/device-testing/`.

| File | What it is |
|---|---|
| `player.js` | measures a player's game, on their device |
| `join.html`, `feedback.html` | the welcome and the questions |
| `notes.html`, `dashboard.html`, `paper.html` | your notes, the results, the paper sheets |
| `results.mjs`, `results.test.mjs` | all the arithmetic, and its tests: `node --test device-testing/results.test.mjs` |
| `launch.mjs`, `build-check.mjs` | what the two `.cmd` files run |
| `OBSERVER_CHECKLIST.html` | one page to print for the person watching |
| `network-tests.mjs` | the 14 multiplayer checks |
| `results/` | what was collected. Git ignores it |

## What to send back

The `device-testing/results` folder, plus a photo or screen recording of anything strange. Nothing counts as tested until it is in there.
