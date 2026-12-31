#!/bin/bash
# Usage: report-job.sh <job name> <exit status> <output file>
set -euo pipefail
name=$1 status=$2
if [ "$status" = 0 ]; then exit; fi

output=$(sed $'s/\033\\[[0-9;]*m//g' "$3")
totals=$(grep -E 'ℹ fail [1-9]|[0-9]+/[0-9]+ passed; not passed|: [0-9]+ failed' <<< "$output" || true)
tests=$(grep -E '^ *✖ .|^FAIL |: FAIL( |$)' <<< "$output" |
  grep -v 'failing tests:' | awk '!seen[$0]++' || true)

if [ -z "$totals$tests" ] || [ "$status" -ge 124 ] || grep -q '^Node\.js v' <<< "$output"; then
  echo "## ❌ $name crashed or gave no test result (exit $status)" >> "$GITHUB_STEP_SUMMARY"
  echo "::error title=$name crashed or gave no test result::Exit status $status."
  exit "$status"
fi

{
  echo "## ❌ $name has failed tests (exit $status)"
  echo '```'
  printf '%s\n' "$totals" "$tests" | awk 'NF && ++count <= 100'
  echo '```'
} >> "$GITHUB_STEP_SUMMARY"
headline=${totals:-$(wc -l <<< "$tests") failed}
echo "::error title=$name has failed tests::$(paste -sd ';' - <<< "$headline")"
echo "has-failed-tests=true" >> "$GITHUB_OUTPUT"
