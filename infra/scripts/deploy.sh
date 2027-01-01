#!/usr/bin/env bash
# Zero-downtime blue-green deploy for itsjaya-backend.
# Called by GitHub Actions after git pull — do not run this before pulling.
#
# Two slots: blue on 127.0.0.1:8000, green on 127.0.0.1:8001. nginx proxies to
# whichever one /etc/nginx/itsjaya-upstream.conf names. A deploy starts the new
# image in the idle slot, waits for it to pass /ready, points nginx at it
# (a graceful reload: in-flight requests finish on the old workers), lets the
# old container drain, then stops it. The container that passed the readiness
# check is the one that serves traffic; nothing is restarted after the check.
#
# Local tags: :latest is the image serving traffic and :previous the one that
# served before it. They move only once the new container is ready and live,
# so a failed deploy leaves both naming known-good images.
#
#   ROLLBACK=1 bash deploy.sh   → same swap, using the :previous image (rollback.sh)
set -euo pipefail

ENV_FILE="/home/ubuntu/itsjaya.env"
IMAGE="itsjaya-backend"
GHCR_IMAGE="ghcr.io/sabarishreddy99/itsjaya-backend"
DATA_DIR="/data"
S3_BUCKET="${ITSJAYA_BACKUP_BUCKET:-itsjaya-backups-analytics}"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SITE_SRC="${REPO_DIR}/infra/nginx/api.jayaremala.com.conf"
SITE_DST="/etc/nginx/sites-available/api.jayaremala.com"
UPSTREAM_CONF="/etc/nginx/itsjaya-upstream.conf"
DRAIN_S="${DRAIN_S:-30}"   # SSE chat answers in flight get this long to finish
ROLLBACK="${ROLLBACK:-0}"
READY_TIMEOUT_S="${READY_TIMEOUT_S:-300}"   # a full re-embed plus waiting on the shared ingest lock
LOCK_FILE="/home/ubuntu/.itsjaya-deploy.lock"

log() { echo "[deploy] $*"; }

# One deploy or rollback at a time. Two runs that overlap each read the same
# live slot, and each later stops the container the other just made live.
exec 9>>"$LOCK_FILE"
if ! flock -n 9; then
  log "Another deploy or rollback holds ${LOCK_FILE}; waiting for it to finish..."
  flock 9
fi

# ── 0. Restore databases from S3 if missing ──────────────────────────────────
mkdir -p "$DATA_DIR"
restore_db() {  # file, s3 prefix, latest name
  local file="$1" prefix="$2" latest="$3"
  if [ ! -f "${DATA_DIR}/${file}" ]; then
    log "${file} not found — restoring from S3..."
    if aws s3 cp "s3://${S3_BUCKET}/${prefix}/${latest}" "${DATA_DIR}/${file}" 2>/dev/null; then
      log "${file} restored from S3."
    else
      log "No ${file} backup in S3 — starting fresh."
    fi
  fi
}
restore_db analytics.db   analytics_db   latest_analytics.db
restore_db content.db     content_db     latest_content.db
restore_db gradevitian.db gradevitian_db latest_gradevitian.db

# ── 1. Image ──────────────────────────────────────────────────────────────────
if [ "$ROLLBACK" = "1" ]; then
  if ! docker image inspect "${IMAGE}:previous" > /dev/null 2>&1; then
    log "ERROR: no :previous image to roll back to."
    exit 1
  fi
  RUN_IMAGE="${IMAGE}:previous"
  log "Rolling back to ${RUN_IMAGE}."
else
  log "Pulling image from GHCR..."
  if [ -n "${GHCR_TOKEN:-}" ] && [ -n "${GHCR_USER:-}" ]; then
    echo "$GHCR_TOKEN" | docker login ghcr.io -u "$GHCR_USER" --password-stdin
  fi
  docker pull "${GHCR_IMAGE}:latest"
  RUN_IMAGE="${GHCR_IMAGE}:latest"
fi

# ── 2. Which slot is live? ────────────────────────────────────────────────────
# First run after the switch to blue-green: no upstream file yet, and the old
# single container is on 8000, so blue is live.
ACTIVE_PORT="$(grep -oE '127\.0\.0\.1:800[01]' "$UPSTREAM_CONF" 2>/dev/null | head -1 | cut -d: -f2 || true)"
ACTIVE_PORT="${ACTIVE_PORT:-8000}"
if [ "$ACTIVE_PORT" = "8000" ]; then
  NEW_PORT=8001; NEW_NAME=itsjaya-backend-green
else
  NEW_PORT=8000; NEW_NAME=itsjaya-backend-blue
fi
log "Live on :${ACTIVE_PORT}; starting ${NEW_NAME} on :${NEW_PORT}."

# The image serving traffic now, read from its running container rather than a
# tag. It becomes :previous once the new container is live.
LIVE_IMAGE_ID=""
for c in $(docker ps -q --filter "publish=${ACTIVE_PORT}"); do
  LIVE_IMAGE_ID="$(docker inspect -f '{{.Image}}' "$c")"
done

# Anything left in the idle slot (a failed earlier deploy) goes first.
docker rm -f "$NEW_NAME" 2>/dev/null || true
for c in $(docker ps -aq --filter "publish=${NEW_PORT}"); do docker rm -f "$c" >/dev/null || true; done

