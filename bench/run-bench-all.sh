#!/usr/bin/env bash
# Benchmarks find-layer against UI SDK's findable virtualizer and a plain
# virtual list with no find support: build, memory, scrolling, find latency,
# and jumps while the find bar holds 12,500 matches.
# Usage: DISPLAY=:93 bench/run-bench-all.sh [stage...]
set -u
cd "$(dirname "$0")/.."
if [ -z "${DISPLAY:-}" ]; then
  echo "Set DISPLAY to an X server such as Xvfb, for example: DISPLAY=:93 npm run bench" >&2
  exit 1
fi
out=results/bench
mkdir -p $out/findsession $out/latency
h() { ${BENCH_WRAP:-} timeout 3000 "$@"; }
stages=${*:-"memory findsession latency"}
for stage in $stages; do
  for b in chromium firefox; do
    case $stage in
      memory)
        echo "== memory $b"
        h node bench/memory.mjs $b $out/memory-$b.json \
          plain-100k=plain.html?n=100000 layer-100k=layer.html?n=100000 layer-all-100k=layer.html?n=100000\&split=all ui-sdk-100k=ui-sdk.html?n=100000 \
          plain-1m=plain.html?n=1000000\&row=16 layer-1m=layer.html?n=1000000\&row=16 2>&1 | tail -8 ;;
      findsession)
        for c in plain=plain.html?n=100000 layer-lazy=layer.html?n=100000\&merge=lazy layer-eager=layer.html?n=100000\&merge=eager layer-never=layer.html?n=100000\&merge=never layer-all=layer.html?n=100000\&split=all grid-onhide=proto-grid.html?n=100000 ui-sdk=ui-sdk.html?n=100000; do
          label=${c%%=*}; url=${c#*=}
          echo "== findsession $b $label"
          SHIFT=1 h node bench/findsession.mjs $b "$url" $out/findsession/$b-$label.json ty""rell mango""trio 2>&1 | tail -6
        done ;;
      latency)
        echo "== latency $b"
        h node bench/latency.mjs $b $out/latency/$b mango""trio layer-100k=layer.html?n=100000 ui-sdk-100k=ui-sdk.html?n=100000 layer-1m=layer.html?n=1000000\&row=16 2>&1 | tail -8 ;;
    esac
  done
done
