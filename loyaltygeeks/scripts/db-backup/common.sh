#!/usr/bin/env bash
# Shared helpers for the database backup/restore scripts. Source, don't run.

# DATABASE_URL as pasted from Neon, cleaned up for pg_dump/pg_restore:
# - surrounding quotes removed (a common copy/paste slip)
# - the "-pooler" host swapped for the direct host, because pg_dump and
#   pg_restore need a real session, which Neon's pooler (PgBouncer) can't give.
db_url() {
  local url="${DATABASE_URL:?DATABASE_URL is not set}"
  url="${url#\"}"; url="${url%\"}"; url="${url#\'}"; url="${url%\'}"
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
