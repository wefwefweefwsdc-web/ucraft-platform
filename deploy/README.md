# Running the site on the VPS

**The server side is done.** The site is built, uploaded, running under systemd
and being served by nginx at `138.249.7.100`. Everything in sections 0–4 below is
a record of what is already in place, not a to-do list.

**§5 and §6 are also done now** — the A record moved, the Tilda nameservers are
gone from the delegation, and certbot has issued the certificate. Both sections
are kept as a record of what was changed and why, not as instructions.

**What is left is mail** (§9). The zone still carries an `MX` and an `SPF` from
whoever ran this domain before us, and both are now actively wrong: the `MX`
points at this web server, which does not accept mail, and the `SPF` authorises
two machines we do not control to send as `@ucraft.uz`.

**UCraft Grant Fest (§11) is new, and it goes to Railway (§12), not to this
server.** It adds Click payments, a Telegram bot of its own and a registrations
file to the same site. §11 describes it on the VPS: a new unit file and eight
settings put in place by hand, which `deploy.sh` checks for before it builds
anything.

---

## 0. The shape of it

```
        ucraft.uz  ──A record──▶  138.249.7.100
                                        │
                                  nginx :80/:443     shared with 1600.uz
                                        │
                                  node  :3007        loopback only
                                        │
                                 Google Sheets + Telegram
                                 /var/lib/ucraft/grantfest   (Grant Fest's data)
```

Click and Telegram also call *in*: Click's Prepare and Complete callbacks and the
Grant Fest bot's webhook arrive through nginx like any other visitor (§11).

Only nginx faces the internet. The Node process listens on `127.0.0.1`, so the
site cannot be reached except through nginx — which is why the systemd unit sets
`HOSTNAME=127.0.0.1`.

### The one thing to understand about this box

It is not a spare server. `138.249.7.100` is already running **1600.uz** — the
DOT Academy site — plus `mock.1600.uz`, `speaking.1600.uz`, `vocabularyzone`,
four Docker containers and six bots. One vCPU, 957 MB of RAM with roughly 200 MB
genuinely free, 20 GB of disk at 88%.

Everything here was therefore done **additively**: a new nginx site file beside
the existing four (never `default_server`, which would capture traffic meant for
them), a new systemd unit, a new unprivileged user, and a hard `MemoryMax=400M`
on the app so it cannot push the live services out of RAM. Nothing existing was
modified. Disk was reclaimed only by rotating the systemd journal and clearing
the apt cache; Docker images and volumes were left alone, because they belong to
the 1600.uz stack.

**Nothing is ever built on this server.** `next build` peaks near 1.5–2 GB and
would thrash swap on the single core with the live sites still on it. Instead
`output: 'standalone'` in `next.config.ts` emits a self-contained server — the
traced files, a minimal `node_modules`, and a plain `server.js`. Deploying is a
tarball, an extract, and a restart.

---

## 1. What is on the server

| Path | What it is |
| --- | --- |
| `/srv/ucraft` | The standalone bundle. No source, no git checkout, no npm. |
| `/etc/ucraft.env` | Secrets. `root:root`, `chmod 600`. |
| `/etc/systemd/system/ucraft.service` | The service. Enabled, starts at boot. |
| `/etc/nginx/sites-available/ucraft.uz` | The vhost, symlinked into `sites-enabled`. |
| `/opt/sharp-linux` | A pristine linux-x64 sharp, copied into the bundle on each deploy. |
| `/var/lib/ucraft/grantfest` | Grant Fest's registrations and Click transactions, one file: `grantfest.jsonl`. systemd creates `/var/lib/ucraft` for the unit (`StateDirectory=`), owned by `ucraft`, mode 0700. Deploys never touch it; back it up (§11). |

Useful commands:

```
systemctl status ucraft
journalctl -u ucraft -f          # live logs; nothing is written to a file
systemctl restart ucraft
```

---

## 2. The sharp trap (read this before the next deploy)

`next/image` optimises at runtime, and that needs `sharp` — a native module. Two
things went wrong here, both silent, and both will happen again on the next
deploy if `deploy.sh` is not used.

**One: the binary is platform-specific.** A build on Windows traces in
`@img/sharp-win32-x64`, which cannot load on Linux.

**Two — the expensive one: tracing places a *second* sharp at
`node_modules/next/node_modules/sharp`, and Node resolves that one first from
inside Next.** So the app-level Linux sharp was present and working, and Next
still could not load one.

What that looks like from outside is the problem. Next catches a failed sharp
load and falls back to serving the **original, unresized file** — with a 200, no
error in the log, nothing in the console. The only visible symptom is that every
width in every `srcset` comes back byte-for-byte identical. The hero image was
going out as a **251 KB JPEG where a 34 KB AVIF belonged**, seven times the
weight, to people on Uzbek mobile data.

`deploy.sh` deletes the nested copy and the wrong-platform binaries on every
deploy, and then **asserts the response is `image/avif`** — because a 200 is not
evidence of anything here, and the content type is the only real signal.

---

## 3. Deploying a change

From your own machine, in Git Bash:

```
bash deploy/deploy.sh
```

It first asks the server whether the unit and `/etc/ucraft.env` are ready for
Grant Fest, and stops before building anything if they are not (§11). Then it
typechecks, runs the tests, builds with `NEXT_PUBLIC_SITE_URL=https://ucraft.uz`,
refuses to ship if the canonical URL of `/en/grantfest` came out wrong,
assembles the bundle, strips the sharp landmines, refuses to ship if a secret's
value or any `.env` file is in it (`scripts/check-secrets.mjs`), ships ~12 MB
and restarts. Success means a new PID, a 200 from `/en/grantfest` with the
right canonical, and a 200 from `/api/grantfest/health` (the registrations file
loads and can be written). Last, it asks the image optimiser for `image/avif`
and prints a warning if anything else comes back.

`NEXT_PUBLIC_*` is inlined into the prerendered HTML **at build time** — it is
not read at runtime. Building with the `.env.local` value bakes
`http://localhost:3000` into every `rel="canonical"` and `og:url` on the site,
which is exactly why the script sets it explicitly and then greps for it.

The optimised-image cache in `.next/cache` is deliberately preserved across
deploys. A cold AVIF encode of the hero at 1920 px takes 3.8 seconds on this
core; re-encoding the whole set on every restart would be felt by the live sites.

### A deploy strands the tabs that are already open

Restarting the service swaps the server's schema instantly. It does not touch
the JavaScript already running in somebody's browser, and people fill this form
for forty minutes at a time.

So for a few hours after any deploy that **adds or tightens a question**, there
are applicants whose page validates against the old rules, passes itself, posts,
and is rejected by the new ones. Their browser cannot even show them which
answer is wrong, because the field it is being told about does not exist in the
bundle they are running.

