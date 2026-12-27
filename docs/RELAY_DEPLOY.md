# Putting relay version 2 online, safely

Nothing here has been run. Every step is yours, one at a time, with your own logins. All four combinations of old and new game and relay work together (`docs/RELAY.md`, section 4), so at no point does the public game have to be switched off.

## What deploys what (checked 26 December 2026)
| Trigger | What happens | How sure |
|---|---|---|
| Push to `master` | Vercel builds and puts it on the **public site**, even when the GitHub tests are red | seen on `8ec60fd` |
| Push to any other branch | Vercel makes a preview, **if** previews are on. The preview uses the *Preview* value of `VITE_RELAY_URL`, which may be **the live relay** or missing (then it connects directly) | Vercel's documentation; your settings were not visible to me: **check step 0** |
| Any push | GitHub runs the tests only for `master` and pull requests. It deploys nothing | `.github/workflows/ci.yml` |
| Push to `master` | Cloudflare tries to build a Worker called `dont-drop-grandma` and fails. **Not the relay** (`ddg-relay`) | check results on GitHub |
| Push to any other branch | Cloudflare may run a preview build of `dont-drop-grandma`, if switched on | your settings were not visible to me: **check step 0** |
| The relay itself | only `wrangler deploy`, by hand, as far as can be seen: no check on GitHub belongs to `ddg-relay` | inferred: **check step 0** |

## Step 0. Look before anything else
1. Cloudflare → Workers & Pages → **ddg-relay** → Settings → Build: it should say no repository is connected. If one is, stop: a push would deploy the relay.
2. Cloudflare → **dont-drop-grandma** → Settings → Build: look at what it is set up to do and at the log of the last failed build. Vercel hosts the site, so it is probably not needed, but leave it connected until you know what it was for.
3. Cloudflare → ddg-relay → Metrics, and Durable Objects → usage: note requests per day (shown before any discount). See section 5 of `docs/RELAY.md`.
4. Vercel → project → Settings → **Environment Variables**: which environments does `VITE_RELAY_URL` have? Settings → **Deployment Protection**: Vercel Authentication should be on for previews.

## Step 1. Back up the relay that is live now
```powershell
cd relay
npx.cmd wrangler login
npx.cmd wrangler deployments list --name ddg-relay
npx.cmd wrangler versions list --name ddg-relay
```
Write down the **version ID** that is live: it is what you roll back to. The source of the old relay is `relay/` in commit `8ec60fd` (I can't see whether that is exactly what is live; the date in the list tells).

## Step 2. A separate staging relay
```powershell
npx.cmd wrangler deploy --dry-run --name ddg-relay-staging
npx.cmd wrangler deploy --name ddg-relay-staging
```
`--name` makes a second Worker with its own rooms and its own Quick Play list; `ddg-relay` is not touched. It does share the account's daily free limits. Open `https://ddg-relay-staging.<your subdomain>.workers.dev/health`: it must answer `{"ok":true,"version":2}`.

## Step 3. A protected preview of the game that uses it
Not by pushing a branch, but from your PC, so it is certain which relay it uses:
```powershell
cd ..
$env:VITE_RELAY_URL = "https://ddg-relay-staging.<your subdomain>.workers.dev"
npm.cmd run build
Remove-Item Env:VITE_RELAY_URL
Select-String -Path dist/assets/*.js -Pattern "ddg-relay[a-z-]*" -AllMatches | ForEach-Object { $_.Matches.Value } | Sort-Object -Unique
```
The last line must print `ddg-relay-staging` and nothing else. Then upload it as a preview with the device-testing kit (`device-testing/README.md`, section 4), **without** its first and third line and never with `--prod`.

## Step 4. Play over the real internet
Two people on two networks (home Wi-Fi and mobile data), then three or four. Section 4 of the kit's README has the steps. What must happen: flight mode on a phone → a bot after 15 to 20 seconds; the host's flight mode → a friend becomes host after 15 to 20 seconds; the panel's *Pauses in the connection* stays low. Until somebody has done this, internet multiplayer is **NOT TESTED**.

## Step 5. Old game, new relay
Build commit `8ec60fd` in a second folder in the same way against the staging relay, and play one short game. It was tested on one machine and worked; this checks it against Cloudflare itself. This is what your players will have for a while after step 6.

## Step 6. The live relay first
At a quiet hour: games that are running lose their connection when a relay is replaced.
```powershell
cd relay
npx.cmd wrangler deploy
```
Then `https://ddg-relay.premsaisurisetty.workers.dev/health` says `"version":2`. Play a game on the public site, which is still the old version. Leave it for a day and look at Metrics.

## Step 7. The website second
`git push origin master`, after a green run on GitHub. Vercel puts it online by itself.

Why this order: the old game gains from the new relay at once (vanished players are noticed), and if something is wrong with the relay you see it before two things have changed. The other way round works too, but brings nothing until the relay follows.

## Going back
| What is wrong | What to do | What it costs |
|---|---|---|
| The website | Vercel → Deployments → the previous one → **Instant Rollback** | nothing: the old game works with the new relay |
| The relay | `npx.cmd wrangler rollback <version ID from step 1> --name ddg-relay` | running games end; both games work with the old relay, with its old faults |
| Both | website first, then relay | |

Cloudflare refuses a rollback when a Durable Object class was added or removed in between. This version adds and removes none. Rooms keep nothing on disk; the only thing stored is the Quick Play list, whose format is unchanged.
On the free plan Vercel can only go back to the **immediately previous** deployment, so push once and look before you push again. After an Instant Rollback new pushes no longer go online by themselves until you promote a deployment (**Manage** on the same tile).
