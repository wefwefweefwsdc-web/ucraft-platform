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
# /etc/ucraft.env, /etc/systemd/system/ucraft.service, and the nginx site.

set -euo pipefail

HOST=${UCRAFT_HOST:-138.249.7.100}
SSH_USER=${UCRAFT_SSH_USER:-root}
APP_DIR=/srv/ucraft
SITE_URL=${NEXT_PUBLIC_SITE_URL:-https://ucraft.uz}

cd "$(dirname "$0")/.."
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

echo "==> Checking"
npm run typecheck
npm test -- --run

echo "==> Building for $SITE_URL"
# NEXT_PUBLIC_* is inlined into the prerendered HTML at build time, not read at
# runtime — so building with the .env.local value bakes http://localhost:3000
# into every rel="canonical" and og:url on the site. It has to be set here.
NEXT_PUBLIC_SITE_URL="$SITE_URL" npm run build

grep -q 'href="https://ucraft.uz/en"' .next/server/app/en.html \
  || { echo "!! canonical url is wrong — refusing to ship" >&2; exit 1; }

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

tar -czf "$STAGE/../ucraft.tar.gz" -C "$STAGE" .
BUNDLE="$STAGE/../ucraft.tar.gz"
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
systemctl restart ucraft

for i in \$(seq 1 30); do
  if curl -fsS -o /dev/null http://127.0.0.1:3000/en; then
    echo "==> Up"
    # Prove the optimiser still works. A 200 is not enough — a fallback to the
    # original is also a 200. The content type is the actual signal.
    ct=\$(curl -s -o /dev/null -w '%{content_type}' -H 'Accept: image/avif,image/webp,*/*' \
      "http://127.0.0.1:3000\$(curl -s http://127.0.0.1:3000/en \
        | grep -o '/_next/image?url=[^" ]*w=1080[^" ]*' | head -1 | sed 's/&amp;/\&/g')")
    echo "==> image optimiser: \$ct"
    [ "\$ct" = "image/avif" ] || echo "!! expected image/avif — sharp is not being used" >&2
    exit 0
  fi
  sleep 1
done

echo "!! No answer within 30s. Logs:" >&2
journalctl -u ucraft -n 40 --no-pager >&2
exit 1
REMOTE
