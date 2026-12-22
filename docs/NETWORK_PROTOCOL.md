# Network protocol (v1)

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

## Messages (`src/multiplayer/NetworkProtocol.ts`, JSON)
| Message | Direction | Channel | Purpose |
|---|---|---|---|
| `HELLO {v}` | client → host | reliable | ask for a slot (version-checked) |
| `WELCOME {slot}` / `REJECT {reason}` | host → client | reliable | slot assignment, or full / wrong version |
| `LOBBY {slots, teamSize, started}` | host → all | reliable | roster + ready states (also mid-game roster changes) |
| `READY {ready}` | client → host | reliable | ready toggle |
| `START {slots}` | host → all | reliable | enter the game |
| `INPUT {seq, mx, mz, b}` | client → host | unreliable | movement + jump/sprint/stabilise bits, 30 Hz |
| `ACT {grab}` | client → host | reliable | grab/release edge (must never be lost) |
| `REQ {retry \| restart}` | client → host | reliable | buttons on the failure/victory screens |
| `SNAP {s}` | host → all | unreliable | world snapshot, 20 Hz (~350 bytes ≈ 7 KB/s per client) |
| `EVT {name, p}` | host → all | reliable | sim events (dialogue, checkpoint, fall, won, cookie, wig, …) so HUD and audio match |
| `TOAST {text}` | host → all | reliable | "Blue Player left — Blue Bot takes over" |

## Client rendering
Clients buffer snapshots and render **100 ms in the past**, interpolating between the two snapshots around that time (`MatchManager.updateClient`). Hazards aren't sent: their pose is a pure function of the shared hazard clock (`mt`).

## Failure handling
- **Player leaves mid-game:** their slot becomes a bot immediately; the run continues.
- **Player joins mid-game (drop-in):** takes the first bot slot.
- **Host leaves:** Netlib picks a new lobby leader. That client becomes host and restarts from the last checkpoint it saw; the old host's slot becomes a bot.
- **Host tab hidden:** a Web Worker keeps the host simulating and sending snapshots (browsers pause `requestAnimationFrame` in background tabs).

## Known limits
- The host can manipulate the game (P2P). Acceptable for co-op with no rankings.
- No client-side prediction yet: your own character shows about 100 ms plus half your ping behind your keys. It's fine at normal pings; revisit after real-network playtests.
- Host migration loses progress since the last checkpoint.

## Testing without the internet
`?net=local` swaps Netlib for `LocalTransport` (BroadcastChannel between tabs on the same machine). `&lag=120&loss=0.1` simulates a bad connection. `tests/e2e/multiplayer.py` drives two windows through the whole flow, and `tests/integration/multiplayer.test.ts` covers the protocol in Node with an in-memory hub (including 20% packet loss).

## Endless mode fields (added)
- `LOBBY` / `START` carry `course` (`story` | `endless`); the host chooses it in the lobby.
- `SNAP` carries `co` (course), `sd` (seed), `ds` (distance), `ro` (run over), `cc` (cookies collected) and `ck` as a **list of collected cookie ids** (it was a bitmask, which couldn't cover streamed cookies). A client whose course or seed differs from the snapshot switches to it, then streams the same chunks locally.
