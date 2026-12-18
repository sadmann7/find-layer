#!/usr/bin/env bash
# The perf pass's metrics at 100k and 1M rows: memory, find latency and the
# count settling, and jumps while the find bar holds a dense query.
# Usage: DISPLAY=:93 bench/perf.sh <out-dir, such as results/perf> [extra page params]
set -u
cd "$(dirname "$0")/.."
out=$1; extra=${2:-}
mkdir -p $out/findsession $out/latency
h() { ${BENCH_WRAP:-} timeout 3000 "$@"; }
for b in chromium firefox; do
  h node bench/memory.mjs $b $out/memory-$b.json layer-100k=layer.html?n=100000$extra layer-1m=layer.html?n=1000000\&row=16$extra 2>&1 | tail -2
  h node bench/latency.mjs $b $out/latency/$b mango""trio ${UISDK:+ui-sdk-100k=ui-sdk.html?n=100000} layer-100k=layer.html?n=100000$extra layer-1m=layer.html?n=1000000\&row=16$extra 2>&1 | tail -2
  for c in 100k=layer.html?n=100000$extra 1m=layer.html?n=1000000\&row=16$extra; do
    SHIFT=1 h node bench/findsession.mjs $b "${c#*=}" $out/findsession/$b-${c%%=*}.json ty""rell mango""trio 2>&1 | tail -3
  done
done
