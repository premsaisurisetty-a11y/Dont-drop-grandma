# Network protocol (version 8)

Host-authoritative peer-to-peer over **Poki Netlib** (WebRTC data channels, `@poki/netlib` 0.0.21).
The **lobby leader is the host**: it runs the only real `Simulation`. Everyone else mirrors it.

```
          Poki Netlib signalling (lobbies, codes, leader)
                         │
   HOST (lobby leader) ──┼── runs Simulation @ 60 Hz
      ▲ inputs 30 Hz     │   snapshots 20 Hz ▼   events (reliable) ▼
   CLIENT B           CLIENT C            CLIENT D
```

## Channels
- `reliable`: lobby, control, grabs, game events
- `unreliable`: inputs and snapshots (newer replaces older; stale ones dropped by sequence/timestamp)
- Over **PeerJS** both share one connection: the usual reliable channel, plus `fast`, a second one that never sends anything twice (`negotiated`, `ordered: false`, `maxRetransmits: 0`). If it can't be opened, everything uses the reliable one. Version 3 sent everything over the reliable channel, where one lost packet held up all the snapshots behind it.
- Over the **relay** everything is TCP, so nothing can be sent "and forgotten". Instead there are three connections; `unreliable` messages go over the one with the fewest on their way, at most 30 are on their way, and behind those only the newest waits (`docs/RELAY.md`).

## Messages (`src/multiplayer/NetworkProtocol.ts`, JSON)
| Message | Direction | Channel | Purpose |
|---|---|---|---|
| `HELLO {v}` | client → host | reliable | ask for a slot (version-checked) |
| `WELCOME {slot}` / `REJECT {reason}` | host → client | reliable | slot assignment, or full / wrong version |
| `LOBBY {slots, teamSize, started}` | host → all | reliable | roster + ready states (also mid-game roster changes) |
| `READY {ready}` | client → host | reliable | ready toggle |
| `START {slots}` | host → all | reliable | enter the game |
| `INPUT {seq, mx, mz, b}` | client → host | unreliable | movement + jump/sprint/stabilise bits: a change at once and three times (30 Hz), the same keys 10 times a second |
| `ACT {grab}` | client → host | reliable | grab/release edge (must never be lost) |
| `REQ {retry \| restart}` | client → host | reliable | buttons on the failure/victory screens |
| `SNAP {s}` | host → all | unreliable | world snapshot, 20 Hz (about 370 bytes with two players, 600 with four) |
| `EVT {name, p}` | host → all | reliable | sim events (dialogue, checkpoint, fall, won, cookie, wig, …) so HUD and audio match |
| `TOAST {text}` | host → all | reliable | "Blue Player left — Blue Bot takes over" |

## Client rendering
Clients buffer snapshots and render **100 ms in the past**, interpolating between the two snapshots around that time (`MatchManager.updateClient`). Hazards aren't sent: their pose is a pure function of the shared hazard clock (`mt`). That covers the Endless machines too (below), and the toy truck and balls, whose pace depends on the difficulty since version 6 (a version 5 guest would draw them in the wrong place, so it is refused). Their hits are the event `toy`.