This happened on 7 August 2026, when the payment step went live. Two Fully
Funded applicants reached "Check your answers" with every step ticked green and
got *"Some answers need fixing"* with nothing highlighted anywhere on the page.
One of them pressed submit twenty-two times in ten minutes. There was nothing
she could have typed that would have worked.

The site now recognises this and says so. `/api/apply` compares the failing
field ids against the keys the payload actually contains: a current form always
sends a key for every question it knows about, filled or empty, so a **missing
key** — as opposed to an empty one — proves the page predates the deploy. That
comes back as `409 staleClient` instead of `400`, and the form answers it with
"This form was updated while you were filling it in", a **Reload the form**
button that saves the draft first, and nothing else, because nothing else works.

Two things follow for whoever deploys next:

- **`409` in the logs is not an error to chase.** Grep `journalctl -u ucraft`
  for `stale client` — the line names the fields, and it means the deploy landed
  under someone mid-form. A handful in the hour after a deploy is expected. A
  steady trickle a day later means something is serving cached JavaScript.
- **The fix cannot rescue a tab that is already stale**, because the code that
  renders the message is in the bundle they do not have. Anyone stuck at that
  moment has to be told, by a human, to reload the page — their answers are in
  their own browser's storage and the draft banner offers them straight back.
  Prefer deploying question changes at night for that reason.

---

## 4. Secrets

`/etc/ucraft.env` is already written and verified against the live Google and
Telegram APIs from the server itself. To change a value:

```
nano /etc/ucraft.env && systemctl restart ucraft
```

> **Three credentials still need rotating before real applications arrive.** All
> three were pasted into a chat transcript, so treat them as public:
>
> 1. **Google service-account key `6cac67c6…`** — Cloud Console → Credentials →
>    `ucraft-forms` → Keys → delete, then Add Key → JSON. Base64 the new
>    `private_key` into `GOOGLE_PRIVATE_KEY_B64`.
> 2. **Telegram bot token** — `/revoke` with @BotFather.
> 3. **The VPS root password** — `passwd` on the server. Better still, add an SSH
>    key and set `PasswordAuthentication no`; this box is exposed to the internet
>    and runs someone else's production site.

---

## 5. ⬅ **THE ONE REMAINING STEP: change the A record**

In the DNS panel for ucraft.uz (at ahost.uz), there is one
record to change:

| Type | Name | Current value | Change to |
| --- | --- | --- | --- |
| A | `@` | `194.48.203.17` | **`138.249.7.100`** |

That is the only edit. `www`, `mail` and `ftp` are all `CNAME`s pointing at
`ucraft.uz`, so they follow the apex automatically — do not touch them.

### And remove Tilda from the delegation — this is the part that bites

Editing the A record above is necessary but **not sufficient**. The `.uz`
registry has ucraft.uz delegated to *four* nameservers, two of which are still
Tilda's:

```
$ nslookup -type=NS ucraft.uz ns.uz
ucraft.uz   nameserver = rdns1.ahost.uz      -> 185.196.212.52   ahost
ucraft.uz   nameserver = rdns2.ahost.uz      -> 168.119.57.248   ahost
ucraft.uz   nameserver = ns1.tildadns.com    -> 176.57.66.206    Tilda
ucraft.uz   nameserver = ns2.tildadns.com    -> 176.57.66.206    Tilda
```

An earlier version of this file said the two `rdns` hosts resolved to
`138.249.7.100` and called them "ours". They are neither. They are ahost's own
nameservers, on ahost's own machines, and the only thing they have to do with us
is that they answer authoritatively for our zone because ahost is the registrar.
The distinction is not pedantry — `rdns1.ahost.uz` is `185.196.212.52`, which is
the same address hardcoded into the zone's `SPF` record, and reading that line as
"ours" leads directly to the wrong conclusion about whose server the domain
currently vouches for. See §9.

A resolver picks one of the four essentially at random, so **half of all
visitors get Tilda's "Domain has been assigned" page and half get the site.**
It does not look like a DNS problem from a browser — it looks intermittent, and
it looks like caching. It is not. Two public resolvers disagreeing (Google
answering `176.57.66.206` while Cloudflare answers `138.249.7.100`) is the
giveaway: cache staleness expires, a split delegation does not.

In the ahost client area, on the domain page, the **`Серверы имён`** tab — not
the zone editor — set the nameservers to exactly:

```
rdns1.ahost.uz
rdns2.ahost.uz
```

and delete the two `tildadns.com` entries.

Verify with `nslookup -type=NS ucraft.uz ns.uz`, which asks the registry rather
than a cache. Nothing else is right until that returns two names.

An NS change propagates more slowly than an A record — allow a few hours, up to
24 before assuming something is wrong.

### ⚠ One thing to decide before you change it — and it was not decided

The zone also contains `@ MX 0 ucraft.uz` and `mail CNAME ucraft.uz`. Because the
MX points at the domain itself, **the moment the A record moves, mail addressed
to `anything@ucraft.uz` is delivered to this VPS — which runs no mail server.**

The A record moved. The MX did not. That is the state the domain has been in ever
since, and it is what §9 exists to fix. This paragraph was right and was not acted
on, which is the only reason it is still here rather than deleted.

One correction to what it originally said, because it matters for judging the
damage: it predicted the mail would *bounce*. It does not. Port 25 on this box is
*refused*, and a refused connection is a temporary failure, not a permanent one —
so senders queue and retry silently for days before giving up. Nobody got a fast
"no such address". They got nothing, then a delivery failure long after they had
stopped waiting for a reply.

### Then check it, from your own machine

```
nslookup ucraft.uz 8.8.8.8
```

Query `8.8.8.8` explicitly — your own machine will happily serve a cached answer
from before the change. It must reply `138.249.7.100`.

---

## 6. Then HTTPS (one command, after DNS resolves)

```
ssh root@138.249.7.100
certbot --nginx -d ucraft.uz -d www.ucraft.uz
```

certbot is already installed. It reads `server_name` from the nginx file, gets
the certificate, and edits that file in place to add the TLS block — do not
hand-write it. Answer its questions: an email, agree to the terms, and choose
**redirect** so `http://` sends people to `https://`. Renewal is automatic.

**Do not run it before `nslookup` returns the new IP.** Let's Encrypt validates
by connecting to the domain; while it still resolves elsewhere it will connect
there, fail, and each failure counts against a limit of 5 per hour.

---

## When something is wrong

