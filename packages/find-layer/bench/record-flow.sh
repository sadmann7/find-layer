#!/usr/bin/env bash
# Records the whole X screen while the harness runs one scenario, as H.264 MP4.
# Usage: DISPLAY=:93 bench/record-flow.sh <chromium|firefox> <rows> <scenario> <out.mp4>
set -u
cd "$(dirname "$0")/.."
browser=$1 rows=$2 scenario=$3 out=$4
${BENCH_WRAP:-} bash -c "
  ffmpeg -loglevel error -y -f x11grab -framerate 10 -video_size 1400x1000 -i $DISPLAY -c:v libx264 -preset veryfast -crf 30 -pix_fmt yuv420p '$out' &
  rec=\$!
  sleep 1
  timeout 900 node test/find/run.mjs $browser $rows $scenario 2>&1 | grep -E 'PASS|FAIL|passed'
  sleep 1
  kill -INT \$rec; wait \$rec
"
ls -la "$out"