## Failure handling
- **Player leaves mid-game:** their slot becomes a bot immediately; the run continues.
- **A player vanishes without a goodbye** (killed page, dead battery, no signal), over PeerJS: noticed after about 16 s, through the browser's `connectionState` or 15 s without a ping answer. PeerJS itself only watches the older `iceConnectionState`, which can stay `disconnected` for ever. A page that was itself in the background gives everyone a fresh start before judging.
- **Over the relay** the same takes 15 to 17 s: the relay notices, asks ("are you there?", which a hidden tab still answers), and only then gives the seat away. If it was the host, the next player takes over.
- **Turned away** (`REJECT`): the player is sent back to the online screen with the reason.
- **Player joins mid-game (drop-in):** takes the first bot slot.
- **Host leaves:** Netlib picks a new lobby leader. That client becomes host and restarts from the last checkpoint it saw; the old host's slot becomes a bot.
- **A player goes quiet** (stalled connection, hidden tab): after 0.5 s without an `INPUT` the host stops acting on the last keys it saw (`NET.inputTimeoutTicks`), so nobody walks into traffic for ever. Their next input takes over at once.
- **The host goes quiet:** after 1.5 s without a snapshot the guest's badge says "waiting for the host…" (`MatchManager.stalled`).
- **Leaving** closes the connection as well as the room (`transport.disconnect()`): every match makes its own.
- **Different versions:** `HELLO` and `WELCOME` carry `PROTOCOL_VERSION`; a mismatch is refused with a sentence that says to refresh. Raise the number whenever the meaning or shape of a message changes.
- **Messages that make no sense** are ignored, never an error: `decode()` checks every field (finite numbers, list lengths, known phases and difficulties, at most 16 kB) before anything reaches physics, the screen or the save file. A new message or snapshot field needs its line in `isMessage` / `isSnapshot`, or it will be thrown away.
- **Host tab hidden:** a Web Worker keeps the host simulating and sending snapshots (browsers pause `requestAnimationFrame` in background tabs).

## Known limits
- The host can manipulate the game (P2P). Acceptable for co-op with no rankings.
- No client-side prediction yet: your own character shows about 100 ms plus half your ping behind your keys. It's fine at normal pings; revisit after real-network playtests.
- Host migration loses progress since the last checkpoint.
- **PeerJS (the build outside Poki) has no host migration and no quick play:** the room's address is the host's, so when the host leaves the room is over, and players are told so. Netlib (Poki) and the relay do hand over.
- After losing the connection a player joins again with the same code; there is no automatic reconnect. A bot keeps their place meanwhile.

## Testing without the internet
`tests/integration/relay.test.ts` runs the relay's own code against the game's own transport in pretend time; `tests/e2e/relay.py` plays through the relay in Cloudflare's runtime on this machine.
`tests/e2e/peerjs.py` plays the real PeerJS path between pages on one machine, with a stand-in for the public signalling server.

`?net=local` swaps Netlib for `LocalTransport` (BroadcastChannel between tabs on the same machine). `&lag=120&loss=0.1` simulates a bad connection. `tests/e2e/multiplayer.py` drives two windows through the whole flow, and `tests/integration/multiplayer.test.ts` covers the protocol in Node with an in-memory hub (including 20% packet loss).