| Symptom | What to run |
| --- | --- |
| Site does not load | `systemctl status ucraft`, `journalctl -u ucraft -n 50` |
| **502 Bad Gateway** | Node is down — `systemctl restart ucraft` |
| Images are huge / blurry-slow on mobile | The sharp trap (§2). Check `curl -sI -H 'Accept: image/avif,image/webp,*/*' 'http://127.0.0.1:3007/_next/image?url=…&w=1080&q=78'` returns `image/avif`, not `image/jpeg`. |
| Applications submit but no sheet row | `journalctl -u ucraft -f`, then submit. Usually the Sheet is no longer shared with the service account. |
| The app is killed and restarts | It hit `MemoryMax=400M`. Check `journalctl -u ucraft \| grep -i oom` before raising it — 957 MB is shared with 1600.uz. |
| Certificate expired | `certbot renew && systemctl reload nginx` |
| `bad interpreter` on deploy.sh | Line endings — `sed -i 's/\r$//' deploy/deploy.sh` |
| **Receipt upload fails, nothing in the log** | nginx refused the body before the app saw it (§8). |
| **Lookup says "Not found" for an ID that is in the sheet** | Somebody changed the columns. `npm run setup:sheet` — it rebuilds Lookup against the header as it now stands (§7). |
| **Sheet values sit under the wrong headings** | Also §7. `node scripts/…` is not needed; read that section first. |
| **"Some answers need fixing" with every step ticked and nothing highlighted** | Their tab predates the last deploy (§3). Tell them to reload the page — the draft banner brings every answer back. `journalctl -u ucraft \| grep 'stale client'` confirms it. |
| A payment guide opens onto "Video unavailable" | The organiser deleted it. `npm run check:videos`, then comment the id out of `src/config/paymentVideos.ts` — the method card falls back to its "guide coming soon" placeholder, same box, no reflow. |
| **The leaderboard page is empty while the bot is clearly running** | The shared key is set on one side only (§10). `journalctl -u ucraft \| grep -i leaderboard` — a `401` every 60 seconds means the two keys differ, a `503` means the site has none, silence means the bot is not pushing at all. |
| **deploy.sh stops at "Checking the server"** | It lists every problem it found; nothing was built or shipped. On the first Grant Fest deploy this is the unit (§11). |
| **deploy.sh stops at "Checking for secrets"** | A secret's value, or an `.env` file, is in the bundle. It names the variable and the file, never the value. Find out how it got there; do not ship around it. |
| **Every Click payment fails at the checkout** | `journalctl -u ucraft \| grep grantfest/click`. `error=-1` on every callback: `CLICK_SECRET_KEY` is missing from `/etc/ucraft.env`, differs from the cabinet's, or was edited without a restart. `error=-8` on every callback: the cabinet's service is not `113068`, the id in `src/config/grantfest.ts`. No line at all: the URLs in the Click cabinet do not name the server the site runs on (§11; on Railway, §12). The payer seeing `-4008` "Could not connect to host" means the same. |
| **Registrations fail, or deploy.sh reports the Grant Fest store** | `curl -s http://127.0.0.1:3007/api/grantfest/health` on the server. `{"ok":false}`: `journalctl -u ucraft \| grep 'grantfest] health'` names the reason, nearly always the unit (no `StateDirectory=` or `GRANTFEST_DATA_DIR`) or a `GRANTFEST_DATA_DIR` line in `/etc/ucraft.env` (§11). |
| **The Grant Fest bot does not answer** | `npm run grantfest:bot-setup` (§11) prints Telegram's view of the webhook: its URL, how many updates are waiting, and the last error. `401` there: `GRANTFEST_WEBHOOK_SECRET` changed since the webhook was set, so run it again with `-- --yes`. `404`: the server has no `GRANTFEST_BOT_TOKEN` or no `GRANTFEST_WEBHOOK_SECRET`, or was not restarted after they were added. |
| **Paid, but no invite link** | The bot is not an administrator of the group with "Invite users via link", or `GRANTFEST_CHANNEL_ID` is wrong. `npm run grantfest:bot-setup` checks both. |
| **The Sheet's `IMPORTDATA` stops loading** | Open the same URL in a browser. `401`: the key in the formula is not the server's `GRANTFEST_EXPORT_KEY`, or that is shorter than 24 characters (§11). |

---

## 7. The spreadsheet belongs to the team, not to the code

The admissions team edit that sheet — that is what a spreadsheet is for — and on
**7 August 2026** somebody inserted a `No` column at B. Inserting a column in the
Sheets UI moves the existing rows *and* the header right together, so the sheet
still looked perfect. Three things broke silently and none of them logged
anything:

1. **New rows landed one cell left of their headings.** The API appended by
   position from column A, which no longer meant what it used to. Two real
   applications went in with `PaymentStatus` under `Locale` before anyone
   noticed.
2. **The Lookup tab stopped finding people.** Its ID reference was a string
   inside `INDIRECT` — deliberately, so Sheets cannot rewrite it when rows are
   inserted — so it went on reading column B, which now held row numbers, and
   answered "Not found" during verification calls.
3. **`setup:sheet` refused to run at all,** because its guard compared the header
   position by position. The one tool that could have repaired the other two.

**All three are fixed, and the fix is the same idea in three places: address
columns by name, never by position.**

- `alignToHeader` in [src/lib/sheetRow.ts](../src/lib/sheetRow.ts) re-orders every
  row to the header the tab actually has, immediately before it is appended. A
  column the team adds is written as blank and shifts nothing. If the header
  cannot be read or does not look like ours, it falls back to the positional
  write rather than guessing — a submission is never dropped over this.
- `scripts/setup-sheet.mjs` resolves every width, tint, lookup and text-format
  rule through the live header, and only ever *appends* missing headings. It will
  not rewrite row 1 of a populated sheet.

**So you can rearrange that sheet.** Add columns, reorder them, rename the tab.
Two things will still break it, and neither is recoverable by rerunning anything:

- **Renaming one of our headings.** `Phone` → `Telephone` and that column stops
  being filled. Add a column of your own instead; ours are left alone.
- **Deleting a column that has data under it.** Nothing here restores it.

After any change to the columns, run `npm run setup:sheet` — it is safe to re-run
and it re-points Lookup at wherever `ApplicationID` now lives.

---

## 8. The receipt upload — the one route that takes a file

Since 7 August 2026 an applicant uploads their payment confirmation *before* the
submit button unlocks, so `POST /api/receipt` carries a phone photo of a bank
screen — a few megabytes where every other request on this site is kilobytes.

The site-wide `client_max_body_size 256k` rejects that, and it does so **before
the request reaches Node**, which makes the failure invisible from inside the
application: no line in `journalctl`, no error to catch, just a reset connection
on the applicant's phone. And because the receipt gates the submit button, the
applicant cannot get past it at all.

`deploy/nginx-ucraft.conf` carries a `location /api/receipt` block that raises
the cap to 6 MB, turns request buffering off so the file is never spooled to
disk, and stretches the timeouts for mobile data.

**Certbot has already run on this box.** It rewrote the vhost into a
`listen 443 ssl` block, and *that* is what serves real traffic — a change made
only to the repo copy, or copied to the file without reloading, changes nothing.
On the server:

