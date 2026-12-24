#!/usr/bin/env bash
# Builds the compatibility apps against this checkout's find-layer and main's, then drives Safari's find bar over them.
set -uo pipefail
cd "$(dirname "$0")"
pkg=$1 out=$2 main=$3; mkdir -p "$out"
npm ci --no-audit --no-fund --legacy-peer-deps --ignore-scripts 2>&1 | tail -2
use() { rm -rf node_modules/find-layer/dist && cp -r "$1/dist" node_modules/find-layer/dist && cp "$pkg/package.json" node_modules/find-layer/package.json; }
use "$main"; mkdir -p node_modules/find-layer/dist/app-text; echo 'export const appText = () => {}' > node_modules/find-layer/dist/app-text/index.js
npx vite build --base ./ --outDir dist-main > "$out/build-main.log" 2>&1 || tail -30 "$out/build-main.log"
use "$pkg"; npx vite build > "$out/build.log" 2>&1 || { tail -30 "$out/build.log"; exit 1; }
mv dist-main dist/main
node harness/safari.ts "$out" 2>&1 | tee "$out/steps.log"
