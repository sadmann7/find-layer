#!/usr/bin/env bash
# WebKitGTK's own find bar, through Playwright's MiniBrowser build.
cd "$(dirname "$0")"; out=$(cd .. && pwd)/agent-jobs-out
npm ci --no-audit --no-fund --legacy-peer-deps 2>&1 | tail -1
rm -rf node_modules/find-layer/dist && cp -r ../packages/find-layer/dist node_modules/find-layer/dist && cp ../packages/find-layer/package.json node_modules/find-layer/package.json && npx vite build > "$out/build.log" 2>&1
npx playwright install --with-deps webkit > "$out/webkit-install.log" 2>&1; tail -1 "$out/webkit-install.log"
timeout 1200 node harness/webkit.mjs "$out/webkit"

node harness/state.mjs webkit "$out/webkit" tan "tan&pin" "tan&rtl" ag "mui&pin" rdg "antd&pin" "tan&var" "ag&pin" "rdg&pin" mui | tee "$out/webkit/state.txt"
MODES=bare,app HEADLESS=1 node harness/looks.mjs webkit "$out/webkit" tan "tan&pin" ag mui rdg antd | tee "$out/webkit/looks.txt"
for w in 150 500 1500 3000; do echo "wait $w"; WAIT=$w node harness/state.mjs webkit "$out/webkit" antd "antd&pin"; done | tee "$out/webkit/antd.txt"
for k in 1 2 3; do node harness/state.mjs webkit "$out/webkit" "antd&pin"; done | tee -a "$out/webkit/antd.txt"