```sh
sudo nginx -t && sudo systemctl reload nginx

# Expect 400 (the app rejecting an empty upload). A 413 means the limit is
# still in force and the location block is not being matched.
curl -sS -o /dev/null -w '%{http_code}\n' \
     -X POST https://ucraft.uz/api/receipt -F file=@/dev/null
```

Then upload a real screenshot through the form and confirm it lands in the
operators' Telegram chat with a `🧾 RCP-XXXX` caption. The file is relayed and
dropped — it is never written to disk here, which is what `/privacy` promises.

---

## 10. The leaderboard feed

The referral bot (`@ucraftcampbot`) and this site now share one screen. The
wiring between them is deliberately one-directional, and it is worth being
precise about which direction, because the obvious design — the site reading the
bot's database — is the one that was rejected.

**The bot pushes. The site caches. Neither one queries the other's database.**
Every 60 seconds the bot rebuilds its board from its own SQLite and rewrites
`data/leaderboard.json` exactly as it always has; the only new step is that it
then `POST`s that same JSON to `https://ucraft.uz/api/leaderboard` with a shared
secret in an `x-leaderboard-key` header. The site holds the last accepted body
in the Node process and renders from it. The site has no credentials for the
bot's database, the bot opens no port, nothing polls anything — and if the push
stops, the page goes on showing the last board it was handed, with the timestamp
that came with it, rather than breaking.

The **Liderlar** button in the bot links to the page with that person's own
invite code attached — `…/leaderboard?me=UC7K2M9Q` — and the pushed payload
carries a map from invite code to rank so the page can answer *"you are 14th"*
without asking anyone anything. **That map never leaves the server.** There is
no `GET` on `/api/leaderboard`, and only the single code in the query string is
ever resolved or rendered. The map is a code-to-identity list for every
participant in the contest, and every one of those codes is already public in a
share link; serving the map whole would hand over the join between them.

### The four variables

| Side | Variable | What it is |
| --- | --- | --- |
| Site — `/etc/ucraft.env` | `LEADERBOARD_KEY` | The shared secret. Unset ⇒ the route answers `503` and the page shows its no-data state. |
| Site — `/etc/ucraft.env` | `LEADERBOARD_CACHE_PATH` | Optional. Where the last push is cached across a restart. Must sit under `/srv/ucraft/.next` — see below. |
| Bot — `CAMP BOT/.env` | `WEBSITE_PUSH_URL` | `https://ucraft.uz/api/leaderboard`. Unset ⇒ the bot writes its JSON and pushes nothing. |
| Bot — `CAMP BOT/.env` | `WEBSITE_PUSH_KEY` | The same secret. Byte for byte. |

`WEBSITE_URL` in the bot's `.env` is what the button and `/reyting` build their
link from, so it now needs to be the leaderboard page rather than the homepage —
the `?me=` is appended to whatever it holds.

`LEADERBOARD_CACHE_PATH` looks like a free choice and is not. The unit sets
`ProtectSystem=strict` with a single `ReadWritePaths=/srv/ucraft/.next`, so
anything outside that directory fails to write at *runtime* — it will look like
a working feature on your laptop and a silently broken one here. `/tmp` is worse
than useless: `PrivateTmp=true` destroys it on precisely the restart the cache
exists to survive. `deploy.sh` removes only `.next/server` and `.next/static`,
so a file beside them outlives a deploy.

### Installing the key

One value, two machines. Generate it once, on your own machine:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Then on the VPS:

```sh
ssh root@138.249.7.100
nano /etc/ucraft.env          # LEADERBOARD_KEY=<the 64 hex characters, no quotes>
systemctl restart ucraft
```

**The restart is what makes systemd re-read `/etc/ucraft.env`, and
`daemon-reload` is not a substitute** — `daemon-reload` re-reads the *unit*, not
the environment file. systemd loads `EnvironmentFile=` when it starts the
process and never again, so until the service is restarted the app is still
running with the environment it booted with, which the first time means no key
at all and a `503` on every push.

And note that **`deploy.sh` never writes `/etc/ucraft.env`** — it only mentions
the path in a comment. Redeploying will not deliver this key. It is a hand edit
on the server, once, exactly as in §4.

Then paste the same value into `CAMP BOT/.env` as `WEBSITE_PUSH_KEY` and
restart the bot. Do not park it in a file inside the repo on the way:
`.gitignore` now names `deploy/LEADERBOARD-KEY.txt` explicitly, because nothing
else in that file would have caught a `.txt` under `deploy/`.

### Testing the whole path with one request

With the key in hand, from anywhere:

```sh
curl -sS -o /dev/null -w '%{http_code}\n' \
     -X POST https://ucraft.uz/api/leaderboard \
     -H 'content-type: application/json' \
     -H "x-leaderboard-key: $(sed -n 's/^LEADERBOARD_KEY=//p' /etc/ucraft.env)" \
     -d '{"updated_at":0,"contest_ends_at":0,"contest_open":false,
          "prize_places":8,"points_per_referral":50,"total_participants":0,
          "total_confirmed_referrals":0,"leaderboard":[]}'
```

That body is valid and *empty*, so **a successful test replaces the live board
with an empty one** until the bot's next push, up to 60 seconds later. Harmless
on a Tuesday; do not do it in the last hour of the contest to see what happens.

| Code | What it means |
| --- | --- |
| `200` | Accepted and cached. Reload `/en/leaderboard` and it is showing what you just sent. |
| `401` | The header did not match `LEADERBOARD_KEY`. Wrong value, a stray quote or trailing space in `/etc/ucraft.env`, or the service was not restarted after the edit. |
| `503` | The running process has no `LEADERBOARD_KEY` at all. The route is closed and stored nothing. This is the intended state for an unconfigured server — an empty board, not an endpoint anyone can write the standings into. |
| `400` | The key was accepted; the body was not the shape the contract describes. |
| `413` | **nginx, not the app** — the payload crossed `client_max_body_size` and never reached Node, so nothing appears in `journalctl` (§8). `nginx-ucraft.conf` raises the cap to `3m` for this path alone, because a full push is ~350–550 KB and the site-wide default is `256k`. Seeing this means the deployed nginx config predates that block. |

### The failure you will actually hit

**The key set on one side only.** From outside it is indistinguishable from
nothing being wrong: the site is up, the bot answers, the button opens the page,
and the leaderboard is simply empty — which is also exactly how a healthy site
looks for the first minute after a deploy, so it does not even read as a fault
until someone checks twice. Nothing surfaces to a visitor and nothing failed on
the site's side; the site rejected a push and mentioned it to the journal.

```sh
journalctl -u ucraft -f | grep -i leaderboard
```

A `401` once a minute means the two keys differ. A `503` once a minute means the
site has no key, and the usual cause is an edit to `/etc/ucraft.env` without the
restart. **Silence** means nothing is arriving at all — the bot has no
`WEBSITE_PUSH_URL`, or it was not restarted after its own `.env` was
edited — and the bot's log records the status code it got back, which is the
other half of the same question.

---

