#!/usr/bin/env bash
# Shared helpers for the database backup/restore scripts. Source, don't run.

# DATABASE_URL as pasted from Neon/Vercel, cleaned up for pg_dump/pg_restore:
# - only the postgres:// URL is kept, so a pasted `DATABASE_URL="..."` line,
#   quotes or stray spaces/newlines don't break it
# - the "-pooler" host swapped for the direct host, because pg_dump and
#   pg_restore need a real session, which Neon's pooler (PgBouncer) can't give.
db_url() {
  local url
  url="$(printf '%s' "${DATABASE_URL:?DATABASE_URL is not set}" \
    | grep -oE "postgres(ql)?://[^\"' [:space:]]+" | head -1 || true)"
  if [ -z "$url" ]; then
    echo "The database URL secret doesn't contain a postgresql:// address." >&2
    exit 1
  fi
  printf '%s' "$url" | sed -E 's#(@[^/:]+)-pooler\.#\1.#'
}

# Major version of the server, e.g. 17.
server_major() {
  psql "$(db_url)" -Atc "show server_version_num" | cut -c1-2
}

need_passphrase() {
  if [ -z "${BACKUP_PASSPHRASE:-}" ]; then
    echo "BACKUP_PASSPHRASE is not set." >&2
    exit 1
  fi
}
