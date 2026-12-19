#!/usr/bin/env bash
# Interleaved A/B of jumps under an open find bar: the build in
# bench/fixtures/lib-base (copy bench/fixtures/lib there after building the base) against the
# current bench/fixtures/lib, several rounds.
# Usage: DISPLAY=:93 bench/ab.sh <out-dir, such as results/ab> <rounds> <browser:size>...
set -u
cd "$(dirname "$0")/.."
sed 's#"./lib/find-layer#"./lib-base/find-layer#g' bench/fixtures/layer.html > bench/fixtures/layer-base.html
out=$1; rounds=$2; shift 2
mkdir -p $out
for r in $(seq 1 $rounds); do
  for combo in "$@"; do
    b=${combo%%:*}; size=${combo#*:}
    q="n=100000"; [ $size = 1m ] && q="n=1000000&row=16"
    for v in base new; do
      page=layer.html; [ $v = base ] && page=layer-base.html
      SHIFT=1 ${BENCH_WRAP:-} timeout 3000 node bench/findsession.ts $b "$page?$q" $out/$b-$size-$v-$r.json ty""rell mango""trio >/dev/null 2>&1
    done
  done
done
