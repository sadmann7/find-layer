#!/usr/bin/env bash
# Runs every app, size and browser in short exclusive batches, with and without find-layer.
# Usage: bench/everyday/sweep.sh <out.jsonl> <round> [build] [sizes] [browser:cpu...]
set -u
cd "$(dirname "$0")/../.."
out=$1; round=$2; build=${3:-new}; sizes=${4:-"500 2000 10000 20000"}
shift 4 2>/dev/null || shift $#
arms=${*:-"chromium:1 firefox:1 chromium:4"}
order="1 0"; [ $((round % 2)) = 0 ] && order="0 1"
batch=()
flush() {
  [ ${#batch[@]} = 0 ] && return
  HEAVY_COLAB=0 heavy --exclusive --timeout 840 xvfb-run -a -s "-screen 0 1400x1000x24" \
    node bench/everyday/run.ts "$out" "${batch[@]}"
  batch=()
}
for arm in $arms; do
  browser=${arm%%:*}; cpu=${arm#*:}
  for n in $sizes; do
    [ "$cpu" != 1 ] && [ "$n" != 2000 ] && [ "$n" != 20000 ] && continue
    for app in list grid table chat; do
      for fl in $order; do batch+=("$browser:$build:$app:$n:$fl:$cpu"); done
      per=4; [ "$cpu" != 1 ] && per=2
      [ ${#batch[@]} -ge $per ] && flush
    done
    flush
  done
done
