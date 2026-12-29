#!/usr/bin/env bash
# The Safari find bar job on a GitHub macOS runner: reports the versions,
# checks that screen capture and System Events answer, then runs the scenarios.
#
# Usage: bash test/find/safari-ci.sh [group|--groups].
# Without a group it runs everything. --groups prints the groups, one per line,
# and CI gives each its own Mac.
set -uo pipefail
cd "$(dirname "$0")/../.."

# Each run is a group, then the arguments for safari.ts. Groups are balanced by
# how long their runs take in CI.
runs=(
  "own ${ROWS:-100000} ${SCENARIOS:-order,drawn,edges,deep,handoff}"
  # Up to 100,000 cells, found rows also keep uneven columns in line.
  "own ${COLUMN_ROWS:-33000} order,edges,deep,filter,hide"
  # Rows of different heights, so hidden rows share parents as in a long chat.
  "heights ${CHAT_ROWS:-10000} ${CHAT_SCENARIOS:-order,drawn,edges,mutate,scrollaway,deep,handoff,filter} own heights=1"
  # Safari sometimes misses a text-fragment link to a chat, so "deep" isn't judged there.
  "chat-app ${WRAP_ROWS:-1000} order,drawn,edges,handoff chat"
  "chat-app 5000 filter chat"
  "chat-app 1000 order,drawn,handoff app-text"
  "chat-app 1000 order,handoff app-cells"
  # Above 100,000 cells, Safari only gets a row's cells once Find reaches it.
  "chat-app 40000 order shadow"
  "chat-app 10000 order lit"
)
groups=$(printf '%s\n' "${runs[@]}" | awk '!seen[$1]++ { print $1 }')

group=${1:-}
if [ "$group" = --groups ]; then
  echo "$groups"
  exit
fi
if [ -n "$group" ] && ! grep -qxF -- "$group" <<< "$groups"; then
  echo "Unknown group: $group" >&2
  exit 1
fi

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
status=0
for run in "${runs[@]}"; do
  read -r run_group rows scenarios list extra <<< "$run"
  if [ -n "$group" ] && [ "$run_group" != "$group" ]; then continue; fi
  # A list that draws its own cells. The runner only captures page text that
  # Safari draws without the GPU.
  if [[ "$list" == app-* ]]; then
    killall Safari
    defaults write com.apple.Safari WebKitPreferences.acceleratedDrawingEnabled -bool NO
  fi
  node test/find/safari.ts "$rows" "$scenarios" ${list:+"$list"} ${extra:+"$extra"} || status=1
done
echo "scenarios took ${SECONDS} s"
exit "$status"
