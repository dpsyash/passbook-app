#!/usr/bin/env bash
# Build locally and publish dist/ to the gh-build branch (orphan, force-pushed).
set -euo pipefail
cd "$(dirname "$0")/.."
BRANCH="${1:-gh-build}"
REMOTE_URL="$(git remote get-url origin)"
SRC="$(git rev-parse --short HEAD)"

npm run build

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
cp -R dist/. "$TMP/"
touch "$TMP/.nojekyll"
cp "$TMP/index.html" "$TMP/404.html"

cd "$TMP"
git init -q -b "$BRANCH"
git add -A
git commit -q -m "Build $(date -u +%Y-%m-%dT%H:%M:%SZ) from $SRC"
git push -f "$REMOTE_URL" "$BRANCH"
echo "Published dist to branch $BRANCH"
