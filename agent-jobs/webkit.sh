#!/usr/bin/env bash
# WebKitGTK's own find bar, through Playwright's MiniBrowser build.
cd "$(dirname "$0")"; out=$(cd .. && pwd)/agent-jobs-out
npm ci --no-audit --no-fund --legacy-peer-deps 2>&1 | tail -1
rm -rf node_modules/find-layer/dist && cp -r ../packages/find-layer/dist node_modules/find-layer/dist && npx vite build > "$out/build.log" 2>&1
npx playwright install --with-deps webkit > "$out/webkit-install.log" 2>&1; tail -1 "$out/webkit-install.log"
timeout 1200 node harness/webkit.mjs "$out/webkit"
