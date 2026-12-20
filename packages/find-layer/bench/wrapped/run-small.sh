#!/usr/bin/env bash
# The 10,000-row comparison, three alternating rounds per browser and bubble style.
# Usage: run-small.sh <out-dir>
set -uo pipefail
cd "$(dirname "$0")/../.."
for round in 1 2 3; do
  for fit in 1 0; do
    for browser in chromium firefox; do
      while pgrep -u "$USER" -f "node bench/wrapped/cost.ts.*n=100000" > /dev/null; do sleep 5; done
      cases=()
      for v in none today today-flat pr52 pr52-flat nested nested-flat text-flat; do
        cases+=("$v=variant=$v&n=10000&fit=$fit")
      done
      START=$round timeout 300 xvfb-run -a -s "-screen 0 1400x1000x24" \
        node bench/wrapped/cost.ts $browser "$1/cost-10k-fit$fit-$browser.jsonl" 1 "${cases[@]}"
    done
  done
done
echo finished