## 11. UCraft Grant Fest

Grant Fest is the front page now (`/` and `/en` redirect to `/en/grantfest`).
Someone registers, pays 49,000 UZS through Click, and is given an invite link to
a private Telegram group: on their status page, and from the Grant Fest bot
once they connect Telegram. All of it runs inside the same `ucraft` service. There
is no second process and no database.

| What | Where |
| --- | --- |
| Registrations and Click transactions | `/var/lib/ucraft/grantfest/grantfest.jsonl`, one append-only file |
| Click's callbacks | `POST https://ucraft.uz/api/click/prepare` and `…/api/click/complete` |
| The bot's webhook | `POST https://ucraft.uz/api/grantfest/telegram` |
| The admin page | `https://ucraft.uz/en/grantfest/admin` |
| The CSV for Google Sheets | `https://ucraft.uz/api/grantfest/admin/export?key=…` |
| Health | `GET /api/grantfest/health`: `{"ok":true}` when that file loads and can be written |

This section is about running Grant Fest on the VPS. It is deployed to Railway
instead, and §12 covers what differs there. The bot, the group, Click, the
CSV and the secrets work the same way in both places.

### Once: the unit

The registrations cannot live in `/srv/ucraft`. `ProtectSystem=strict` makes all
of it read-only except `.next`, and every deploy replaces it. So
`deploy/ucraft.service` has two new lines. `StateDirectory=ucraft` makes systemd
create `/var/lib/ucraft`, owned by `ucraft`, mode 0700, and writable despite
`ProtectSystem=strict`. `Environment=GRANTFEST_DATA_DIR=/var/lib/ucraft/grantfest`
points the app at it. Install the unit once, from your machine:

```sh
# If the live unit was ever edited by hand, see what this replaces first:
ssh root@138.249.7.100 cat /etc/systemd/system/ucraft.service | diff - deploy/ucraft.service

scp deploy/ucraft.service root@138.249.7.100:/etc/systemd/system/ucraft.service
ssh root@138.249.7.100 systemctl daemon-reload
```

`deploy.sh` reads the loaded unit before it builds anything and will not ship
without both lines. The restart at the end of the deploy is what puts the new
unit into effect.

### Once: the settings

Add these to `/etc/ucraft.env` (`root:root`, 0600, §4), then
`systemctl restart ucraft`. systemd reads that file only when it starts the
process; a deploy restarts it too. No quotes are needed. None of these may ever
be renamed to `NEXT_PUBLIC_*`, because those are baked into the JavaScript every
visitor downloads.

| Variable | What it is | Empty or wrong means |
| --- | --- | --- |
| `CLICK_SECRET_KEY` | The SHOP-API secret key from the Click merchant cabinet | every callback is refused, so nobody can pay |
| `GRANTFEST_BOT_TOKEN` | The Grant Fest bot's token from @BotFather (below) | no bot: no invites in Telegram, no payment alerts |
| `GRANTFEST_BOT_USERNAME` | The bot's username without the `@`. Public | the site cannot link to the bot |
| `GRANTFEST_CHANNEL_ID` | The private group's id: `-100` and digits. A channel's works too; the name is older than the group | paid registrants get no invite |
| `GRANTFEST_WEBHOOK_SECRET` | Random. Telegram sends it back with every update | the webhook answers `404` and the bot is silent |
| `GRANTFEST_ADMIN_CHAT_IDS` | Numeric Telegram user ids for payment alerts, comma-separated | alerts go nowhere |
| `GRANTFEST_ADMIN_PASSWORD` | The admin page's password, at least 12 characters | the admin page is switched off |
| `GRANTFEST_EXPORT_KEY` | Optional. The CSV link's key, at least 24 characters | the `IMPORTDATA` link answers `401` |

Generate each random value on your own machine, one run per value:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

That prints 43 characters of `A-Z a-z 0-9 _ -`, which is what Telegram allows in
a webhook secret, and long enough for the password and the export key.

Three names must never appear in `/etc/ucraft.env`, and `deploy.sh` stops while
one does:

- `GRANTFEST_DATA_DIR`. The unit sets it. A line here overrides the unit even
  when it is empty, and an empty value breaks every registration.
- `GRANTFEST_TELEGRAM_API`. It points the bot at a fake Telegram, for local tests.
- `GRANTFEST_INSECURE_COOKIES`. It drops the `Secure` flag from the admin cookie,
  for plain-http `localhost` only.

`deploy.sh` also warns, without stopping, when any of the first seven is empty
and when the password or the export key is too short to switch on. The
warnings come before the build, so there is time to stop it.

### Once: the bot, the group and the webhook

1. In Telegram, message @BotFather and send `/newbot`. It must be a **new bot**.
   Never @ucraftcampbot: the camp bot long-polls on this server, and the webhook
   set below would stop it dead. Not the `TELEGRAM_BOT_TOKEN` bot either.
   `grantfest:bot-setup` refuses both.
2. Create a **private** group. Add the bot as an administrator with **Invite
   users via link** turned on. Each paid registrant gets a one-person invite
   link that expires, and the bot cannot make one without that right. A private
   channel works the same way, if members are only to read.
3. In the group's **Edit → Permissions**, turn off **Add Users** ("Add Members"
   in some apps). While it is on, any member can bring in people who have not
   paid. Turn off **Change Group Info** and **Pin Messages** too. The setup
   below fails while members may add people.
4. Find the group's id, `-100` and digits. Open the group in web.telegram.org:
   the address ends in a number after `#`. If it starts with `-100`, that is
   the id. If not, put `-100` before its digits. Or leave `GRANTFEST_CHANNEL_ID`
   empty, post anything in the group, and run the setup below before any
   webhook is set. It lists the groups the bot has seen. If the setup calls it
   a *basic group*, make it a supergroup first (**Edit → Chat history for new
   members → Visible**). Telegram gives it a new id when it changes.
5. Everyone in `GRANTFEST_ADMIN_CHAT_IDS` opens the bot and presses **Start**
   once. A bot cannot message someone who has never started it.

Once a deploy has put the settings live, run the setup from your machine. Give
it a file **outside the repository** that holds the production `GRANTFEST_*`
values, and the address the site is served at:

```sh
npm run grantfest:bot-setup -- --env-file ../grantfest-production.env --site https://ucraft.uz         # checks; changes nothing
npm run grantfest:bot-setup -- --env-file ../grantfest-production.env --site https://ucraft.uz --yes   # sets the webhook and the menu
```

It checks the token, and that the bot is not the camp bot. It also checks the
webhook secret, the group (private, members unable to add people, the bot an
administrator holding the invite right) and the admin chats, and prints
Telegram's view of the webhook. With `--yes` it points the webhook at the
site's `/api/grantfest/telegram` with the secret, and sets the `/link` and
`/help` menu in English, Uzbek and Russian. Without `--site` it takes
`NEXT_PUBLIC_SITE_URL`, or else Railway's address (§12). It is safe to run
again, and it is the first thing to run when the bot goes quiet.