That test connection follows the same rules as the relay, so that two tabs on one overloaded computer behave like two players online:
- Whoever is silent for 15 s has left (it was 6 s until 1 January 2027: on GitHub a host's tab stood still, its guest took the room over, and both were hosts for good).
- One tab decides for everybody: the first in line who is left.
- Whoever comes back after that is told ("lost connection") and leaves, as when the relay hangs up. Joining again with the same code works.
- Closing a tab is noticed at once.

`tests/integration/localnet.test.ts` lets hosts and guests stand still for 1 to 30 s with 2, 3 and 4 players; `tests/e2e/multiplayer.py` does it with real tabs for 8 and 18 s. None of this touches PeerJS, Netlib or the relay.

## Endless mode fields (added)
- `LOBBY` / `START` carry `course` (`story` | `endless`); the host chooses it in the lobby.
- `SNAP` carries `co` (course), `sd` (seed), `ds` (distance), `ro` (run over), `cc` (cookies collected) and `ck` as a **list of collected cookie ids** (it was a bitmask, which couldn't cover streamed cookies). A client whose course or seed differs from the snapshot switches to it, then streams the same chunks locally.

## Endless machines (version 5)
- **Nothing new is sent to show them.** Hammers, belts and water cannons follow from the seed (`sd`), the chunk number, the difficulty and the hazard clock (`mt`), all of which were in the snapshot already (`src/maps/Machines.ts`). `SNAP` has the same fields as in version 4.
- **Only the host lets them push.** `MachineForces` never runs on a client; guests see the results as positions and grip in the snapshot.
- **Three new events**, all through the usual `EVT`: `bonk` (a hammer brushed or shoved somebody) and `walloped` (it ran into the chair), at most once per hammer and target every 2.4 s; `soaked` (a jet has just caught somebody, −1 = Grandma), once per soaking.
- **`legs` in the player list** (it was `stun`, 0 or 1) can also be 2: stumbling. Same place, same size.
- **Why the number went up:** from the fifth section on, the same seed now builds a different route. An old and a new game in one room would see different obstacles, so they refuse each other with the usual sentence.
- **The relay did not change** and need not be deployed again: it passes game messages through without reading them.

Measured with four carriers, host's snapshots over 8 s: without a machine 458 bytes on average (9.0 KB/s to each guest); in front of a hammer 484 (9.5), a pair 481 (9.4), two-way belts 489 (9.6), timed bursts 477 (9.3). The few bytes come from longer numbers, not from new fields.

| Tested in pretend time and between windows on one machine | Result |
|---|---|
| Host and guests build identical machines; clock difference under 0.25 s; 2, 3 and 4 players | PASS |
| A hit on the host is heard and seen by the guests | PASS |
| The host leaves: the next one carries on with the same machines at the same moment | PASS |
| Real internet, over PeerJS, the relay or Netlib | NOT TESTED |

## More roads in Endless (version 8, 31 December 2026)
- **Why the number went up:** guests get only the seed and build the route themselves. With Traffic B (`GAME_DESIGN.md`, "Traffic") the same seed gives another route. No message changed.
- **Version 7 was never public:** the website is on 6. But test builds with 7 and the older routes exist, and with one number for two routes a guest could walk through cars that are not on the screen.
- **Any change to the generator needs a new number.** `tests/integration/trafficb.test.ts` keeps a fingerprint of three routes next to the number and fails if only one of them changes.
- `tests/integration/trafficb-net.test.ts`: 2, 3 and 4 players have the same sections, platforms and cars (within 12 cm, one sixtieth of a second of driving); 6, 7 and 9 are refused with the usual sentence.
- **The relay did not change** and need not be deployed again.

## Endless platforms (version 7, 29 December 2026)
- **Why the number went up:** from 150 m on the same seed builds another route, and seesaws and bridges have a state of their own. Versions 6 and 7 refuse each other with the usual sentence.
- **`pl`** (optional, in `SNAP`): four numbers for every platform within 30 m of the chair: id, angle or position, phase, time in that phase. Guests blend between two snapshots like everything else. Missing when no platform is near.
- **`fl`** (optional): how long the team has been in the air, for the falling shadow and the pose.
- **`platform`** (event): `tip`, `charge`, `launch`, `land`, `bell`, `depart`, `arrive`, `splash`, `back`. Sent once by the host.
- `isSnapshot` refuses numbers that make no sense (too many, not finite, unknown phase).
- Only the host works out who stands where. A guest's own feet are never simulated.
- **Host leaves in the middle of a ride or a throw:** the next host starts again at the last checkpoint, on dry land, with the platform afresh, as it already does everywhere else. A handover in mid-air isn't attempted: guests don't hold speeds.
- **The relay did not change** and need not be deployed again.

Measured with four carriers over 8 s (`snapshotBytes`): nothing near 458 bytes on average (9.2 KB/s to each guest), a seesaw 515 (10.3), a trampoline 520 (10.4), a bridge 500 (10.0), the most for a double seesaw 539 (10.8).

| Tested in pretend time, in Node | Result |
|---|---|
| 2, 3 and 4 people, and 2 people with 2 bots, over all three families; guests see what the host has | PASS |
| Each of the 12 with 100 ms one way and 5% of messages lost | PASS |
| Joining in the middle of a ride | PASS |
| A guest vanishes in the middle: a bot takes over, the team arrives | PASS |
| The host vanishes in the middle: next host, last checkpoint, across | PASS |
| A drop in the pond: everybody back at the same checkpoint | PASS |
| Real internet, over PeerJS, the relay or Netlib | NOT TESTED |

**Mistake found on the way:** since version 6 guests drew the toy truck and balls at the pace of the traffic instead of their own, up to 1.8 m from where they were on Easy, Normal and Hard. Hits were right (only the host works them out), so it looked like being hit by nothing. Fixed in `Snapshot.ts` (`paceOf`); `machines-net.test.ts` now compares the positions, failed before and passes now.

## Two small repairs for slow devices (30 December 2026)
- **The guest's clock never runs backwards.** When snapshots stopped for a moment, a guest drawing 30 pictures a second or fewer jumped back by up to 0.1 s, several times; at 7 or fewer it could flicker between two places after a restart. Now the clock waits instead (`MatchManager.updateClient`, checked at six speeds in `multiplayer.test.ts`).
- **An invite link takes its place after the first pictures.** It used to join while the game was still loading. The relay gives the place of somebody it hasn't heard for 15 s away, and a very slow machine was still busy: it ended in an empty lobby. `relay.py` failed every time with `--condition contention` and passes now. The relay itself is unchanged.

## Bad connections, measured (`npm run report:net`, 25 December 2026)

A **simulated** network in simulated time (`tests/support/NetSim.ts`): 60 s of carrying, results repeat exactly. **Latency is one way**; what games call ping is double. This is not a test over the internet: that still has to be played (`docs/DEVICE_TESTING.md`).

| Connection | Guest's picture behind the host, middle (worst) | Biggest jump | Freezes |
|---|---|---|---|
| no delay | 116 ms (118) | none | 0 |
| 50 ms one way | 166 ms (168) | none | 0 |
| 100 ms one way | 216 ms (218) | none | 0 |
| 200 ms one way | 316 ms (318) | none | 0 |
| 300 ms one way | 416 ms (418) | none | 0 |
| 50 ms, 1% / 5% / 10% lost | 166 / 166 / 168 ms (180 / 185 / 233) | none | 0 |
| 50 ms + up to 50 / 150 ms jitter | 183 / 225 ms (197 / 273) | none | 0 |
| everything on one ordered channel (as before 27 December 2026), 5% lost | 171 ms (383) | 0.18 m | 2 a minute |
| the same, 10% lost | 189 ms (533) | 0.18 m | 5 a minute |

**Correction (26 December 2026).** The last two rows were too kind: the simulation resends a lost message sooner than browsers do. With Chrome's real WebRTC on one machine and packets dropped on purpose (no added delay), in the real game:

| Packets lost | One reliable channel (version 3): gaps over 200 ms, longest | With the `fast` channel (version 4) |
|---|---|---|
| 1% | 4 a minute, 288 ms | none, 116 ms |
| 5% | 31 a minute, 444 ms | none, 169 ms |
| 10% | 69 a minute, 751 ms | none, 177 ms |

The bare channels, with 50 ms of delay each way, showed the same: 82 gaps a minute at 10% lost, up to 1.15 s, against 1. This is still not a test over the internet.

For the same moment of the run, the guest's chair is within 1 mm of the host's in every case: guests see the same world, later. Chair, carriers, grips, vehicles, checkpoints, cookies, course, Grandma's mood and drop reasons are compared for 2, 3 and 4 players in `tests/integration/network.test.ts`. What a guest feels is their own keys: they act one full round trip plus about 116 ms later, because there is no prediction. Around 200 ms one way that is half a second.

**Bandwidth:** the host sends 8 kB/s with one guest, 22 with two, 36 with three; a guest sends 1.4 kB/s (less since keys that stay the same are said 10 times a second instead of 30). A four-player snapshot is about 600 bytes, of which 74 (12%) are fields that rarely change (seed, course, checkpoint, drops, cookies). Not worth a new format at these sizes.
