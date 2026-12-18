#!/usr/bin/env bash
# Runs the many-match jump test for each page variant in one browser.
# Usage: DISPLAY=:93 bench/run-findsession.sh <chromium|firefox> <label=page?query>...
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p results/findsession
browser=$1; shift
for c in "$@"; do
  label=${c%%=*}; url=${c#*=}
  SHIFT=1 timeout 600 node bench/findsession.mjs "$browser" "$url" "results/findsession/$browser-$label.json" tyrell mangotrio 2>&1 | sed "s/^/[$label] /"
done
