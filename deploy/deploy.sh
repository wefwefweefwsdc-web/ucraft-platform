#!/usr/bin/env bash
#
# Build here, ship the result. Run this on YOUR MACHINE, not on the server:
#
#   bash deploy/deploy.sh              # Git Bash, WSL, macOS or Linux
#
# This is the opposite of the usual "git pull && npm ci && npm run build on the
# box" recipe, and deliberately so. The target is a 1 vCPU / 957 MB machine that
# already serves 1600.uz, four Docker containers and six bots, with ~200 MB of
# RAM genuinely free and the disk at 88%. `next build` peaks near 1.5-2 GB; on
# that box it would thrash swap on the single core and take the live services
# down with it, and `npm ci` alone would not fit in the space that is left.
#
# So `output: 'standalone'` in next.config.ts emits a self-contained server —
# only the files the app actually imports, plus its own minimal node_modules and
# a plain server.js. Nothing is compiled on the server. The deploy is a tarball,
# an extract, and a systemctl restart.
#
# Prerequisites on the server, done once (see README.md): the `ucraft` user,
# /etc/ucraft.env, /etc/systemd/system/ucraft.service, and the nginx site. Since
# UCraft Grant Fest the unit must also carry StateDirectory= and
# GRANTFEST_DATA_DIR (README section 11); the first step below refuses to ship
# until it does.

set -euo pipefail

HOST=${UCRAFT_HOST:-138.249.7.100}
SSH_USER=${UCRAFT_SSH_USER:-root}
APP_DIR=/srv/ucraft
SITE_URL=${NEXT_PUBLIC_SITE_URL:-https://ucraft.uz}

# Not 3000, and the reason is worth the two lines.
#
# This box also runs a pm2-managed Next 14 app (`educoin-frontend`) that binds
# *:3000 and had been crash-looping every five seconds for two days, losing the
# race to us each time. On 20 August it won: the moment a deploy stopped ucraft,
# pm2 respawned it into the free port, and every ucraft start after that died
# with EADDRINUSE while systemd retried forever. The site 404'd for eight
# minutes and only nginx's proxy_pass pointed anywhere real.
#
# Loopback-only on a port nothing else wants is the fix. Change it here, in
# /etc/systemd/system/ucraft.service, and in the nginx site, or none of it works.
PORT=${UCRAFT_PORT:-3007}

cd "$(dirname "$0")/.."
STAGE=$(mktemp -d)
# Beside the stage, not inside it (tar would archive itself), and removed with
# it: a bundle left in the temp folder is a whole copy of the server.
BUNDLE="$STAGE.tar.gz"
trap 'rm -rf "$STAGE" "$BUNDLE"' EXIT

# Before the build, so a server that is not ready costs seconds, not minutes.
#
# Grant Fest keeps its registrations in /var/lib/ucraft, outside the app
# directory every deploy replaces, and only the unit can say so: systemd's
# StateDirectory= creates it (owned by ucraft, 0700, writable despite
# ProtectSystem=strict) and Environment= points GRANTFEST_DATA_DIR at it. An
# old unit means the app throws on the first registration. And EnvironmentFile
# beats Environment=, even with an empty value, so a GRANTFEST_DATA_DIR line in
# /etc/ucraft.env breaks it just as surely.
#
# The heredoc is quoted: nothing in it expands here, so it is plain bash on the
# server. It prints variable names and lengths, never a value.
echo "==> Checking the server ($HOST)"
ssh "$SSH_USER@$HOST" bash -s -- "$APP_DIR" <<'PREFLIGHT'
set -euo pipefail
APP_DIR=$1
ENV_FILE=/etc/ucraft.env
problems=0
problem() { echo "!! $*" >&2; problems=$((problems + 1)); }

if [ "$(systemctl show ucraft -p StateDirectory --value)" != ucraft ]; then
  problem "the loaded ucraft unit has no StateDirectory=ucraft. Install deploy/ucraft.service as /etc/systemd/system/ucraft.service, then: systemctl daemon-reload"
fi
case " $(systemctl show ucraft -p Environment --value) " in
  *" GRANTFEST_DATA_DIR=/var/lib/ucraft/grantfest "*) ;;
  *) problem "the loaded ucraft unit does not set GRANTFEST_DATA_DIR=/var/lib/ucraft/grantfest. Install deploy/ucraft.service, then: systemctl daemon-reload" ;;
