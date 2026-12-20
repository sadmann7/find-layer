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
cp -R site/lib bench/tmp/lib-branch
perl -0pi -e 's/!cutAll && reaches\b/!cutAll && reaches && !isWebKit/' "$core"
git diff --stat "$core"
(cd ../.. && pnpm turbo build --filter=find-layer >/dev/null 2>&1) || echo "build failed"
cp -R site/lib bench/tmp/lib-main
cmp bench/tmp/lib-main/app.js bench/tmp/lib-branch/app.js
cp bench/tmp/core.ts "$core"
export SAFARI_STEPS=2
for i in 1 2 3 4 5 6 7 8; do
  for layout in $([ $((i % 2)) = 1 ] && echo "branch main" || echo "main branch"); do
    [ "$SECONDS" -gt 1260 ] && break 2
    rm -rf site/lib && cp -R "bench/tmp/lib-$layout" site/lib
    echo "=== $layout $i"
    node test/find/safari.ts 10000 order,order own heights=1
  done
done
echo "took ${SECONDS} s"
