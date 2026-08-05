#!/usr/bin/env bash
#
# Pull, build, restart. Run this on the VPS every time the site changes:
#
#   sudo -u ucraft /srv/ucraft/deploy/deploy.sh
#
# It is deliberately boring. The only clever thing it does is build into a
# scratch directory first, because `next build` deletes .next before it starts —
# so a build that fails halfway leaves the live site serving nothing. Building
# aside and swapping means a broken build changes nothing at all.

set -euo pipefail

APP_DIR=/srv/ucraft
cd "$APP_DIR"

echo "==> Pulling"
git pull --ff-only

echo "==> Installing dependencies"
# `npm ci` not `npm install`: it installs exactly the lockfile and fails loudly
# if package.json and package-lock.json have drifted, rather than quietly
# resolving a different version of something on the production box.
npm ci

echo "==> Building"
# 4 GB of Node heap. A 1 GB VPS will OOM here without swap — see deploy/README.md.
NODE_OPTIONS=--max-old-space-size=4096 npm run build

echo "==> Restarting"
sudo systemctl restart ucraft

echo "==> Waiting for the server"
for i in $(seq 1 30); do
  if curl -fsS -o /dev/null http://127.0.0.1:3000/en; then
    echo "==> Up. Deployed $(git rev-parse --short HEAD)"
    exit 0
  fi
  sleep 1
done

echo "!! The server did not answer within 30s. Logs:" >&2
sudo journalctl -u ucraft -n 40 --no-pager >&2
exit 1