esac

# The length of the value systemd will use for a name (its last assignment in
# the file, quotes removed). The value itself never leaves awk.
len() {
  awk -v k="$1" '
    { sub(/\r$/, "") }
    $0 ~ ("^[ \t]*" k "[ \t]*=") {
      v = $0
      sub(/^[^=]*=[ \t]*/, "", v)
      sub(/[ \t]+$/, "", v)
      if (v ~ /^".*"$/ || v ~ /^\047.*\047$/) v = substr(v, 2, length(v) - 2)
      n = length(v)
    }
    END { print n + 0 }' "$ENV_FILE"
}
# Missing values do not stop a deploy, but each one switches part of Grant Fest off.
need() { if [ "$(len "$1")" -eq 0 ]; then echo "   warning: $1 is empty in $ENV_FILE: $2" >&2; fi; }

if [ ! -r "$ENV_FILE" ]; then
  problem "$ENV_FILE is missing or unreadable"
else
  if grep -Eq '^[[:space:]]*GRANTFEST_DATA_DIR[[:space:]]*=' "$ENV_FILE"; then
    problem "$ENV_FILE has a GRANTFEST_DATA_DIR line. It overrides the unit (even when empty) and breaks every registration: delete it."
  fi
  for k in GRANTFEST_TELEGRAM_API GRANTFEST_INSECURE_COOKIES; do
    if [ "$(len "$k")" -gt 0 ]; then
      problem "$ENV_FILE sets $k, which is for local runs only: delete that line."
    fi
  done
  need CLICK_SECRET_KEY 'every Click payment is refused'
  need GRANTFEST_BOT_TOKEN 'no bot, so nobody gets a group invite'
  need GRANTFEST_BOT_USERNAME 'the site cannot link to the bot'
  need GRANTFEST_CHANNEL_ID 'paid registrants get no invite'
  need GRANTFEST_WEBHOOK_SECRET 'the bot webhook answers 404 to Telegram'
  need GRANTFEST_ADMIN_PASSWORD 'the admin page is switched off'
  need GRANTFEST_ADMIN_CHAT_IDS 'payment alerts go nowhere'
  n=$(len GRANTFEST_ADMIN_PASSWORD)
  if [ "$n" -gt 0 ] && [ "$n" -lt 12 ]; then
    echo "   warning: GRANTFEST_ADMIN_PASSWORD is under 12 characters, so the admin page stays switched off" >&2
  fi
  n=$(len GRANTFEST_EXPORT_KEY)
  if [ "$n" -gt 0 ] && [ "$n" -lt 24 ]; then
    echo "   warning: GRANTFEST_EXPORT_KEY is under 24 characters, so the Sheets export stays switched off" >&2
  fi
fi

# server.js loads every .env* beside it at startup, on top of the unit and
# /etc/ucraft.env: a stale one quietly adds whatever names they leave unset.
for f in "$APP_DIR"/.env*; do
  if [ -e "$f" ]; then
    problem "$f exists, and server.js would load it. Move it out of $APP_DIR (its settings belong in $ENV_FILE)."
  fi
done

if [ "$problems" -gt 0 ]; then
  echo "!! $problems problem(s) on the server. Nothing was built or shipped." >&2
  exit 1
fi
echo "    unit, state directory and $ENV_FILE look right"
PREFLIGHT

echo "==> Checking"
npm run typecheck
npm test -- --run

