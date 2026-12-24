#!/usr/bin/env bash
# Builds the compatibility apps against this checkout's find-layer, then drives Safari's find bar over them.
set -uo pipefail
cd "$(dirname "$0")"
pkg=$1 out=$2; mkdir -p "$out"
npm ci --no-audit --no-fund --legacy-peer-deps --ignore-scripts 2>&1 | tail -2
rm -rf node_modules/find-layer/dist && cp -r "$pkg/dist" node_modules/find-layer/dist && cp "$pkg/package.json" node_modules/find-layer/package.json
npx vite build > "$out/build.log" 2>&1 || { tail -30 "$out/build.log"; exit 1; }
node harness/safari.ts "$out" 2>&1 | tee "$out/steps.log"
