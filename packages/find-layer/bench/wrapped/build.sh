#!/usr/bin/env bash
# Bundles the prototype, today's layer and the layer from find-layer #52 into bench/tmp/wrapped.
set -euo pipefail
cd "$(dirname "$0")/../.."
out=${OUT:-bench/tmp/wrapped}
mkdir -p $out/nested
ref=${NESTED_REF:-origin/sadman/base-767-varying-heights}
git show "$ref:packages/find-layer/src/core/text-layer.ts" > $out/nested/text-layer.ts
cp src/core/support.ts $out/nested/
bundle() { pnpm exec esbuild "$1" --bundle --format=esm --target=es2022 --outfile="$out/$2" --log-level=warning; }
bundle src/core/text-layer.ts today.js
bundle $out/nested/text-layer.ts nested52.js
bundle bench/wrapped/wrapped-layer.ts wrapped.js
bundle node_modules/@tanstack/virtual-core/dist/esm/index.js tanstack.js
git rev-parse --short "$ref" > $out/nested-ref.txt
cp "$(find -L node_modules/../../../node_modules/.pnpm -path '*next/dist/next-devtools/server/font/geist-latin.woff2' 2>/dev/null | head -1)" $out/geist.woff2
