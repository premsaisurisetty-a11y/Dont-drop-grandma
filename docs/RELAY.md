# The relay: what was wrong, what changed, what it costs

`relay/` is the Cloudflare Worker that the public website plays through (`VITE_RELAY_URL`). Written 26 December 2026.
Everything measured here was measured on **one machine with an emulated network**, never on the live relay and never over the internet.

## 1. Why it failed (written before any fix)

### A player who vanishes is never noticed
- The relay learns that somebody left in three ways only: `leave`, `webSocketClose`, `webSocketError` (`relay/src/index.ts`). A phone that loses signal sends none of them: no packet arrives at all, and to TCP silence is normal.
- Nothing keeps time. The game pings every 2 s and the relay answers, but the relay never notes *when it last heard* from anyone, and the game never notes that answers have stopped.
- The operating system does give up in the end, but only on data it is trying to send. On Linux that is about 15 minutes (`tcp_retries2`), and for a silent player nobody sends anything to, never. Cloudflare does not document its own values.
- The seat stays taken in two places: in the relay (four connections at most) and at the table (the host still lists a human), so nobody can take it over.

### A host who vanishes is never noticed
- Same cause, worse result. The relay names a new host only when the old one's connection closes. The guests' own connections are healthy, their pings are answered, so nothing tells them. After 1.5 s the badge says "waiting for the host…" and it stays like that.

### The picture freezes when packets are lost
- One WebSocket is one TCP connection, and TCP delivers strictly in order. When one packet is lost, every later snapshot waits in the receiver's kernel until the lost one has been sent again. That takes at least one round trip, plus the wait until the next packet reveals the gap; if the repeat is lost too, the wait doubles.
- There are two such connections in a row: host → relay and relay → guest. Either can stall.
- Snapshots and key presses, which are worthless once a newer one exists, travel in the same queue as events that must arrive.
- `sendUnreliable()` was the same as `sendReliable()`: nothing was ever skipped. During an interruption the sender kept adding 20 snapshots a second to the queue, and all of them had to be delivered afterwards, oldest first, before the picture was up to date.

### Why direct connections behaved better
| | Direct (PeerJS, protocol 4) | Relay |
|---|---|---|
| Carries | UDP (WebRTC data channels) | TCP, twice |
| Lost snapshot | never sent again, the next one is used | holds up everything behind it |
| Vanished player | 15 s without an answer = gone | nobody counts |
| Path | player ↔ player | player → Cloudflare → player |

### Found on the way
- **Quick Play leads to full tables.** The relay lists every room with fewer than four *connections*. A two-seat game with two people is full, but listed, so everyone who presses Quick Play is sent there and turned away, again and again, while that game lasts.
- `RoomDO.roomCode` lives in memory only. If Cloudflare restarts the object, the room can no longer be taken off the Quick Play list when it empties.
- `webSocketClose` does not answer the closing handshake, which Cloudflare's documentation asks for at this compatibility date.
- A broken connection could be reported twice (`error`, then `close`).

### A correction to my own earlier figures
On the morning of 26 December I reported 19 / 51 / 80 freezes a minute for the relay at 1 / 5 / 10% loss. **Those were too high.** The test proxy I had put between browser and relay left Nagle's algorithm on, which holds back small packets until earlier ones are confirmed. The same test on the same day: 49 a minute at 5% with it on, 1.3 with it off. The numbers below come from a new set-up without that proxy.

## 2. What changed

**Noticing who has gone.** The relay keeps the time of the last message from each player and looks around every 2 seconds.
- 9 s of silence: it asks "are you there?". The game answers from the message itself, so a hidden tab with stopped timers still answers.
- 15 s of silence and no answer: gone. The connection is closed, the seat is free, the others are told once, and the next player becomes host if it was the host.
- Shorter hiccups cost nobody their seat. The game says "waiting for the host…" after 1.5 s, as before.
- The game does the same the other way round: 15 s without any answer from the relay means its own connection is dead, and the player is told. A page that was itself asleep starts counting afresh.
- Games from before this version can't be asked. They get 75 s, because a hidden tab may ping only once a minute.
- No storage, no alarms: one timer while somebody is in the room. An empty room costs nothing.

