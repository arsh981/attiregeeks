#!/usr/bin/env bash
# Restores a backup made by backup.sh into DATABASE_URL, replacing what's there.
#
#   DATABASE_URL=... BACKUP_PASSPHRASE=... restore.sh FILE.dump.gpg [loyalty|signage|everything]
#
#   loyalty     LoyaltyGeeks only: schemas "public" and "drizzle" (default)
#   signage     SignageGeeks only: schema "signage"
#   everything  the whole database
#
# Runs in one transaction: if anything fails, nothing changes.
set -euo pipefail
. "$(dirname "$0")/common.sh"

file="${1:?usage: restore.sh FILE.dump.gpg [loyalty|signage|everything]}"
what="${2:-loyalty}"

case "$what" in
  loyalty) schemas=(--schema=public --schema=drizzle) ;;
  signage) schemas=(--schema=signage) ;;
  everything) schemas=() ;;
  *) echo "Unknown choice '$what' (use loyalty, signage or everything)." >&2; exit 1 ;;
esac

plain="$file"
if [[ "$file" == *.gpg ]]; then
  need_passphrase
  plain="$(mktemp)"
  trap 'rm -f "$plain"' EXIT
  printf '%s' "$BACKUP_PASSPHRASE" | gpg --batch --yes --quiet --pinentry-mode loopback \
    --passphrase-fd 0 --decrypt --output "$plain" "$file"
fi

pg_restore --clean --if-exists --no-owner --no-privileges \
  --single-transaction --exit-on-error "${schemas[@]}" \
  --dbname "$(db_url)" "$plain"

echo "Restored '$what' from $(basename "$file")"
