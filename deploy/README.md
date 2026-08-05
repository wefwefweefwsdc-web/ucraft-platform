# Putting the site on your VPS

Written to be followed line by line. Every command that starts with `$` is typed
on the VPS after you SSH in; anything else is on your own computer.

You need three things before starting:

1. The VPS **IP address** and the **root password** (or SSH key) your provider gave you.
2. Access to the **DNS panel for ucraft.uz** — the same place you renewed the domain.
3. The `/etc/ucraft.env` values: the Google service-account key, the Sheet ID, and
   the Telegram bot token. See [`ucraft.env.example`](ucraft.env.example).

Total time is about 30 minutes, most of it waiting for DNS.

---

## 0. What the finished shape looks like

```
        ucraft.uz  ──DNS A record──▶  your VPS
                                          │
                                    nginx :443  ── TLS, from Let's Encrypt
                                          │
                                    node  :3000 ── Next.js, loopback only
                                          │
                                   Google Sheets + Telegram
```

Only nginx faces the internet. The Node process listens on `127.0.0.1` and cannot
be reached from outside — that is deliberate, and it is why the systemd unit sets
`HOSTNAME=127.0.0.1`.

---

## 1. Take the domain back from Tilda (do this first — DNS is slow)

**Read this section before touching anything.** ucraft.uz is not currently
pointed at Tilda by an A record you can simply edit — its *nameservers* are
delegated to Tilda, which is a different and more complete handover:

```
$ nslookup -type=NS ucraft.uz 8.8.8.8
ucraft.uz   nameserver = ns1.tildadns.com
ucraft.uz   nameserver = ns2.tildadns.com

$ curl -sI https://ucraft.uz/
HTTP/2 402
x-tilda-server: 30
<title>402 Please renew your subscription.</title>
```

Two things follow from that.

The domain is **ours** — it is registered in our own registrar account and paid
through 22 January 2027. Tilda never owned it; a Tilda subscription was only ever
hosting. Letting the subscription lapse does not put the domain at risk.

But while the NS records point at `tildadns.com`, **Tilda answers every DNS query
for this domain**, and the registrar's own DNS zone editor is bypassed entirely —
any A record entered there is ignored. So the first move is not "edit the A
record", it is "take the delegation back".

Right now anyone who types ucraft.uz gets Tilda's *402 Please renew your
subscription* page. Worth knowing if the domain is already on a poster.

### What to do, in the registrar panel (not in Tilda)

1. Find the **NS / nameservers / "DNS servers"** setting for ucraft.uz.
2. Replace `ns1.tildadns.com` and `ns2.tildadns.com` with either the registrar's
   own default nameservers, or your VPS provider's DNS (Hetzner, DigitalOcean and
   Contabo all offer free DNS hosting — either is fine, just pick one and put the
   records in the same place).
3. **Then** create the two records, in whichever DNS is now authoritative:

| Type | Name | Value | TTL |
| --- | --- | --- | --- |
| A | `@` | your VPS IP | 600 |
| A | `www` | your VPS IP | 600 |

Nothing needs to be cancelled or unlinked on the Tilda side, and there is no
release request to file — changing the delegation at the registrar is the whole
operation.

An NS change propagates more slowly than an A record: allow a few hours, and up
to 24 before assuming something is wrong. Check from your own machine:

```
nslookup -type=NS ucraft.uz 8.8.8.8     # must no longer say tildadns.com
nslookup ucraft.uz 8.8.8.8              # must answer with your VPS IP
```

Both have to be right before you continue — query `8.8.8.8` explicitly, because
your own machine will happily serve you a cached answer from before the change.

**Do not run certbot in step 5 until they are.** Let's Encrypt verifies by
connecting to the domain; while it still resolves to Tilda it will connect to
Tilda, fail, and each failure counts against a rate limit of 5 per hour.

---

## 2. Prepare the server

SSH in:

```
ssh root@YOUR_VPS_IP
```

Install what we need. (Ubuntu 22.04 / 24.04 — for Debian the commands are the same.)

```
$ apt update && apt upgrade -y
$ apt install -y nginx git curl ufw

# Node 20. The version in Ubuntu's own repository is too old for Next 15.
$ curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
$ apt install -y nodejs
$ node -v          # must print v20.x or higher
```

Firewall — SSH and web only:

```
$ ufw allow OpenSSH
$ ufw allow 'Nginx Full'
$ ufw --force enable
```

**If your VPS has 1 GB of RAM**, add swap now or the build will be killed
halfway through with no useful error:

```
$ fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
$ echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

Create the user the site runs as. It owns nothing else on the box, so a problem
in the website cannot become a problem with the server:

```
$ adduser --system --group --home /srv/ucraft ucraft
```

---

## 3. Get the code onto the server

**Option A — GitHub (recommended).** Updating later becomes one command.

On your own computer, create an empty **private** repository at
<https://github.com/new> (private matters — this repo holds the applicant
pipeline), then:

```
git remote add origin https://github.com/YOUR_NAME/ucraft.git
git push -u origin main
```

On the VPS:

```
$ git clone https://github.com/YOUR_NAME/ucraft.git /srv/ucraft
$ chown -R ucraft:ucraft /srv/ucraft
```

**Option B — no GitHub.** Copy the folder straight across from your computer.
From PowerShell in `C:\Users\hp\Desktop\RISEWEB`:

```
scp -r . root@YOUR_VPS_IP:/srv/ucraft
```

This uploads `node_modules` too and is slow; Option A is genuinely easier the
second time you deploy. `deploy.sh` assumes Option A.

---

## 4. Secrets

```
$ cp /srv/ucraft/deploy/ucraft.env.example /etc/ucraft.env
$ nano /etc/ucraft.env          # fill in every blank
$ chown root:root /etc/ucraft.env && chmod 600 /etc/ucraft.env
```

`chmod 600` means only root can read it. That file contains the key that can read
every applicant's phone number — it does not belong anywhere else, and never in
the repository.

> **Before real applications arrive, both credentials still need rotating.** They
> were pasted into a chat transcript, so treat them as public: delete
> service-account key `6cac67c6…` in Google Cloud → Credentials → `ucraft-forms`
> → Keys and add a new one, and `/revoke` the bot token with @BotFather. Put the
> replacements straight into `/etc/ucraft.env`.

---

## 5. Build, run, and turn on HTTPS

```
$ su - ucraft -s /bin/bash
$ cd /srv/ucraft && npm ci && npm run build
$ exit
```

Install the service and the web server config:

```
$ cp /srv/ucraft/deploy/ucraft.service /etc/systemd/system/
$ systemctl daemon-reload && systemctl enable --now ucraft
$ systemctl status ucraft        # should say "active (running)"

$ cp /srv/ucraft/deploy/nginx-ucraft.conf /etc/nginx/sites-available/ucraft.uz
$ ln -s /etc/nginx/sites-available/ucraft.uz /etc/nginx/sites-enabled/
$ rm -f /etc/nginx/sites-enabled/default
$ nginx -t && systemctl reload nginx
```

At this point <http://ucraft.uz> should load, without the padlock. Now add the
certificate:

```
$ apt install -y certbot python3-certbot-nginx
$ certbot --nginx -d ucraft.uz -d www.ucraft.uz
```

Answer its questions: your email, agree to the terms, and choose **redirect** so
`http://` sends people to `https://`. Renewal is automatic — certbot installs its
own timer. Confirm with `certbot renew --dry-run`.

Visit <https://ucraft.uz>. Done.

---

## 6. Updating the site afterwards

From your computer: `git push`. Then on the VPS:

```
$ sudo -u ucraft /srv/ucraft/deploy/deploy.sh
```

That pulls, rebuilds, restarts, and waits for the site to answer before it
reports success. If the build fails the live site keeps serving the previous
version.

---

## When something is wrong

| Symptom | What to run |
| --- | --- |
| Site does not load at all | `systemctl status ucraft` and `journalctl -u ucraft -n 50` |
| **502 Bad Gateway** | Node is down or not on port 3000 — `systemctl restart ucraft` |
| Applications submit but no sheet row | `journalctl -u ucraft -f`, then submit — the Google error prints there. Usually the Sheet is not shared with the service account. |
| Certificate expired | `certbot renew` then `systemctl reload nginx` |
| Build killed with no message | Out of memory. Add the swap file from step 2. |
| `bad interpreter: No such file` on deploy.sh | Line endings. `sed -i 's/\r$//' deploy/deploy.sh` |

Logs live in `journalctl -u ucraft`. Nothing is written to a file, so there is no
log directory to clear out.

---

## One thing to check before you announce the site

Submit a real application through <https://ucraft.uz/en/apply/self-funded>, using
your own name and phone. Confirm all three of:

- the Application ID appears on the success page,
- a row lands in the Google Sheet,
- the Telegram bot messages you.

Then delete that row. Every test row left in the sheet is someone the team will
try to phone.
