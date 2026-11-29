# syntax=docker/dockerfile:1

# The whole ucraft.uz site — the camp pages and UCraft Grant Fest — as one
# Next.js standalone server, built and run by Railway.
#
# No secret ever enters this image. Railway hands service variables to a
# Dockerfile build only for the names declared with ARG, and the one ARG here,
# NEXT_PUBLIC_SITE_URL, is public by definition: Next inlines it into the
# browser bundle. CLICK_SECRET_KEY, the bot token and the admin password exist
# in the running container's environment and nowhere else — not in a layer,
# not in the image history.
#
# Build context: `npm run railway:deploy` uploads a staged copy holding only the
# files the build needs (see scripts/railway-deploy.mjs). .dockerignore repeats
# the same exclusions for anyone who builds straight from the repository.

FROM node:24-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:24-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Canonical URLs and Open Graph tags are baked in at build time; the server
# also reads the same variable at runtime for Click's return_url and the links
# the bot sends. Railway passes the service variable of this name.
ARG NEXT_PUBLIC_SITE_URL=https://ucraft.uz
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL}
# `prebuild` regenerates src/config/videos.generated.ts from public/videos.
RUN npm run build

FROM node:24-slim AS run
WORKDIR /app
# HOSTNAME: Docker sets it to the container id, and Next's standalone server
# binds to whatever it says — which would refuse Railway's proxy. PORT matches
# the target port of the service's Railway domain.
# KEEP_ALIVE_TIMEOUT: Node closes an idle connection after 5 s by default, and
# a proxy that reuses it at that moment loses the request — the classic
# sporadic 502. Railway does not document its own idle timeout towards the app
# (it closes idle client connections after 60 s), so 65 s leaves the closing to
# the proxy.
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=8080 \
    KEEP_ALIVE_TIMEOUT=65000
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
# Runs as root on purpose: Railway mounts the volume (/data, where Grant Fest
# keeps registrations and Click transactions) owned by root, and a non-root
# user could not write to it.
EXPOSE 8080
CMD ["node", "server.js"]
