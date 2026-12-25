#!/usr/bin/env bash
# Sends the last commit to production. Railway is not connected to GitHub, so a push alone changes nothing there.
set -euo pipefail
cd "$(dirname "$0")/.."

[ -z "$(git status --porcelain)" ] || { echo "Commit the changes first: only the last commit is sent." >&2; exit 1; }
copy=$(mktemp -d)
trap 'rm -rf "$copy"' EXIT
git archive HEAD | tar -x -C "$copy"
cd "$copy"
npx --yes @railway/cli up . --path-as-root --ci --yes \
  --project efa037af-1a8f-404d-be54-33aed43c24ee --environment production --service Splittel < /dev/null
