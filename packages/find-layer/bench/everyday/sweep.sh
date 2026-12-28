#!/usr/bin/env bash
# Runs every app, size and browser with and without find-layer, one pair of
# fresh browsers per exclusive part of about five minutes or less.
# Usage: bench/everyday/sweep.sh <out.jsonl> <round> <build> <sizes> <browser:cpu>...
set -u
cd "$(dirname "$0")/../.."
out=$1; round=$2; build=$3; sizes=$4; shift 4
order="1 0"; [ $((round % 2)) = 0 ] && order="0 1"
part() {
  local steps=$1; shift
  local tag="$round|$steps|$*"
  grep -qxF "$tag" "$out.done" 2>/dev/null && return
  STEPS=$steps ROUND=$round HEAVY_COLAB=0 heavy --exclusive --timeout 420 \
    xvfb-run -a -s "-screen 0 1400x1000x24" node bench/everyday/run.ts "$out" "$@" &&
    echo "$tag" >>"$out.done"
}
for arm in "$@"; do
  browser=${arm%%:*}; cpu=${arm#*:}
  for n in $sizes; do
    for app in list grid table chat; do
      pair=()
      for fl in $order; do pair+=("$browser:$build:$app:$n:$fl:$cpu"); done
      if [ "$cpu" != 1 ] || [ "$n" -ge 10000 ]; then
        part load,scroll,rerender,edits "${pair[@]}"
        part find,remount "${pair[@]}"
      else
        part load,scroll,rerender,edits,find,remount "${pair[@]}"
      fi
    done
  done
done
