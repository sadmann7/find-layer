#!/usr/bin/env bash
cd "$(dirname "$0")"; out=$(cd .. && pwd)/agent-jobs-out
npm ci --no-audit --no-fund --legacy-peer-deps 2>&1 | tail -1
rm -rf node_modules/find-layer/dist && cp -r ../packages/find-layer/dist node_modules/find-layer/dist && cp ../packages/find-layer/package.json node_modules/find-layer/package.json && npx vite build > "$out/build.log" 2>&1
npx playwright install --with-deps webkit > "$out/webkit-install.log" 2>&1
timeout 600 node harness/rdgwk.mjs | tee "$out/rdgwk.txt"