### Once: Click

In the Click merchant cabinet at merchant.click.uz, open **Сервисы** (in
Uzbek, **Xizmatlar**) and click the pencil on service `113068`:

- Prepare URL, **Адрес проверки**: `https://ucraft.uz/api/click/prepare`
- Complete URL, **Адрес результата**: `https://ucraft.uz/api/click/complete`

Use exactly those: `https`, and no trailing slash. An `http://` URL meets
certbot's redirect, and a `301` turns Click's POST into a GET, or is not
followed at all. Either way every payment fails at the checkout. The cabinet's
secret key is `CLICK_SECRET_KEY`.

Click calls these two and nothing else; the payment link cannot override
them. So they must name the server the site runs on. While it runs on Railway,
they are Railway's (§12), and `ucraft.uz` in the cabinet means every payment
fails.

### Before you announce it

On the live site:

1. Log in at `https://ucraft.uz/en/grantfest/admin`. Under **Test registration**,
   create one for 1,000 UZS. It goes through the real Click flow, ignores the
   registration deadline, and is left out of every count and of the revenue.
2. Pay it through Click with a real card.
3. Open the invite link it is given and join the group. Connect Telegram from
   the status page and check the bot sends the link too. Check that the payment
   alert reached each admin chat.
4. `journalctl -u ucraft | grep grantfest/click` shows a Prepare and a Complete,
   both `error=0`.

### The data

Everything is in `/var/lib/ucraft/grantfest/grantfest.jsonl`. It is append-only,
with one JSON line per change, and it is replayed when the service starts. If a
crash cuts the last line short, the next start moves that line into
`grantfest.jsonl.torn-<ms>` beside it and logs it. Read such a file before
deleting it: it was the last thing written.

There is no other copy. Back it up daily with a file in `/etc/cron.d` on the
server, not in this repository. Name it without a dot, or cron ignores it:

```
# /etc/cron.d/ucraft-grantfest-backup
15 3 * * * root umask 077; mkdir -p /root/grantfest-backups && cp /var/lib/ucraft/grantfest/grantfest.jsonl /root/grantfest-backups/grantfest-$(date +\%F).jsonl && find /root/grantfest-backups -name 'grantfest-*.jsonl' -mtime +30 -delete
```

The `\%` is needed because cron turns a bare `%` into a newline. Copying while
the app writes is safe. At worst the copy ends in a torn line, which a restore
sets aside like any other. The copies hold names and Telegram handles, so they
stay on the server, readable by root only. A copy taken off the box is personal
data on a laptop: keep it out of this repository's folder. `.gitignore` ignores
`grantfest*.jsonl` anywhere, but only as a last line of defence.

To restore: `systemctl stop ucraft`, copy the backup over `grantfest.jsonl`,
`chown ucraft:ucraft` and `chmod 600` it, then `systemctl start ucraft`. Every
payment made since that backup is then missing, and Click's cabinet is where to
find them.

### The CSV and Google Sheets

The admin page's **Download CSV** works through the login cookie. For a Sheet
that refreshes itself, use:

```
=IMPORTDATA("https://ucraft.uz/api/grantfest/admin/export?key=<GRANTFEST_EXPORT_KEY>")
```

- **Anyone who can open that Sheet, or a copy of it, can read every
  registrant**, because the key is in the formula. Share it only with people
  you would give the admin password. To rotate the key, put a new value in
  `/etc/ucraft.env`, restart, and update the formula.
- `deploy/nginx-ucraft.conf` gives this path a `location` of its own with
  logging off. Otherwise the key would land in `/var/log/nginx` on every
  refresh. Certbot's rewritten file is the live one (§8), so copy that block
  into its `listen 443 ssl` server, then `nginx -t && systemctl reload nginx`.
  To check it, run `grep -c grantfest/admin/export /var/log/nginx/access.log`,
  request the URL with a wrong key (expect `401`), and run the grep again. The
  count must not go up.

### If anything is ever put in front of nginx

The app takes the caller's address from `X-Real-IP`, which nginx sets to
`$remote_addr`. The rate limits on registering, the status page and the admin
login, among others, count by it. Behind a CDN or another proxy, every visitor would
arrive from a handful of its addresses, and the limits would lump the whole
country together. Configure nginx's `real_ip` module for that proxy first.

### Secrets

The organiser's rule: the Click key, the bot token, the webhook secret, the admin
password and the export key live in `/etc/ucraft.env` and nowhere else. They do
not go in the repository, in a `NEXT_PUBLIC_*` variable, in a chat, a log line
or a screenshot. If one is ever pasted somewhere, replace it:

- The Click key is replaced through Click.
- The bot token is revoked with `/revoke` at @BotFather. Then update
  `GRANTFEST_BOT_TOKEN`, restart, and run `grantfest:bot-setup -- --yes` again.
- Every other value is replaced by generating a new one.

`npm run check:secrets` searches for the *values* of every secret this machine
knows, from the `.env*` files here and from the shell. It also looks for secret
names in the browser bundle. `deploy.sh` runs it over the bundle. It cannot know
a value that exists only on the server, which is one more reason those never
leave it. If it names `deploy/LEADERBOARD-KEY.txt`, that is §10's key parked in
plain text: once the key is in both places, delete the file.

### Working on it locally

Use a test bot and a test group of your own, never the production bot. The
production bot has a webhook, and a bot with a webhook cannot be polled.

```sh
npm run dev                                     # one terminal
npm run grantfest:poll                          # another: the test bot's updates, delivered to the dev server
npm run click:simulate -- --id 1234567          # Click's Prepare and Complete for registration 1234567
npm run click:simulate -- --id 1234567 --fail   # a declined card: expect -9, and no payment
```

`grantfest:poll` long-polls Telegram for the test bot and posts each update to
`http://localhost:3000/api/grantfest/telegram` with the webhook secret, as
Telegram would. It refuses a bot that has a webhook (it never deletes one), and
it refuses the camp bot. `click:simulate` signs with your local
`CLICK_SECRET_KEY` and talks only to this machine. For a test registration,
pass its amount, e.g. `--amount 1000`. Neither prints a secret. Registrations made locally live in
`./data/grantfest`, which git ignores.

---

## 12. UCraft Grant Fest on Railway

Grant Fest runs on Railway. It is the same build, packed by the `Dockerfile` and
shipped by `scripts/railway-deploy.mjs`, whose header has the details. What §11
says about the bot, the group, Click, the CSV and the secrets applies here
too, with Railway's address in place of `ucraft.uz` until ucraft.uz points here.