# ── 3. Start the new container on the idle slot (loopback only) ──────────────
docker run -d \
  --name "$NEW_NAME" \
  --restart unless-stopped \
  --stop-timeout 30 \
  --env-file "$ENV_FILE" \
  -e RUNTIME_DATA_DIR=/data/runtime \
  -v "${DATA_DIR}:/data" \
  -p "127.0.0.1:${NEW_PORT}:8000" \
  --log-driver json-file \
  --log-opt max-size=10m \
  --log-opt max-file=3 \
  "$RUN_IMAGE"

# ── 4. Readiness — /ready is 503 until the DBs and Chroma open and the ───────
#    startup ingest (index, BM25, graph) has finished
log "Waiting up to ${READY_TIMEOUT_S}s for ${NEW_NAME} to pass /ready..."
READY=0
START_S=$SECONDS
while [ $((SECONDS - START_S)) -lt "$READY_TIMEOUT_S" ]; do
  CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:${NEW_PORT}/ready" || true)"
  if [ "$CODE" = "200" ]; then
    READY=1
    log "Ready after $((SECONDS - START_S))s."
    break
  fi
  # A rollback can land on an image built before /ready existed; only /health
  # can gate that one.
  if [ "$ROLLBACK" = "1" ] && [ "$CODE" = "404" ] \
     && curl -sf --max-time 5 "http://127.0.0.1:${NEW_PORT}/health" > /dev/null 2>&1; then
    READY=1
    log "Image predates /ready; passed /health after $((SECONDS - START_S))s."
    break
  fi
  sleep 5
done
if [ "$READY" -eq 0 ]; then
  log "ERROR: ${NEW_NAME} never became ready. The live container and the tags are untouched."
  curl -s --max-time 5 "http://127.0.0.1:${NEW_PORT}/ready" || true
  docker logs "$NEW_NAME" --tail 40 || true
  docker rm -f "$NEW_NAME" || true
  exit 1
fi

# ── 5. Point nginx at the new slot ───────────────────────────────────────────
# The site config comes from the repo (it includes the upstream file). Both
# files are backed up first; if `nginx -t` rejects the result, both go back and
# the new container is removed, leaving the live one serving.
SITE_BAK="$(mktemp)"; UP_BAK="$(mktemp)"
sudo cp "$SITE_DST" "$SITE_BAK" 2>/dev/null || true
sudo cp "$UPSTREAM_CONF" "$UP_BAK" 2>/dev/null || : > "$UP_BAK"
sudo cp "$SITE_SRC" "$SITE_DST"
sudo ln -sf "$SITE_DST" /etc/nginx/sites-enabled/api.jayaremala.com
echo "server 127.0.0.1:${NEW_PORT} max_fails=0;" | sudo tee "$UPSTREAM_CONF" > /dev/null
if sudo nginx -t 2>/dev/null; then
  sudo systemctl reload nginx
  log "nginx now proxies to :${NEW_PORT}."
else
  log "ERROR: nginx rejected the new config — restoring it."
  sudo nginx -t || true
  [ -s "$SITE_BAK" ] && sudo cp "$SITE_BAK" "$SITE_DST"
  if [ -s "$UP_BAK" ]; then sudo cp "$UP_BAK" "$UPSTREAM_CONF"; else sudo rm -f "$UPSTREAM_CONF"; fi
  docker rm -f "$NEW_NAME" || true
  exit 1
fi
rm -f "$SITE_BAK" "$UP_BAK"

# ── 6. Retag, now that the new container is ready and live ──────────────────
# A deploy moves the image it replaced to :previous, unless it re-ran the live
# image, which would leave rollback nothing different to go to. A rollback drops
# :previous instead: the image it replaced is the one being rolled back, so it
# must not become the next rollback target.
NEW_IMAGE_ID="$(docker inspect -f '{{.Image}}' "$NEW_NAME")"
docker tag "$NEW_IMAGE_ID" "${IMAGE}:latest"
if [ "$ROLLBACK" = "1" ]; then
  docker rmi "${IMAGE}:previous" > /dev/null || true
elif [ -n "$LIVE_IMAGE_ID" ] && [ "$LIVE_IMAGE_ID" != "$NEW_IMAGE_ID" ]; then
  docker tag "$LIVE_IMAGE_ID" "${IMAGE}:previous"
fi

# ── 7. Drain, then stop the old container(s) ─────────────────────────────────
log "Draining :${ACTIVE_PORT} for ${DRAIN_S}s..."
sleep "$DRAIN_S"
OLD="$(docker ps -aq --filter "publish=${ACTIVE_PORT}")"
# The pre-blue-green container was named itsjaya-backend.
LEGACY="$(docker ps -aq --filter "name=^itsjaya-backend$")"
for c in $OLD $LEGACY; do
  docker stop -t 30 "$c" >/dev/null 2>&1 || true
  docker rm "$c" >/dev/null 2>&1 || true
done

# ── 8. Prune dangling images, keep :previous ─────────────────────────────────
docker image prune -f
log "Deploy complete: ${NEW_NAME} is live on :${NEW_PORT}."