**Keeping the picture moving.** Snapshots and key presses only; everything that must arrive still goes over the main connection, in order, always.
- Each player has three connections instead of one. Every snapshot goes over the one with the fewest unconfirmed messages, so a line held up by a lost packet is left alone until it moves again.
- At most 30 (1.5 s) are on their way to anybody. Behind them only the newest one waits; older ones are replaced.
- Keys that haven't changed are sent 10 times a second instead of 30. A change goes at once and is sent three times. The host acts on the last keys it heard, so the game itself does not notice.
- Not changed: physics, 20 snapshots a second, 100 ms of interpolation. Longer interpolation was not needed.

**Also repaired:** Quick Play no longer sends people to full tables. Cloudflare restarting a room no longer loses its name. The closing handshake is answered. A broken connection is reported once. A fifth player at a table of four now reads "That room is already full." instead of "Something went wrong". An invite link opened on a slow phone no longer gives up because the phone was busy: the 12-second limit for connecting counts only time in which the page was running (found because one of five repeated runs failed on a busy machine).

**Not done, on purpose:** no compression or binary format (messages are 60 to 600 bytes and cost is counted per message, not per byte); no skipping of snapshots in quiet moments (the guest's "waiting for the host" depends on them).

## 3. Before and after

The real game in real Chrome browsers, one per emulated network, with a local copy of the relay in Cloudflare's own runtime (`workerd`). Five windows of 45 seconds each, two players.

**How the network is emulated.** Real IP packets pass through a small router program. Each player has one access line; a packet from player to player crosses two of them, over the relay or directly alike. **Latency is one way, player to player; a round trip is double.** **Loss** is the chance that a packet is dropped on *each* line it crosses, at random and independently: at 5%, about 10% are lost between two players. Real networks also lose packets in bursts, which hit all three connections at once; for that see "no signal for 3 and 8 seconds".

Gaps of more than 200 ms without a new snapshot, per minute (longest):

| Condition | Relay before | **Relay now** | Direct (PeerJS) |
|---|---|---|---|
| 50 ms, no loss | 0 (68 ms) | **0 (68 ms)** | 0 (68 ms) |
| 50 ms, 1% loss | 0.3 (251 ms) | **0 (152 ms)** | 0 (151 ms) |
| 50 ms, 5% loss | 10.4 (493 ms) | **0.3 (300 ms)** | 0.5 (202 ms) |
| 50 ms, 10% loss | 31.7 (1756 ms) | **7.2 (337 ms)** | 6.1 (1001 ms) |
| 200 ms, 5% loss | 72.8 (789 ms) | **10.7 (400 ms)** | 75.5 (1081 ms) |
| 100 / 200 / 300 ms, no loss | 0 | **0** | 0 |
| 50 ms + up to 100 ms jitter | 0 (126 ms) | **0 (140 ms)** | 0 (138 ms) |

The picture on the guest's screen standing still for more than 100 ms, per minute (longest):

| | Relay before | **Relay now** | Direct |
|---|---|---|---|
| 50 ms, 5% loss | 2.4 (268 ms) | **0.3 (116 ms)** | 0 |
| 50 ms, 10% loss | 12.0 (1650 ms) | **0.3 (133 ms)** | 3.2 (917 ms) |
| 200 ms, 5% loss | 38.9 (549 ms) | **2.4 (183 ms)** | 55.7 (867 ms) |

Typical / slowest 5%, in ms (mean of the five windows):

| | Relay before | **Relay now** | Direct |
|---|---|---|---|
| Snapshot age on arrival: 50 ms, no loss | 52 / 53 | **52 / 54** | 52 / 54 |
| … 50 ms, 10% loss | 66 / 332 | **52 / 103** | 52 / 74 |
| … 200 ms, 5% loss | 283 / 603 | **203 / 250** | 261 / 1198 |
| Key press to host: 50 ms, no loss | 52 / 53 | **52 / 54** | 53 / 55 |
| … 50 ms, 10% loss | 107 / 406 | **53 / 129** | 53 / 86 |
| … 200 ms, 5% loss | 303 / 685 | **204 / 271** | 203 / 237 |

What a guest sees is 100 ms older than that (interpolation) plus up to a frame.

| No loss, two players, with all headers | Relay before | **Relay now** | Direct |
|---|---|---|---|
| Host sends / receives | 10.7 / 4.5 kB/s | **12.1 / 3.3 kB/s** | 10.2 / 3.2 kB/s |
| Guest sends / receives | 4.6 / 11.0 kB/s | **3.8 / 11.4 kB/s** | 3.3 / 10.2 kB/s |
| Messages into the relay | 51 a second | **34 a second** | – |

Somebody goes (five times each, 50 ms, 5 ms jitter, 1% loss):

| | Relay before | **Relay now** | Direct |
|---|---|---|---|
| Guest loses signal: bot takes over | not within 40 s (0 of 5) | **15.1 to 16.5 s** | 15.2 to 16.5 s |
| Host loses signal | not within 40 s (0 of 5) | **friend is host after 15.2 to 16.8 s** | guests told after 15.2 to 16.8 s |
| Page suspended for good (phone in a pocket) | not tried | **bot after 15.4 to 16.4 s; told on return** | not tried |
| Page suspended for 7 s | not tried | **keeps the seat, catches up (5 of 5)** | not tried |
| No signal for 3 s: picture up to date again after | 1.6 to 2.0 s | **1.2 to 1.6 s** | 0.8 to 1.1 s |
| No signal for 8 s | 1.2 to 1.8 s | **0.7 to 1.1 s** | 0.9 to 1.4 s |
| Page closed: guest / host | 0.2 s / 0.2 s | **0.1 s / 0.2 s** | 0.1 s / 0.1 s |
| 20 rooms opened and closed | no problem | **no problem** | no problem |

2, 3 and 4 players carried together in every system. The game's memory stayed between 21 and 48 MB in all of them, going up and down without a trend.

### What it can't do
- It is still TCP. **Freezes under heavy loss are rarer and shorter, not gone**: 7 a minute at 10%.
- When the signal is gone altogether, so are all three connections. Nothing helps against that.
- A friend who switches from Wi-Fi to mobile data loses the connection and must join again with the code. Coming back by itself would be the next improvement.
- A phone that shows another app for more than about 15 seconds loses its seat to a bot, and the player is told on return. Direct connections do the same.
- Nothing limits how often a stranger may open rooms or send messages. On the free plan somebody could use up the daily allowance.
- Rooms made with "Create room" are also offered to strangers by Quick Play, as before. Whether that is wanted is a decision, not a defect.
- **Direct connections do badly on long, lossy lines** (200 ms and 5%: pictures up to 1.9 s old), because WebRTC slows down and up to 16 kB of snapshots pile up in the browser. The public site doesn't use them. Not changed here.
- Direct connections also still count a busy page as waiting time (12 and 20 seconds). Same remedy, not applied here.

## 4. Which versions work together

Played with three real browsers and local relays. "Published" is commit `8ec60fd`.

| Game | Relay | Plays | Vanished guest | Page closed by the host |
|---|---|---|---|---|
| Published | old | yes | never noticed (checked for 40 s) | next player takes over |
| Published | **new** | yes | bot after 75 s | next player takes over |
| **New** | old | yes, over one connection | never noticed (checked for 40 s) | next player takes over |
| **New** | **new** | yes, over three | bot after 17 s | next player takes over |

How they know: the game adds `v=2` when it connects, and the new relay answers with `v: 2`. Without that answer the game uses only what the old relay knows.

**A published and a new game in the same room** can't play together (protocol 3 and 4, since the PeerJS change of the same day). The new one says "You and the host have different versions of the game. Refresh the page and try again." The published one shows the same sentence but covers it a few seconds later with "Joining the room…"; that is in the published code. It only concerns pages that were open during the update.

## 5. Cost and capacity

### Rules, from Cloudflare's documentation (read 26 December 2026)
- Free: 100,000 Durable Object requests and 13,000 GB-s a day, reset at 00:00 UTC (5:30 in India). Beyond that, operations can fail: **online games would stop until then**.
- Paid: 5 dollars a month, with 1 million requests and 400,000 GB-s included; then 0.15 dollars per million requests and 12.50 per million GB-s.
- 20 incoming messages count as one request; outgoing ones are free. A room counts as 128 MB for as long as it is open.
- One room is one object with a soft limit of 1,000 requests a second. A full table sends about 62 messages a second. Rooms are separate objects, so many can run at once; the Quick Play list is one object for all, used only when people come and go.

**Open question that matters:** the page gives the 20:1 discount as a note on the *paid* plan and does not say whether the free daily limit counts the same way. Other people write that it does; Cloudflare's page does not. Both are in the table. The dashboard can't settle it directly, because it always shows the number *before* the discount. It can indirectly: if any past day shows clearly more than 100,000 Durable Object requests and online play went on, the discount applies to the free plan. Until that is known, plan with the smaller number.

### Estimates, not measurements
Per second and room: 20 snapshots, 13 key messages per guest (measured, with keys changing every 0.7 s), half a ping per player, one event. Everybody plays all the time. Prices without tax.

| Players at once | Messages in | Free plan lasts, with 20:1 | Free plan lasts, if every message counts | Paid, 4 h a day | Paid, round the clock |
|---|---|---|---|---|---|
| 10, two a table | 175 /s | 3.2 h a day | 10 min a day | 5.45 $ a month | 33 $ |
| 50, two a table | 875 /s | 38 min | 2 min | 20 $ | 122 $ |
| 100, two a table | 1,750 /s | 19 min | 1 min | 48 $ | 251 $ |
| 500, two a table | 8,750 /s | 4 min | seconds | 208 $ | 1,212 $ |
| 10, four a table | 155 /s | 3.6 h | 11 min | 5.45 $ | 21 $ |
| 50, four a table | 775 /s | 43 min | 2 min | 20 $ | 70 $ |
| 100, four a table | 1,550 /s | 22 min | 1 min | 22 $ | 135 $ |
| 500, four a table | 7,750 /s | 4 min | seconds | 118 $ | 681 $ |

For comparison, the relay before: 10 players at tables of two, 260 messages a second, 2.1 hours a day.

**What this means:** the free plan is enough for trying the game with friends, not for a public launch. Nothing paid was switched on.

### Measured: one local relay process, pretend players
Two cores shared with the players themselves. This says that the code is not the bottleneck; it says nothing about Cloudflare's network.

| Players (tables of two) | Messages in | Time through the relay: median / 95% / worst | Lost connections |
|---|---|---|---|
| 10 | 170 /s | 1 / 1 / 8 ms | 0 |
| 50 | 852 /s | 1 / 1 / 9 ms | 0 |
| 100 | 1,702 /s | 1 / 2 / 17 ms | 0 |
| 500 | 8,472 /s | 5 / 23 / 77 ms | 0 |

Memory of the local process grew with the number of rooms and did not go back within the test: after eight waves of 50 rooms, 416 MB with the new relay and 320 MB with the old, both growing more slowly with every wave (the last one added 4 and 6 MB). No room kept a player or a connection (`tests/integration/relay.test.ts`, "opened and closed fifty times"). On Cloudflare each room is unloaded on its own; that part is not measured.

## 6. The failing Cloudflare check ("Workers Builds: dont-drop-grandma")
The log needs a login and was **not** seen. Doing the same here as a dry run (`wrangler deploy --dry-run` in the project folder, wrangler 4.177) fails like this: there is no Worker configuration in the project folder, so the tool recognises a Vite website, wants to change `vite.config.ts` by itself, and stops with *"could not find a valid plugins array"*. That is very probably the reason. It has nothing to do with the relay, and Vercel already hosts the site. Look at its settings and log before deciding whether to disconnect it (`docs/RELAY_DEPLOY.md`, step 0).

## 7. How it is tested
- `tests/integration/relay.test.ts` (27 tests): the relay's own code and the game's own transport in pretend time: vanished guests and hosts, hiccups, hidden tabs, held-up lines, full queues, restarts, old and new together, whole games with 2, 3 and 4 players. Each repair was switched off once to see a test fail.
- `tests/e2e/relay.py` (the 13th browser suite): the website build and the real relay in Cloudflare's runtime on one machine. The first run installs `relay/node_modules`.
- The tables above come from a laboratory outside this repository (network namespaces and a small router program), because it needs administrator rights on Linux.
- **Not tested:** Cloudflare itself, the internet, real phones, Safari and Firefox over the relay.
