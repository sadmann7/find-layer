#!/usr/bin/env bash
# Runs the real find bar harness over every browser, size and list, one run
# at a time. Set BENCH_WRAP to prefix each run with a job queue or nice.
# Usage: DISPLAY=:93 bench/run-find-all.sh [stage...]
set -u
cd "$(dirname "$0")/.."
run() { echo "== $*"; ${BENCH_WRAP:-} timeout 1500 node test/find/run.mjs "$@" 2>&1 | grep -E "PASS|FAIL|ERROR|passed|pageerror|jumps"; }
stages=${*:-"full adapters sizes"}
for stage in $stages; do
  case $stage in
    full)
      for b in chromium firefox; do run $b 100000 all; done ;;
    adapters)
      for b in chromium firefox; do for l in tanstack virtua react-window; do run $b 100000 order,mutate,deep $l; done; done ;;
    sizes)
      for b in chromium firefox; do run $b 10000 order,drawn,edges,many,deep; run $b 1000000 order,many,deep; done ;;
  esac
done
