# Dev-only image, used by `docker compose -f infra/compose.yml up`.
#
# Production never builds from this file: the frontend ships as a Next.js static
# export (`output: "export"`) built in GitHub Actions and served by GitHub Pages
# (apex) and nginx on Lightsail (gradevitian./vrfbricks. subdomains).
#
# Build context is `frontend/` — same as the paths below.
FROM node:20-slim

# The predev hook runs ../scripts/*.mjs, which resolve backend/data/ and
# frontend/ from the repo root and date sitemap entries with `git log`. So the
# app sits at /repo/frontend, and compose mounts scripts/, backend/data/ and
# .git beside it. safe.directory because the mounted .git is not owned by root.
RUN apt-get update \
  && apt-get install -y --no-install-recommends git \
  && rm -rf /var/lib/apt/lists/* \
  && git config --system --add safe.directory /repo

WORKDIR /repo/frontend

# Copy manifests first so `npm ci` is cached independently of source changes.
COPY package.json package-lock.json* ./
RUN npm ci

COPY . .

EXPOSE 3000

CMD ["npm", "run", "dev", "--", "--hostname", "0.0.0.0", "--port", "3000"]
