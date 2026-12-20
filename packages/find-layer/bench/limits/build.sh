#!/usr/bin/env bash
# Applies the prototype patch to a copy of the layer and bundles it for the limits pages.
# With "save" as the argument, writes the edited copy back to the patch instead.
set -euo pipefail
cd "$(dirname "$0")/../.."
work=bench/tmp/proto
if [[ "${1:-}" == save ]]; then
  diff -u --label a/text-layer.ts --label b/text-layer.ts src/core/text-layer.ts $work/text-layer.ts > bench/limits/text-layer.patch || true
else
  mkdir -p $work
  cp src/core/text-layer.ts src/core/support.ts $work/
  patch -s -p1 -d $work < bench/limits/text-layer.patch
fi
pnpm exec esbuild $work/text-layer.ts --bundle --format=esm --target=es2022 --outfile=bench/fixtures/lib-limits/find-layer.js --log-level=warning
