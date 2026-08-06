# Running the site on the VPS

**The server side is done.** The site is built, uploaded, running under systemd
and being served by nginx at `138.249.7.100`. Everything in sections 0–4 below is
a record of what is already in place, not a to-do list.

**One thing is left, and only you can do it: change one DNS record** (§5). Until
then the domain still points at the old host, and HTTPS cannot be turned on
because Let's Encrypt validates by connecting to the domain.

---

## 0. The shape of it

```
        ucraft.uz  ──A record──▶  138.249.7.100
                                        │
                                  nginx :80/:443     shared with 1600.uz
                                        │
                                  node  :3000        loopback only
                                        │
                                 Google Sheets + Telegram
```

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

It typechecks, runs the tests, builds with `NEXT_PUBLIC_SITE_URL=https://ucraft.uz`,
refuses to ship if the canonical URL came out wrong, assembles the bundle, strips
the sharp landmines, ships ~12 MB, restarts, and waits for both a 200 and an
`image/avif` before reporting success.

`NEXT_PUBLIC_*` is inlined into the prerendered HTML **at build time** — it is
not read at runtime. Building with the `.env.local` value bakes
`http://localhost:3000` into every `rel="canonical"` and `og:url` on the site,
which is exactly why the script sets it explicitly and then greps for it.

The optimised-image cache in `.next/cache` is deliberately preserved across
deploys. A cold AVIF encode of the hero at 1920 px takes 3.8 seconds on this
core; re-encoding the whole set on every restart would be felt by the live sites.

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
ucraft.uz   nameserver = rdns1.ahost.uz      -> 138.249.7.100   ours
ucraft.uz   nameserver = rdns2.ahost.uz      -> 138.249.7.100   ours
ucraft.uz   nameserver = ns1.tildadns.com    -> 176.57.66.206   Tilda
ucraft.uz   nameserver = ns2.tildadns.com    -> 176.57.66.206   Tilda
```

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

### ⚠ One thing to decide before you change it

The zone also contains `@ MX 0 ucraft.uz` and `mail CNAME ucraft.uz`. Because the
MX points at the domain itself, **the moment the A record moves, mail addressed
to `anything@ucraft.uz` will be delivered to this VPS — which runs no mail
server, so it will bounce.**

If nobody uses an `@ucraft.uz` address this is dead configuration and does not
matter; the Public Offer names `ucraftuz@gmail.com`, so that is likely. But if
mail is in use, point the MX at the real mail host before moving the A record.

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
| Images are huge / blurry-slow on mobile | The sharp trap (§2). Check `curl -sI -H 'Accept: image/avif,image/webp,*/*' 'http://127.0.0.1:3000/_next/image?url=…&w=1080&q=78'` returns `image/avif`, not `image/jpeg`. |
| Applications submit but no sheet row | `journalctl -u ucraft -f`, then submit. Usually the Sheet is no longer shared with the service account. |
| The app is killed and restarts | It hit `MemoryMax=400M`. Check `journalctl -u ucraft \| grep -i oom` before raising it — 957 MB is shared with 1600.uz. |
| Certificate expired | `certbot renew && systemctl reload nginx` |
| `bad interpreter` on deploy.sh | Line endings — `sed -i 's/\r$//' deploy/deploy.sh` |

---

## Before you announce the site

Submit a real application at <https://ucraft.uz/en/apply/self-funded> with your
own name and phone, and confirm all three: the Application ID appears on the
success page, a row lands in the Sheet, and the Telegram bot messages you.

Then delete that row — **along with the two test rows already in the sheet,
`UCS-6WFA8A` and `UCS-YVQE9T`.** Every test row left behind is someone the team
will try to phone.