# The payment tutorials are somebody else's videos on somebody else's channel,
# and one of them was deleted between being supplied and being noticed. Nothing
# in the code changes when that happens — VideoSlot renders our own artwork over
# a play button and mounts the iframe only on click, so a dead guide is pixel
# identical to a live one until an applicant presses play. The deploy is the
# last moment we can still catch it, so it is checked here rather than left to
# whoever remembers. A network failure prints "?" and passes; only a deleted
# video or one whose title names the wrong payment method stops the ship.
npm run check:videos

echo "==> Building for $SITE_URL"
# NEXT_PUBLIC_* is inlined into the prerendered HTML at build time, not read at
# runtime — so building with the .env.local value bakes http://localhost:3000
# into every rel="canonical" and og:url on the site. It has to be set here.
NEXT_PUBLIC_SITE_URL="$SITE_URL" npm run build

# Grant Fest is the front page now (/ and /en redirect to /en/grantfest), so its
# canonical is the one to check. A prerendered page is checked before anything
# ships; a page rendered per request has no HTML yet, and is checked on the
# server after the restart (which happens either way).
CANONICAL='rel="canonical" href="https://ucraft.uz/en/grantfest"'
if [[ -f .next/server/app/en/grantfest.html ]]; then
  [[ "$(< .next/server/app/en/grantfest.html)" == *"$CANONICAL"* ]] \
    || { echo "!! canonical url is wrong — refusing to ship" >&2; exit 1; }
else
  echo "    /en/grantfest is rendered per request; its canonical is checked live after the restart"
fi

echo "==> Assembling"
cp -r .next/standalone/. "$STAGE/"
mkdir -p "$STAGE/.next"
cp -r .next/static "$STAGE/.next/static"
[ -d public ] && cp -r public "$STAGE/public"

# Two platform problems, both silent if you miss them.
#
# 1. sharp's binary is native. A Windows or macOS build traces in the wrong
#    @img/* package, which simply will not load on the server.
# 2. Tracing can place a SECOND sharp under node_modules/next/node_modules, and
#    Node resolves that one first from inside Next. It cost us an afternoon: the
#    site returned 200s and looked fine, but every width in every srcset came
#    back byte-identical, because Next catches a failed sharp load and quietly
#    serves the untouched original — a 251 KB JPEG where a 34 KB AVIF belonged.
#    Removing the nested copy lets resolution reach the real one.
rm -rf "$STAGE"/node_modules/@img/sharp-{win32,darwin}-* \
       "$STAGE"/node_modules/@img/sharp-libvips-{win32,darwin}-* \
       "$STAGE"/node_modules/next/node_modules/sharp \
       "$STAGE"/node_modules/next/node_modules/@img

# The last gate. Next copies .env and .env.production into .next/standalone
# when they exist, and server.js loads any .env* beside it, so this machine's
# settings would travel and then quietly apply on the server. Then: no secret
# value from the env files or this shell, and no server-only secret name in the
# browser bundle, may be anywhere in what ships. Names and paths are printed,
# never values.
rm -f "$STAGE"/.env*
echo "==> Checking for secrets"
node scripts/check-secrets.mjs .next/static .next/server "$STAGE" \
  || { echo "!! secret check failed — refusing to ship" >&2; exit 1; }

tar -czf "$BUNDLE" -C "$STAGE" .
echo "    $(du -h "$BUNDLE" | cut -f1)"

echo "==> Shipping to $HOST"
scp -q "$BUNDLE" "$SSH_USER@$HOST:/tmp/ucraft.tar.gz"

ssh "$SSH_USER@$HOST" bash -s <<REMOTE
set -euo pipefail
# .next/cache holds the optimised images; keeping it across deploys avoids
# re-encoding everything on one core the moment the site comes back up.
rm -rf $APP_DIR/.next/server $APP_DIR/.next/static $APP_DIR/server.js
tar -xzf /tmp/ucraft.tar.gz -C $APP_DIR
rm -f /tmp/ucraft.tar.gz

# The Linux sharp lives outside the traced tree (installed once, see README).
# Re-copy in case this bundle overwrote part of it.
[ -d /opt/sharp-linux/node_modules ] && cp -rn /opt/sharp-linux/node_modules/. $APP_DIR/node_modules/ || true