| What | Where |
| --- | --- |
| Railway | Project `ucraft`, environment `production`, service `ucraft`. The scripts name them by ID, so the folder they run from cannot redirect them |
| The site | `https://ucraft-production.up.railway.app`, until ucraft.uz points here (below) |
| Registrations and Click transactions | `/data/grantfest/grantfest.jsonl`, on the volume `ucraft-volume` mounted at `/data` |
| Where it runs | Amsterdam (`europe-west4`), one replica, Hobby plan |

Run every `railway` command below from this folder. It is linked to the
`ucraft` project. The home folder on this laptop is linked to another project.

### Once: the service's settings and its variables

Put §11's eight values in `.env.local` (git ignores it), then run:

```sh
npm run railway:env
```

It does two things and starts no deployment.

1. **It sets the service's own settings.** Railway holds these, not a
   `railway.json` in the repository: Railway no longer reads that file for
   services created since it deprecated it, and this is one of them.
   - The healthcheck is `/api/grantfest/health`, with 120 seconds to pass.
   - **Draining** is 30 seconds, the time between SIGTERM and SIGKILL, so a
     Click callback in flight can finish. Railway's default is 0.
   - Restart on failure, up to 10 times.
   - **App Sleep** is off, so a Click callback is never the request that has
     to wake the server.
2. **It copies the variables.** Each of the eight that is set in `.env.local`
   goes to Railway over stdin, never on a command line, and is never printed.
   One left empty is skipped, and Railway keeps what it had. It also sets
   `GRANTFEST_DATA_DIR=/data/grantfest`, `PORT=8080`, `HOSTNAME=0.0.0.0` and
   `NEXT_PUBLIC_SITE_URL`, which is Railway's address unless you pass
   `-- --site https://…`.

Variables take effect at the next deployment. You can set all of this in the
dashboard instead. The deploy checks the settings either way, and stops while
one differs.

`.env.local` now holds the production bot. To work on Grant Fest locally, set
the test bot's `GRANTFEST_BOT_TOKEN`, `GRANTFEST_BOT_USERNAME` and
`GRANTFEST_CHANNEL_ID`, and your own `GRANTFEST_ADMIN_CHAT_IDS`, in the shell.
Values there win over `.env.local`, for `npm run dev` and `grantfest:poll`
alike. Otherwise a simulated payment sends the real admins a real alert.

These must stay as they are, and the deploy stops while one is not:

- **Railway Authentication off.** Click and Telegram cannot log in.
- **The CDN off** (`railway cdn status`). It caches pages, and it has put its
  own address in `X-Real-IP`, which every rate limit counts by.
- **Under Attack Mode off** (`railway waf under-attack status`). It turns away
  every request that does not come from a browser, Click's and Telegram's
  included.

Never add a replica or a second region: one process owns the registrations
file. Leave `RAILWAY_DOCKERFILE_PATH`, `RAILWAY_HEALTHCHECK_TIMEOUT_SEC` and
`RAILWAY_DEPLOYMENT_DRAINING_SECONDS` unset. They override the settings above,
and the deploy warns while one is set.

### Deploying

```sh
npm run railway:deploy -- -m "what changed"
```

Before it uploads anything, it checks the service as above, and that
`CLICK_SECRET_KEY`, `GRANTFEST_DATA_DIR`, `NEXT_PUBLIC_SITE_URL` and `PORT` are
set. It warns when the bot's variables are not. It runs the type check and the
tests. It copies only what the build needs into a folder outside the
repository, scans that copy with `check:secrets`, and uploads it.
`npm run railway:check` does the copying and the scan, and uploads nothing.

**The builder is checked, not set.** Railway keeps no setting that forces a
Dockerfile. Sent one through its API, it answered without error and kept
Railpack. It builds with the `Dockerfile` at the root of the upload, and the
staged copy always has one. Railpack, Railway's default, would hand every
variable to the build, the Click key included. So once the upload is in, the
deploy reads the build log and says which builder Railway used. A Dockerfile
build logs each step under its stage's name, as in `[deps 4/4] RUN npm ci`.
Any mention of Railpack counts as Railpack: the deploy stops and lists the
secrets to replace.

A service's first deploy can go up with nothing from `.env.local` on Railway,
so its build shows the builder before any secret is there. Set
`GRANTFEST_DATA_DIR=/data/grantfest`, `PORT=8080`, `HOSTNAME=0.0.0.0` and
`NEXT_PUBLIC_SITE_URL` in the service's Variables tab, then run
`npm run railway:deploy -- --no-secrets`. It refuses while Railway holds any
variable that `railway:env` copies from `.env.local`.

**Never run a plain `railway up` in this folder.** It would upload everything
git does not ignore to the production service: `CAMP BOT` with its credentials,
the organiser's originals, registrations made locally. `.railwayignore` makes
such an upload empty, so it fails, but it is only the last line of defence.

**Every deploy is a short outage.** A service with a volume runs one deployment
at a time. Railway builds the new image while the old deployment serves, then
stops the old one, which gets its 30 seconds, and starts the new one. The new
one serves once `/api/grantfest/health` answers. Anyone paying in that gap can
get an error from Click and has to try again. So deploy at a quiet hour, and
never on 17 October, the last day.

A deploy does not cost anyone their invite. If it stops the server between
Click's Complete and the bot's message, the next deployment finishes the job.
It looks 20 seconds after it starts and every 10 minutes after that, and sends
each link still owed.

When a deploy fails:

```sh
railway deployment list                # the failed deployment's ID
railway logs --build <ID>              # the image did not build
railway logs --deployment <ID>         # it built, but did not start or failed its healthcheck
```

Give the ID. Without one, `railway logs` shows the last deployment that
*succeeded*. A deployment that fails its healthcheck never serves. But do not
count on the old one still serving either, since Railway stops it first to free
the volume. Fix the problem and deploy again, or roll back to the last good
deployment in the dashboard.

### Once: the bot and Click, at Railway's address

After the first deploy, with the variables live:

```sh
npm run grantfest:bot-setup -- --site https://ucraft-production.up.railway.app         # checks; changes nothing
npm run grantfest:bot-setup -- --site https://ucraft-production.up.railway.app --yes   # sets the webhook and the menu
```

It reads `.env.local`, which holds the same values Railway was given. In the
Click merchant cabinet, on service `113068` (§11 says where):

- Prepare URL: `https://ucraft-production.up.railway.app/api/click/prepare`
- Complete URL: `https://ucraft-production.up.railway.app/api/click/complete`

Not the `ucraft.uz` ones from §11. Until ucraft.uz points here, Click sends
those calls to the old VPS, which does not answer. Click then stops every
payment at the checkout, and `railway logs` shows no Click line at all. Click's
support (+998 71 231 0880) can change the URLs if the fields are locked, and
can say whether the service is switched on.

Then go through §11's *Before you announce it* at Railway's address. The
Prepare and Complete lines are in `railway logs -n 300 | grep grantfest/click`
rather than in `journalctl`.

### Checks after the first deploy

From your own machine:

```sh
SITE=https://ucraft-production.up.railway.app

curl -s $SITE/api/grantfest/health
# {"ok":true}: the registrations file loaded from the volume and can be written

curl -s -o /dev/null -w '%{http_code} %{content_type}\n' -H 'Accept: image/avif,image/webp' "$SITE/_next/image?url=%2Fog.jpg&w=640&q=75"
# 200 image/avif: the image optimiser works inside the Linux image
```

Two more need care:

- **`X-Real-IP` cannot be forged.** Every rate limit counts by it, and
  Railway's edge is meant to set it whatever the caller sends. Send eleven
  wrong admin passwords, each claiming a different address:

  ```sh
  for i in $(seq 1 11); do
    curl -s -o /dev/null -w '%{http_code} ' -X POST "$SITE/api/grantfest/admin/login" \
      -H "Origin: $SITE" -H 'Content-Type: application/json' \
      -H "X-Real-IP: 203.0.113.$i" -H "X-Forwarded-For: 203.0.113.$i" \
      -d '{"password":"not-the-password"}'
  done; echo
  ```

  Ten `401`s and then a `429` is right: the forged header was ignored. Eleven
  `401`s means it was believed, and every limit can be dodged. Either way it
  locks you out of the admin page for 15 minutes, so run it when you do not
  need the page.
- **The export key stays out of Railway's logs.** Railway's HTTP log records
  every request. Ask for the CSV with a made-up key, wait a minute, then
  search for it:

  ```sh
  curl -s -o /dev/null -w '%{http_code}\n' "$SITE/api/grantfest/admin/export?key=check-not-the-real-key-000000"
  # 401
  railway logs --http -n 500 | grep -c check-not-the-real-key
  ```

  `0` means query strings are not logged. Anything else means the real key
  would land in the log on every refresh of the Sheet, readable by anyone with
  access to the project. Then keep the project to yourself, or skip the
  `IMPORTDATA` link and use **Download CSV**.

Railway runs the healthcheck only while a deployment starts. Point an outside
uptime monitor (UptimeRobot's free plan will do) at `/api/grantfest/health`, so
a server that stops answering does not go unnoticed.

### The data on Railway

The registrations file lives on the volume and survives every deploy and
restart. Deleting the volume, or the service, deletes it, along with every
Railway backup of it.

- **Turn on backups.** In the service's **Backups** tab, add a daily schedule.
  A backup can be restored only into this same service, so it covers a bad
  write, not the loss of the project.
- **Keep a copy off Railway as well**, daily while registration is open. File
  commands work only while a deployment is running:

  ```sh
  railway volume files --volume ucraft-volume list /grantfest
  railway volume files --volume ucraft-volume download /grantfest/grantfest.jsonl ../grantfest-backups/grantfest-2026-10-11.jsonl
  ```

  Paths are on the volume, so what the app calls `/data/grantfest` is
  `/grantfest` here. Always give the local path: the default is the current
  folder, which is this repository. The copy holds people's names and
  Telegram handles. Keep it outside the repository, where only you can read it.
  The admin page's **Download CSV** is a second, readable copy.

To restore from Railway's backups, use the same **Backups** tab. To restore a
copy kept off Railway, do it at a quiet hour, and redeploy straight after:

```sh
railway volume files --volume ucraft-volume upload --overwrite ../grantfest-backups/grantfest-2026-10-11.jsonl /grantfest/grantfest.jsonl
railway deployment redeploy --yes
```

Until the server restarts, it keeps the old state in memory. Anything it writes
in between lands on top of the copy and survives, because each line holds
whole records and the last one wins. Every payment made after the copy was
taken is then missing, and Click's cabinet is where to find them.

### Telegram from Railway

Railway's servers share their outgoing addresses, and Telegram has blocked them
before, from December 2025 to January 2026. If invites stop arriving and
`railway logs` shows the bot's calls to Telegram failing, payments are still
recorded. The server keeps retrying the links owed every ten minutes, and
sends them once Telegram answers again.

### Moving ucraft.uz to Railway

ucraft.uz still points at the VPS (`138.249.7.100`, nameservers at ahost.uz),
and the posters say ucraft.uz. To serve the site there from Railway:

1. In the service's **Settings → Networking**, add `ucraft.uz` as a custom
   domain. Hobby allows two per service, so `www.ucraft.uz` fits too. Railway
   then shows a `CNAME` target and a `TXT` record named `_railway-verify` to
   create.
2. ahost.uz cannot put a `CNAME` on the bare domain, and Railway offers no IP
   address for an `A` record. So either:
   - move the domain's DNS to a provider that flattens a `CNAME` at the apex.
     Cloudflare does, for free, but keep its proxy **off** (DNS only, the grey
     cloud). With the proxy on, Cloudflare sits in front of the site, and
     `X-Real-IP` becomes Cloudflare's address. Or
   - serve the site at `www.ucraft.uz`, which can carry a `CNAME`, and have the
     bare domain redirect there.
3. Settle the mail first. The zone has `MX 0 ucraft.uz` and
   `mail CNAME ucraft.uz` (§9), and repointing `ucraft.uz` moves both. Point
   `MX` at a host of its own before the move.
4. Once `https://ucraft.uz` serves the site, move everything to the new address
   together:

   ```sh
   npm run railway:env -- --site https://ucraft.uz
   npm run railway:deploy -- -m "Serve at ucraft.uz"
   npm run grantfest:bot-setup -- --site https://ucraft.uz --yes
   ```

   Then change Click's two URLs to `https://ucraft.uz/api/click/prepare` and
   `https://ucraft.uz/api/click/complete`.

Railway's own address keeps working after the move, so nothing breaks in
between.

### The camp on Railway

The camp's pages ship in the same build. Applications and receipt uploads
answer `410`, because the camp's registration is closed in
`src/config/camp.ts`, wherever the site runs. `LEADERBOARD_KEY` is not copied
to Railway, since the contest is over. So the leaderboard feed answers `503`,
and the leaderboard page says the board is unavailable.

---

## Before you announce the site

Submit a real application at <https://ucraft.uz/en/apply/self-funded> with your
own name and phone, and confirm all four: the receipt reaches the Telegram chat
as `🧾 RCP-XXXX`, the Application ID appears on the success page, a row lands in
the Sheet with that same reference in `ReceiptRef`, and the bot messages you.

You do not have to send USD 130 to run this. The gate is that *a file was
uploaded*, not that the money arrived — the server has no view of the bank
account, which is why the sheet says "Receipt uploaded — verify" rather than
"Paid". Upload any screenshot. That is also the shape of the abuse this design
accepts: somebody can submit with a picture of a cat, and the operator finds out
when they check the statement. Catching it earlier would mean an API into the
account, which does not exist here.

Then delete that row — **along with the two test rows already in the sheet,
`UCS-6WFA8A` and `UCS-YVQE9T`.** Every test row left behind is someone the team
will try to phone.
