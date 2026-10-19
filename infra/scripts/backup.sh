#!/usr/bin/env bash
# Backup analytics.db and content.db to S3. Keeps 7 days of history.
# Usage: bash /home/ubuntu/itsjaya/infra/scripts/backup.sh
# Cron:  0 2 * * * /bin/bash /home/ubuntu/itsjaya/infra/scripts/backup.sh >> /data/logs/backup.log 2>&1
set -euo pipefail

# Must match deploy.sh, which restores from this bucket. They used to default
# to different buckets, so an unset variable meant backups nobody restored.
S3_BUCKET="${ITSJAYA_BACKUP_BUCKET:-itsjaya-backups-analytics}"
TIMESTAMP=$(date +"%Y-%m-%d_%H-%M-%S")
CUTOFF=$(date -d '7 days ago' +%Y-%m-%d 2>/dev/null || date -v -7d +%Y-%m-%d)

# ── Helper: backup one DB file to a given S3 prefix ──────────────────────────
backup_db() {
  local db_path="$1"
  local s3_prefix="$2"
  local latest_name="$3"

  if [ ! -f "$db_path" ]; then
    echo "[backup] WARN: $db_path not found — skipping."
    return
  fi

  local db_file snapshot
  db_file=$(basename "$db_path")
  # The databases run in WAL mode while the app writes to them: copying the
  # .db file alone misses whatever is still in the -wal file and can catch a
  # page mid-write. SQLite's online backup API takes a consistent snapshot.
  snapshot="$(mktemp "/tmp/${db_file}.XXXXXX")"
  python3 - "$db_path" "$snapshot" <<'PY'
import sqlite3, sys
src = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
dst = sqlite3.connect(sys.argv[2])
src.backup(dst)
ok = dst.execute("PRAGMA integrity_check").fetchone()[0]
dst.close(); src.close()
sys.exit(0 if ok == "ok" else f"integrity_check: {ok}")
PY
  echo "[backup] Uploading $db_file ..."
  aws s3 cp "$snapshot" "s3://${S3_BUCKET}/${s3_prefix}/${TIMESTAMP}_${db_file}"
  aws s3 cp "$snapshot" "s3://${S3_BUCKET}/${s3_prefix}/${latest_name}"
  rm -f "$snapshot"
  echo "[backup] $db_file upload complete."

  echo "[backup] Pruning ${s3_prefix} backups older than $CUTOFF..."
  aws s3 ls "s3://${S3_BUCKET}/${s3_prefix}/" | while read -r line; do
    local file_date file_name
    file_date=$(echo "$line" | awk '{print $1}')
    file_name=$(echo "$line" | awk '{print $4}')
    if [[ "$file_name" == "$latest_name" ]]; then continue; fi
    if [[ "$file_date" < "$CUTOFF" ]]; then
      echo "[backup] Removing: ${s3_prefix}/${file_name}"
      aws s3 rm "s3://${S3_BUCKET}/${s3_prefix}/${file_name}"
    fi
  done
}

# ── Backup both databases ─────────────────────────────────────────────────────
backup_db "/data/analytics.db" "analytics_db" "latest_analytics.db"
backup_db "/data/content.db"   "content_db"   "latest_content.db"
backup_db "/data/gradevitian.db" "gradevitian_db" "latest_gradevitian.db"

echo "[backup] Done."
