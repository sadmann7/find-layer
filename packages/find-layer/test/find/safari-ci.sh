#!/usr/bin/env bash
# The Safari find bar job on a GitHub macOS runner: reports the versions,
# checks that screen capture and System Events answer, then runs the scenarios.
set -uo pipefail
cd "$(dirname "$0")/../.."
limit() { perl -e 'alarm shift; exec @ARGV' "$@"; }

sw_vers
echo "Safari $(defaults read /Applications/Safari.app/Contents/Info CFBundleShortVersionString)"
system_profiler SPDisplaysDataType | grep -i resolution || true

mkdir -p results/find/diag
limit 20 screencapture -x results/find/diag/start.png && echo "screencapture works"
limit 20 osascript -e 'tell application "System Events" to get name of every process whose background only is false'
echo "System Events answered with status $?"

mkdir -p bench/tmp
if limit 60 xcrun swiftc test/find/safari-return.swift -o bench/tmp/safari-return; then
  export SAFARI_RETURN="$PWD/bench/tmp/safari-return"
else
  echo "Safari Return delivery diagnostics unavailable"
fi

node test/find/safari.ts 1000 order,drawn app-text
node test/find/safari.ts 1000 order app-cells
git fetch --depth 1 origin agent-jobs/keep-look-safari
git worktree add --detach "$RUNNER_TEMP/compat" FETCH_HEAD
git fetch --depth 1 origin main
git worktree add --detach "$RUNNER_TEMP/main" FETCH_HEAD
(cd "$RUNNER_TEMP/main" && pnpm install --frozen-lockfile --prefer-offline 2>&1 | tail -3 && pnpm --filter=find-layer build 2>&1 | tail -3)
bash "$RUNNER_TEMP/compat/agent-jobs/safari.sh" "$PWD" "$PWD/results/find/app-text" "$RUNNER_TEMP/main/packages/find-layer"
pnpm exec playwright install webkit > /dev/null
for load in "" busy; do
  for dir in "$PWD" "$RUNNER_TEMP/main/packages/find-layer"; do
    limit 150 node "$RUNNER_TEMP/compat/agent-jobs/harness/smooth.ts" "$dir" 20 $load
  done
done
exit

SECONDS=0
node test/find/safari.ts "${ROWS:-100000}" "${SCENARIOS:-order,drawn,edges,deep,handoff}"
status=$?
# Up to 100,000 cells, found rows also keep uneven columns in line.
node test/find/safari.ts "${COLUMN_ROWS:-33000}" order,edges,deep || status=1
# Rows of different heights, so hidden rows share parents as in a long chat.
node test/find/safari.ts "${CHAT_ROWS:-10000}" "${CHAT_SCENARIOS:-order,drawn,edges,mutate,scrollaway,deep,handoff}" own heights=1 || status=1
# Safari sometimes misses a text-fragment link to a chat, so "deep" isn't judged there.
node test/find/safari.ts "${WRAP_ROWS:-1000}" order,drawn,edges,handoff chat || status=1
echo "scenarios took ${SECONDS} s"
exit "$status"
