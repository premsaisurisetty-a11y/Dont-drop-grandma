# Release checklist

What has to be true before strangers play this. Tick a box only when somebody has **seen** it, and write who, when and on what. Evidence so far: `docs/FINAL_QA_REPORT.md`.

## Before any public link

- [ ] GitHub Actions is green on the commit being released (the last run, on 8ec60fd, was red)
- [x] `npm run verify` passes on the release files (25 Dec 2026, cloud computer without a graphics card)
- [ ] One Android phone, one iPhone and one ordinary Windows laptop have done the 15-minute test in `docs/DEVICE_TESTING.md`
- [ ] The laptop usually runs at 45 FPS or more and the phone at 25 or more, with Graphics on Auto
- [ ] Two people on **different networks** have finished a run together
- [ ] Five people who had never seen the game have played it (`docs/PLAYTEST.md`)
- [ ] No open P0 or P1 in the report

## Before Poki

- [ ] The build runs in the Poki Inspector without warnings, and each SDK call is seen there: loading finished, gameplay start, gameplay stop
- [ ] Decide on breaks. A `commercialBreak()` call has been in the code since before this review; it was not changed or tested against the live SDK
- [ ] Multiplayer on the Poki build works through the real Netlib lobby with two people
- [ ] Name, thumbnail, description and controls text; everything in Credits is right
- [ ] `dist-poki/` is built from the released commit: `npm run build:poki`

## On release day

- [ ] `npm ci && npm run verify` on a clean copy
- [ ] The commit is tagged, and the three build folders are kept somewhere safe
- [ ] Multiplayer: `PROTOCOL_VERSION` in `src/multiplayer/NetworkProtocol.ts` was raised if a message changed since the last release (rc.1 is 3; 4 since the PeerJS fix)
- [ ] Website: the live relay answers `"version":2` at `/health`, put online in the order of `docs/RELAY_DEPLOY.md`, and Durable Objects usage was looked at after a game of known length
- [ ] The host sends `.wasm` as `application/wasm` and does not compress `physics-gz-*.bin` a second time (both work without this, only slower)
- [ ] Open the live address once on a phone and once on a laptop, in a private window, and play for five minutes

## If something goes wrong afterwards

- Put the previous build folder back; saves are compatible in both directions.
- A player's message "The game couldn’t start" says which of the three causes it was: no graphics (WebGL), no WebAssembly, or a download that failed.
