#!/usr/bin/env bash
# Builds the compatibility apps against this checkout and records Safari's find outlines around a short grid.
set -uo pipefail
cd "$(dirname "$0")"
pkg=$1 out=$2; mkdir -p "$out"
npm ci --no-audit --no-fund --legacy-peer-deps --ignore-scripts 2>&1 | tail -2
rm -rf node_modules/find-layer/dist && cp -r "$pkg/dist" node_modules/find-layer/dist && cp "$pkg/package.json" node_modules/find-layer/package.json
mkdir -p node_modules/find-layer/dist/app-text; echo "export const appText = () => {}" > node_modules/find-layer/dist/app-text/index.js
node -e 'const f="node_modules/find-layer/package.json",p=require("./"+f);p.exports["./app-text"]="./dist/app-text/index.js";require("fs").writeFileSync(f,JSON.stringify(p))'
npx vite build > "$out/build.log" 2>&1 || { tail -30 "$out/build.log"; exit 1; }
ONLY="^(bare-(top|middle|end|parent-clip)|layer-(top|middle|end|parent-clip)|steps|far|tall|rdg|plain-(none|clip))" node harness/outlines.ts "$out" 2>&1 | tee "$out/steps.log"
