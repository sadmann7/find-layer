#!/usr/bin/env bash
# The 100,000-row comparison, split so one queue turn stays under five minutes.
# Usage: run-large.sh <out-dir> <heavy or env>
set -uo pipefail
cd "$(dirname "$0")/../.."
out=$1
turn=$2
trial() { # round browser fit limit variants...
  local round=$1 browser=$2 fit=$3 limit=$4
  shift 4
  local cases=()
  for v in "$@"; do cases+=("$v=variant=$v&n=100000&fit=$fit"); done
  START=$round LIMIT=$limit timeout 290 xvfb-run -a -s "-screen 0 1400x1000x24" \
    node bench/wrapped/cost.ts "$browser" "$out/cost-100k-fit$fit-$browser.jsonl" 1 "${cases[@]}"
}
both() {
  trial "$1" "$2" 1 45000 pr52 pr52-flat nested nested-flat text-flat
  trial "$1" "$2" 0 45000 none pr52 pr52-flat nested nested-flat text-flat
}
export out
export -f trial both
for round in 1 2 3; do
  for browser in chromium firefox; do
    $turn timeout 300 bash -c "both $round $browser"
  done
done
for fit in 0 1; do
  for browser in chromium firefox; do
    $turn timeout 300 bash -c "trial 1 $browser $fit 200000 today"
  done
done
echo finished
