#!/usr/bin/env bash
# Finds a backup and downloads it into OUT_DIR, printing the file's path.
#
#   find-backup.sh WHICH OUT_DIR
#
# WHICH is "latest", a day ("2026-12-17": newest backup of that UTC day), or a
# full backup name ("db-backup-2026-12-17T1017Z"). Looks in this repo's GitHub
# Actions artifacts first (needs GH_TOKEN with actions:read), then in R2 if the
# R2_* variables are set.
set -euo pipefail

which="${1:-latest}"
out_dir="${2:-.}"
mkdir -p "$out_dir"
want="db-backup-"
if [ "$which" != "latest" ]; then want="db-backup-${which#db-backup-}"; fi
# Never pick the safety copies made just before a restore unless asked by name.
skip="db-backup-before-restore-"
if [[ "$want" == "$skip"* ]]; then skip="no-skip"; fi

artifacts="$(for page in 1 2 3 4 5; do
  gh api "repos/$GITHUB_REPOSITORY/actions/artifacts?per_page=100&page=$page" --jq '.artifacts[]'
done)"
pick="$(printf '%s\n' "$artifacts" | jq -sr --arg want "$want" --arg skip "$skip" '
  map(select(.expired | not)
      | select(.name | startswith($want))
      | select(.name | startswith($skip) | not))
  | sort_by(.created_at) | last // empty | "\(.id) \(.name)"')"

if [ -n "$pick" ]; then
  read -r id name <<<"$pick"
  echo "Using GitHub backup $name" >&2
  gh api "repos/$GITHUB_REPOSITORY/actions/artifacts/$id/zip" > "$out_dir/artifact.zip"
  unzip -oq "$out_dir/artifact.zip" -d "$out_dir" && rm "$out_dir/artifact.zip"
  ls "$out_dir"/*.dump.gpg | head -1
  exit 0
fi

if [ -n "${R2_BUCKET:-}" ]; then
  key="$(aws s3 ls "s3://$R2_BUCKET/db-backups/" --endpoint-url "$R2_ENDPOINT" \
    | awk '{print $4}' | grep "^$want" | grep -v "^$skip" | sort | tail -1 || true)"
  if [ -n "$key" ]; then
    echo "Using R2 backup $key" >&2
    aws s3 cp --only-show-errors "s3://$R2_BUCKET/db-backups/$key" "$out_dir/$key" --endpoint-url "$R2_ENDPOINT"
    echo "$out_dir/$key"
    exit 0
  fi
fi

echo "No backup found for '$which'." >&2
exit 1
