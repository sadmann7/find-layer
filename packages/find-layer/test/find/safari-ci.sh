#!/usr/bin/env bash
# Temporary: times opening a 10,000 message chat on main and on this branch.
set -uo pipefail
cd "$(dirname "$0")/../../../.."
root=$PWD
sw_vers
git fetch -q --depth=1 origin main
git worktree add -q /tmp/main FETCH_HEAD
git -C /tmp/main log --oneline -1
git log --oneline -1
for dir in "$root" /tmp/main; do
  (
    cd "$dir"
    perl -0pi -e 's/count: 1_000,/count: 10_000,/' apps/docs/src/components/comparison-data.ts
    git diff --stat
    pnpm install --frozen-lockfile >/dev/null 2>&1
    pnpm turbo build --filter=docs >/tmp/build-$(basename "$dir").log 2>&1 || { echo "build failed in $dir"; tail -30 /tmp/build-$(basename "$dir").log; }
  )
done
(cd "$root/apps/docs" && pnpm exec next start -p 3100 >/tmp/branch.log 2>&1 &)
(cd /tmp/main/apps/docs && pnpm exec next start -p 3101 >/tmp/main.log 2>&1 &)
sleep 8
cd packages/find-layer
pnpm exec playwright install webkit chromium >/dev/null 2>&1
cp test/find/open-time.mjs bench/open-time.mjs 2>/dev/null || mkdir -p bench && cp test/find/open-time.mjs bench/open-time.mjs
node bench/open-time.mjs branch=http://localhost:3100/ main=http://localhost:3101/