chown -R ucraft:ucraft $APP_DIR

# NOTE: the heredoc opening this block is unquoted, on purpose -- PORT and
# APP_DIR have to expand here, on the laptop, before the script is sent to the
# server. The price is that backticks in this body expand here too, comment or
# not: bash runs the whole heredoc through expansion long before anything in it
# is a comment. A backticked word in a remark on the line below spent one deploy
# quietly running systemctl on Windows and printing "command not found" into an
# otherwise clean deploy log. In this block, quote with single quotes only.
#
# 'systemctl restart' returning 0 means "systemd accepted the job", not "the new
# process is serving". On 20 August this script printed "==> Up" against a
# process that had been running since two deploys earlier: the restart never
# took, the health poll was answered by the old server reading the new HTML off
# disk, and the API route stayed on stale code for hours. So: capture the PID,
# require it to change, and require the unit to actually be active.
BEFORE=\$(systemctl show ucraft -p MainPID --value)
systemctl restart ucraft
sleep 2
AFTER=\$(systemctl show ucraft -p MainPID --value)

if [ "\$AFTER" = "\$BEFORE" ] || [ "\$AFTER" = "0" ]; then
  echo "!! ucraft did not come back (pid \$BEFORE -> \$AFTER). Logs:" >&2
  journalctl -u ucraft -n 30 --no-pager >&2
  exit 1
fi

# The health check asks for the Grant Fest page itself and wants exactly 200.
# / and /en are redirects now, and a redirect answers even when the page it
# points at is broken.
code=000
for i in \$(seq 1 30); do
  # A crash-looping unit answers nothing, but so does one that is merely slow.
  # Tell them apart, or a bind conflict looks like a cold start for 30s.
  if ! systemctl is-active --quiet ucraft; then
    echo "!! ucraft is not active. Logs:" >&2
    journalctl -u ucraft -n 30 --no-pager >&2
    exit 1
  fi
  code=\$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:$PORT/en/grantfest || true)
  if [ "\$code" = "200" ]; then
    echo "==> Up (pid \$AFTER, port $PORT)"
    page=\$(curl -s http://127.0.0.1:$PORT/en/grantfest || true)
    if [[ "\$page" != *'rel="canonical" href="https://ucraft.uz/en/grantfest"'* ]]; then
      echo "!! /en/grantfest is live WITHOUT the canonical https://ucraft.uz/en/grantfest (built with the wrong NEXT_PUBLIC_SITE_URL?). Fix and deploy again." >&2
      exit 1
    fi
    # Grant Fest's registrations file loads and its folder is writable. Anything
    # but 200 means a paid registration cannot be recorded, so this fails the
    # deploy rather than warning. The answer is a bare ok; the reason is logged.
    health=\$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:$PORT/api/grantfest/health || true)
    if [ "\$health" != "200" ]; then
      echo "!! /api/grantfest/health answered \$health: Grant Fest cannot store registrations. Logs:" >&2
      journalctl -u ucraft -n 20 --no-pager >&2
      exit 1
    fi
    echo "==> Grant Fest store: loads and is writable"
    # Prove the optimiser still works. A 200 is not enough — a fallback to the
    # original is also a 200. The content type is the actual signal. The probe
    # is a fixed public file at a default width, so neither a redirect nor a
    # change to the page's markup can turn it into a false alarm.
    ct=\$(curl -s -o /dev/null -w '%{content_type}' -H 'Accept: image/avif,image/webp,*/*' \
      'http://127.0.0.1:$PORT/_next/image?url=%2Fog.jpg&w=1080&q=75' || true)
    echo "==> image optimiser: \${ct:-no answer}"
    [ "\$ct" = "image/avif" ] || echo "!! expected image/avif — sharp is not being used" >&2
    exit 0
  fi
  sleep 1
done

echo "!! /en/grantfest did not answer 200 within 30s (last answer: \$code). Logs:" >&2
journalctl -u ucraft -n 40 --no-pager >&2
exit 1
REMOTE
