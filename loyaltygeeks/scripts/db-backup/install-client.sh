#!/usr/bin/env bash
# Installs the Postgres client tools that match the server's version (pg_dump
# refuses to dump a newer server) and puts them first on PATH in GitHub Actions.
set -euo pipefail
. "$(dirname "$0")/common.sh"

if ! command -v psql >/dev/null; then
  sudo apt-get update -qq && sudo apt-get install -y -qq postgresql-client >/dev/null
fi

major="$(server_major)"
bin="/usr/lib/postgresql/$major/bin"
if [ ! -x "$bin/pg_dump" ]; then
  echo "Installing Postgres $major client tools"
  sudo apt-get install -y -qq postgresql-common >/dev/null
  sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y >/dev/null
  sudo apt-get install -y -qq "postgresql-client-$major" >/dev/null
fi

echo "Server is Postgres $major; using $bin"
if [ -n "${GITHUB_PATH:-}" ]; then echo "$bin" >> "$GITHUB_PATH"; fi
