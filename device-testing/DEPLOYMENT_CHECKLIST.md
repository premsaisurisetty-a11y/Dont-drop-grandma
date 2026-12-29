# Deployment checklist

Written 27 December 2026. **Nothing here has been run.** Every step is yours, in this order, one at a time; stop at the first one that doesn't do what it says. Everything stays on the free plans. The reasons are in `docs/RELAY_DEPLOY.md` and `docs/RELAY.md`.

`<sub>` below is your workers.dev name: `premsaisurisetty`.

## Before you start: look, change nothing
- [ ] Cloudflare → **ddg-relay** → Settings → Build: no repository connected. *If one is connected, stop: a push would then deploy the relay.*
- [ ] Cloudflare → **dont-drop-grandma** → Settings → Build: note the root directory, the deploy command, the branch and whether **Enable Preview Builds** is on. Open the latest failed build and read its last lines. Leave everything as it is.
- [ ] Cloudflare → Durable Objects → usage: look back over the past weeks. If any day shows clearly more than 100,000 requests and online play went on, the 20:1 discount applies to the free plan too. If no day does, assume that it doesn't.
- [ ] Vercel → project → Settings → Environment Variables: note which environments `VITE_RELAY_URL` has (Production, Preview, or both).
- [ ] Vercel → project → Settings → Deployment Protection: **Vercel Authentication** with **Standard Protection** is on. It protects previews and leaves the public site open.
- [ ] Vercel → project → Settings → Git: the production branch is `master`.

## 1. GitHub: a branch for checking
After the four commits, when `git rev-parse "HEAD^{tree}"` says `a9b572d72e350bf1b45c6a122f9c570214616c05`:
```powershell
git push origin master:release-check
```
What it sets off: a Vercel **preview** (not the public site); perhaps a Cloudflare preview build of `dont-drop-grandma`, if that box is on, which will probably fail like the others and does not touch the relay.
Until step 4 that preview uses whatever `VITE_RELAY_URL` says for previews, possibly **the live relay**. The new game works with it, but don't test there.
- [ ] The branch is on GitHub; the public site is unchanged.

## 2. GitHub Actions
Pushing `release-check` does not start the tests by itself. GitHub → **Actions** → **CI** → **Run workflow** → branch `release-check`. (Or open a pull request into `master`, but **never press Merge**: it makes a different commit, and it deploys.)
- [ ] "Types, tests and builds" is green: 524 tests, 3 builds (306 before the Endless machines).
- [ ] "Browser tests" is green: 14 suites (13 before the Endless machines). If not: download the artifact and stop.

## 3. A separate staging relay on Cloudflare
```powershell
cd relay
npx.cmd wrangler login
npx.cmd wrangler deployments list --name ddg-relay
npx.cmd wrangler deploy --dry-run --name ddg-relay-staging
npx.cmd wrangler deploy --name ddg-relay-staging
cd ..
```
- [ ] The version ID of the live `ddg-relay` is written down: ______________________ (needed for going back)
- [ ] The deploy command said **ddg-relay-staging**. If it says `ddg-relay`, press Ctrl+C.
- [ ] `https://ddg-relay-staging.<sub>.workers.dev/health` answers `{"ok":true,"version":2}`.
- [ ] `https://ddg-relay.<sub>.workers.dev/health` still answers `{"ok":true}`: the live one is untouched.

It has its own rooms and its own Quick Play list, but shares the account's daily free limits with the live relay.

## 4. A protected Vercel preview that uses the staging relay
1. Vercel → Settings → Environment Variables → add `VITE_RELAY_URL` = `https://ddg-relay-staging.<sub>.workers.dev`, environment **Preview only**, and choose the branch **`release-check`**. A value for one branch overrides the general preview value. Don't touch the Production value.
2. Deployments → the `release-check` one → **Redeploy**. Variables only count for new deployments.
- [ ] Opened in a private window, the preview asks for a Vercel login.
- [ ] Opened by you: F12 → Network → WS → create a room: the address is `ddg-relay-staging…`. **If it says `ddg-relay.` without `-staging`, stop.**
- [ ] Three connections are open, not one: that is relay version 2.

