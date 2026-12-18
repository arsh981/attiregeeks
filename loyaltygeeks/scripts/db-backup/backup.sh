#!/usr/bin/env bash
# Dumps the whole database (LoyaltyGeeks "public" + "drizzle" schemas and the
# SignageGeeks "signage" schema) and encrypts it with BACKUP_PASSPHRASE.
#
#   DATABASE_URL=... BACKUP_PASSPHRASE=... backup.sh OUT_DIR [PREFIX]
#
# Writes OUT_DIR/<PREFIX>-<UTC time>.dump.gpg and prints its path. In GitHub
# Actions it also sets the step outputs "file" and "name".
set -euo pipefail
. "$(dirname "$0")/common.sh"
need_passphrase

out_dir="${1:-.}"
prefix="${2:-db-backup}"
stamp="$(date -u +%Y-%m-%dT%H%MZ)"
name="$prefix-$stamp"
mkdir -p "$out_dir"
plain="$(mktemp)"
trap 'rm -f "$plain"' EXIT

pg_dump --format=custom --no-owner --no-privileges --file "$plain" "$(db_url)"

# Sanity check: the dump must be readable and contain table data.
tables="$(pg_restore --list "$plain" | grep -c ' TABLE DATA ' || true)"
if [ "$tables" -eq 0 ]; then
  echo "The dump has no table data; refusing to keep it." >&2
  exit 1
fi

file="$out_dir/$name.dump.gpg"
printf '%s' "$BACKUP_PASSPHRASE" | gpg --batch --yes --quiet --pinentry-mode loopback \
  --passphrase-fd 0 --symmetric --cipher-algo AES256 --output "$file" "$plain"

echo "Backed up $tables tables to $file ($(du -h "$file" | cut -f1))"
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  { echo "file=$file"; echo "name=$name"; } >> "$GITHUB_OUTPUT"
fi
