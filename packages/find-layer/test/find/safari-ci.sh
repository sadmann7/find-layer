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
core=src/core/text-layer.ts
cp "$core" bench/tmp/core.ts
run() { echo "=== $1"; shift; node test/find/safari.ts "$@"; }
rebuild() { git diff --stat "$core"; (cd ../.. && pnpm turbo build --filter=find-layer >/dev/null 2>&1) || echo "build failed"; }
old() { perl -0pi -e 's/!cutAll && reaches\b/!cutAll && reaches && !isWebKit/' "$core"; rebuild; }
new() { cp bench/tmp/core.ts "$core"; rebuild; }
run "three cells, 10k" 10000 drawn,edges
run "one cell, 10k" 10000 drawn,edges own cells=1
run "branch heights, 10k" 10000 order,drawn,edges own heights=1
old
run "main layout heights, 10k" 10000 order,drawn,edges own heights=1
run "main layout heights, 100k" 100000 drawn,edges own heights=1
new
run "branch heights, 100k" 100000 drawn,edges own heights=1
run "branch shadow heights, 10k" 10000 edges shadow heights=1
perl -pi -e 's/if \(!rowInView\(row\)\) scrollToRow\(row\)/if (!rowInView(row)) scrollToRow(row - (row % ROWS_PER_PARENT))/' "$core"
rebuild
run "wrong landing, 10k" 10000 drawn,edges own heights=1
echo "took ${SECONDS} s"
