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

SECONDS=0
node test/find/safari.ts "${ROWS:-100000}" "${SCENARIOS:-order,drawn,edges,deep,handoff}"
status=$?
# Rows of different heights, so hidden rows share parents as in a long chat.
node test/find/safari.ts "${CHAT_ROWS:-10000}" "${CHAT_SCENARIOS:-order,drawn,edges,mutate,scrollaway,deep,handoff}" own heights=1 || status=1
core=src/core/text-layer.ts
cp "$core" bench/tmp/core.ts
try() {
  echo "=== variant $1"
  git diff --stat "$core"
  (cd ../.. && pnpm turbo build --filter=find-layer >/dev/null 2>&1) || echo "build failed"
  node test/find/safari.ts 10000 "$2" own heights=1
  cp bench/tmp/core.ts "$core"
}
perl -0pi -e 's/!fixed && !cutAll && reaches\b/!fixed && !cutAll && reaches && !isWebKit/' "$core"
try "layout of main" order,drawn,edges,mutate,scrollaway,deep,handoff
perl -pi -e 's/if \(!rowInView\(row\)\) scrollToRow\(row\)/if (!rowInView(row)) scrollToRow(row - (row % ROWS_PER_PARENT))/' "$core"
try "wrong landing" order,drawn,edges,scrollaway,deep,handoff
echo "scenarios took ${SECONDS} s"
exit "$status"
