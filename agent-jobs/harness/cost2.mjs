// cost2.mjs <browser> <apps,> <modes,> : median and p90 ms of one 2,000px scroll step, headless, modes interleaved.
import { chromium, firefox } from "playwright"; import { serve } from "./lib.mjs"
const [n,apps,modes,rounds=5]=process.argv.slice(2);const sv=await serve();const b=await({chromium,firefox})[n].launch()
for(const app of apps.split(",")){const out={};for(let r=0;r<+rounds;r++)for(const mode of modes.split(",")){const p=await b.newPage({viewport:{width:1000,height:620}});await p.goto(`${sv.base}?app=${app}&mode=${mode}`);await p.waitForFunction(()=>window.__t?.ready);await p.waitForTimeout(300)
 const t=await p.evaluate(async()=>{const el=[...document.querySelectorAll("#app *")].find(e=>e.scrollHeight>50000&&/auto|scroll/.test(getComputedStyle(e).overflowY));const t=[];for(let i=1;i<60;i++){await new Promise(requestAnimationFrame);const a=performance.now();el.scrollTop=i*2000;el.dispatchEvent(new Event("scroll"));await new Promise(r=>requestAnimationFrame(()=>{const c=new MessageChannel();c.port1.onmessage=r;c.port2.postMessage(0)}));t.push(performance.now()-a)}return t.slice(5)});(out[mode]??=[]).push(...t);await p.close()}
 console.log(n,app,Object.entries(out).map(([m,t])=>{t.sort((a,b)=>a-b);return `${m} ${t[t.length>>1].toFixed(1)}/${t[t.length*.9|0].toFixed(1)}`}).join("  "))}
await b.close();process.exit()
