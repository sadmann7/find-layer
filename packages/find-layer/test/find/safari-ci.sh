#!/usr/bin/env bash
# The Safari find bar job on a GitHub macOS runner: reports the versions,
# probes what WebDriver and System Events reach, then runs the scenarios.
set -uo pipefail
cd "$(dirname "$0")/../.."
limit() { perl -e 'alarm shift; exec @ARGV' "$@"; }

sw_vers
echo "Safari $(defaults read /Applications/Safari.app/Contents/Info CFBundleShortVersionString)"
system_profiler SPDisplaysDataType | grep -i resolution || true
sudo safaridriver --enable

mkdir -p results/find/diag
limit 20 screencapture -x results/find/diag/start.png && echo "screencapture works"
limit 20 osascript -e 'tell application "System Events" to get name of every process whose background only is false'
echo "System Events answered with status $?"

SECONDS=0
node test/find/safari.ts probe || true
echo "probe took ${SECONDS} s"

SECONDS=0
node test/find/safari.ts "${ROWS:-10000}" "${SCENARIOS:-order,drawn,edges,deep,handoff}"
status=$?
echo "scenarios took ${SECONDS} s"
exit "$status"