## 5. Real internet multiplayer
For friends without a Vercel account: the preview → **Share** → **Anyone with the link**. A free account has one such link. Everybody opens that link first; the game's own invite link works in the same browser only after that.
| What | Must happen | Result |
|---|---|---|
| Two people, home Wi-Fi and mobile data, 10 minutes | playable, no lasting "waiting for the host" | |
| Three, then four people | everybody moves, chair and Grandma look the same | |
| A guest's phone in flight mode | a bot after 15 to 20 s; the phone says the connection was lost | |
| The host's phone in flight mode | a friend is host after 15 to 20 s | |
| Another app for 5 s, then for 30 s | seat kept; then a bot, and a clear message on return | |
| Wi-Fi to mobile data in mid-game | connection lost, joining again with the code works | |
| One more person at a full table | "That room is already full." | |
| Quick Play while a full game is running | a new room | |
| Android Chrome, iPhone Safari, a laptop | all of the above | |
- [ ] **Usage:** Cloudflare → Durable Objects → usage before and after a game of 10 minutes. The page shows messages *before* any discount, so expect about 20,000 for two players. The free plan allows 100,000 requests a day for the live and the staging relay together. Cloudflare doesn't say whether 20 messages count as one there. In the bad case two people have about 48 minutes a day in all, four people about 27: **keep test days short, because a used-up limit also stops the public site's online play until 5:30 in the morning.**
- [ ] Results saved in `device-testing/results`. Until then: **NOT TESTED**.
- [ ] Sharing set back to "Only people with access".

## 6. The live relay (first)
At a quiet hour: running games lose their connection.
```powershell
cd relay
npx.cmd wrangler deploy
cd ..
```
- [ ] `https://ddg-relay.<sub>.workers.dev/health` answers `"version":2`.
- [ ] A game on the public site, still the old version, works. Vanished players are noticed after about 75 seconds there.
- [ ] A day later: no errors in Metrics, usage as expected.

## 7. The public website (second)
```powershell
git push origin master
```
**This puts the new version online by itself**, whether or not the tests are green. Push once and look before pushing again: the free plan can only go back one deployment.
- [ ] The public site works; F12 shows three connections to `ddg-relay`, without `-staging`.
- [ ] Two people have played a round on it.
- [ ] Afterwards: delete the branch variable in Vercel, the `release-check` branch, and the staging relay (`npx.cmd wrangler delete --name ddg-relay-staging`: read the name twice).

## 8. Going back
| Problem | Do this | Effect |
|---|---|---|
| Website | Vercel → project → Production Deployment → **Instant Rollback** | the old game is back in seconds and works with both relays. New pushes don't go online until you promote a deployment (**Manage**) |
| Relay | `cd relay`, then `npx.cmd wrangler rollback <version ID from step 3> --name ddg-relay` | running games end; both games work with the old relay, with its old faults |
| Both | website first, then the relay | |
| Staging | delete it | nothing live depends on it |
| Code | `git revert <commit>` and push. Never force-push | |

Cloudflare allows the relay rollback because no Durable Object class was added or removed. Versions older than 30 days may be deleted: if the live one is that old, go back by deploying `relay/` from commit `8ec60fd` instead.

## The failing Cloudflare check
**It is not the relay.** What is known:
- GitHub names the failing Worker: `dont-drop-grandma`. The relay is a different Worker, `ddg-relay`, and it answers.
- No check on GitHub belongs to `ddg-relay`; it is deployed by hand with `wrangler deploy`.
- The same command run here as a dry run fails in the project folder, where there is no Worker configuration: it recognises Vite, tries to change `vite.config.ts` and stops.

What is **not** known: its settings and its log, which need your login, and why it was set up. **Leave it connected until you have looked** (first section). It is harmless except for the red mark. If you want it gone, the switch is in Settings → Build of `dont-drop-grandma`; that disconnects only the automatic build.

## Poki
Nothing in this list matters to the Poki version. It always uses Poki's own Netlib, never the relay: built with and without `VITE_RELAY_URL`, the files are identical, and neither the relay's address nor its code is in them. Netlib over the internet: **NOT TESTED**.
