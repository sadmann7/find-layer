#!/usr/bin/env bash
# run.sh <browser> <group>: builds the apps against this checkout's find-layer
# and runs one group of real find-bar or screenshot checks.
set -uo pipefail
cd "$(dirname "$0")"
b=$1 group=$2 out=../agent-jobs-out
npm ci --no-audit --no-fund --legacy-peer-deps 2>&1 | tail -2
rm -rf node_modules/find-layer/dist && cp -r ../packages/find-layer/dist node_modules/find-layer/dist && cp ../packages/find-layer/package.json node_modules/find-layer/package.json
npx vite build >"$out/build.log" 2>&1 || { tail -30 "$out/build.log"; exit 1; }
{
  git log -1 --format='%H %s'; nproc; free -m | sed -n 2p; fc-match sans; fc-match "DejaVu Sans"
  node -e 'const p=require("./node_modules/playwright/package.json");console.log("playwright",p.version)'
  google-chrome --version; microsoft-edge --version; lsb_release -ds
} >"$out/env.txt" 2>&1
cat "$out/env.txt"
find() { node harness/find.mjs "$b" "$out/find" "$@" | tee -a "$out/find.jsonl" >/dev/null; }
looks() { node harness/looks.mjs "$b" "$out/looks" "$@" | tee -a "$out/looks.jsonl"; }
ops=order,sort,filter,edit,append,scroll,clipped,amount
case $group in
CL1) find order,right,sort,scroll,clipped,amount "tan&clip@layer" "tan&clip@app" ;;
CL2) find order,right,sort,scroll,clipped,amount "tan@layer" "tan@app" ;;
trial) find order,right "tan&pin" cdk; looks "tan&pin" ;;
A1) find $ops,right tan rw2 ;;
A2) find $ops,right rw1 ag ;;
A3) find $ops,right mui antd ;;
A4) find $ops,right rdg vvs ;;
A5) find $ops,right cdk ag35; find order,sort,filter,edit,append,scroll,amount rvz ;;
C1) find order,right "tan&var" "tan&group" "tan&win" "tan&wide" "tan&rtl" "ag&var" "ag&rtl" "ag&pin" "ag35&pin" "mui&var" "mui&rtl" "mui&pin" ;;
C2) find order,right "rdg&rtl" "rdg&pin" "antd&fix" "antd&pin" "antd&rtl" "rw2&fix" "rw1&fix" "vvs&fix" "rw1&var" "rw2&var" "mui&community"; find order "rvz&var" ;;
D1) find order,amount,clipped "tan@layer@2" "tan@layer@-3" "ag@layer@2" "ag@layer@-3" "mui@layer@2" "rdg@layer@2" "tan&dark" "ag&dark" "mui&dark" ;;
G1) find order,amount,clipped,right,sort,edit,scroll "tan@ghost" "tan&pin@ghost" "ag@ghost" "mui@ghost" "rdg@ghost" ;;
E1) find order,scroll virtuoso "virtuoso&group" "virtuoso&win" tanchat virtua "vvs&chat" "tanchat@ghost" "virtuoso@ghost" "tanchat@layer@2" "tanchat@layer@-3" "virtuoso@layer@2" ;;
L1) looks tan "tan&pin" rw2 rw1 rvz ag "ag&pin" mui "mui&pin" antd "antd&pin" rdg "rdg&pin" virtuoso tanchat virtua vvs "vvs&chat" cdk ;;
L2) looks "tan&dark" "tan&rtl" "tan&var" "tan&group" "ag&dark" "ag&rtl" "mui&dark" "mui&rtl" "rdg&rtl" "antd&dark" "antd&rtl" ;;
R1) find $ops,right mui "tan&win"; find order,right "mui&var" "mui&pin" "mui&community"; find right,amount "mui&rtl" "tan&rtl" "ag&rtl" "rdg&rtl" "antd&rtl" ;;
R2) find order,amount,clipped "tan@layer@2" "tan@layer@-3" "ag@layer@2" "ag@layer@-3" "rdg@layer@2" "tanchat@layer@2" "tanchat@layer@-3" "virtuoso@layer@2" ;;
R3) find goto "virtuoso@bare" "vvs&chat@bare" "tanchat@bare" "rvz@bare" "rvz&est@bare"; find order,right "ag&var&exact"; find order,scroll "virtuoso&group" virtuoso "virtuoso&win" "virtuoso@ghost" "vvs&chat"; find order,scroll "rvz&est"; find order plain "plain&hidden" ;;
R4) find order,amount,right,sort,edit "tan@ghost2" "tan&pin@ghost2" "ag@ghost2" "rdg@ghost2" "rw2&fix@ghost2" "tanchat@ghost2" "mui@ghost"; MODES=bare,ghost2 looks tan "tan&pin" "tan&dark" "tan&rtl" ag "ag&pin" rdg rw2 tanchat; looks mui "mui&pin" "mui&dark" "mui&rtl" ;;
N1) find goto "tanchat&phone@bare"; NARROW=1 find order,goto "tanchat&phone" "tanchat&phone&est=150" "virtua&phone" "virtuoso&phone"; if [ $b = chromium ]; then NARROW=1 MOBILE=1 find order,goto "tanchat&phone"; fi ;;
K1) find $ops,right "tan@app" "tan&pin@app" ;;
K2) find $ops,right "ag@app" "mui@app" ;;
K3) find $ops,right "rdg@app" "antd&fix@app" ;;
K4) find right,amount "tan&rtl@app" "ag&rtl@app"; find order,right,amount "mui&pin@app" "rdg&pin@app" "tan&var@app" "tan@app@2" "tan@app@-3" "tan&dark@app" ;;
K5) MODES=bare,layer,app looks tan "tan&pin" ag "ag&pin" mui "mui&pin" rdg "rdg&pin" antd "antd&pin" ;;
K6) MODES=bare,app looks "tan&dark" "tan&rtl" "tan&var" "tan&group" "ag&dark" "ag&rtl" "mui&dark" "mui&rtl" "rdg&rtl" "antd&dark" "antd&rtl" ;;
T1) find order,right,sort,amount tan ag tanchat virtuoso ;;
esac
node harness/sum.mjs "$out/find.jsonl" 2>/dev/null || true
