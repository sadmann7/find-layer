import { webkit } from "playwright"
import fs from "node:fs"
import { screen, serve, sleep, x } from "./lib.mjs"
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true }); const sv = await serve()
const b = await webkit.launch({ headless: false }); console.log("webkit", b.version())
const pages = { plain: `<p>zebrafish</p>`, inert: `<p>other <span inert>zebrafish</span></p>`, before: `<style>[data-t]::before{content:attr(data-t)}</style><p>other <span data-t="zebrafish"></span></p>`, inertbefore: `<style>[data-t]::before{content:attr(data-t)}</style><p>other <span inert data-t="zebrafish"></span></p>` }
for (const [k, html] of Object.entries(pages)) { const c = await b.newContext(), p = await c.newPage(); await p.setContent(`<body style="font:30px sans-serif">${html}`); await sleep(700); console.log(k, "window.find", await p.evaluate(() => { const r = window.find("zebrafish", false, false, true); getSelection().removeAllRanges(); return r })); x("move:300,300", "click:300,300", "key:ctrl+f", "sleep:500", "type:zebrafish", "sleep:1200"); screen(`${out}/${k}.png`); await c.close() }
for (const app of ["ag", "ag&select", "rdg", "mui", "antd", "rw2", "virtuoso", "virtua", "vvs", "tan&ghost2", "tanchat&ghost2"]) for (let run = 1; run <= 3; run++) { const c = await b.newContext({ viewport: { width: 1000, height: 640 } }), p = await c.newPage(); await p.goto(`${sv.base}?app=${app.replace(/&ghost2?/, "")}&mode=${app.includes("ghost2") ? "ghost2" : app.includes("ghost") ? "ghost" : "layer"}`); await p.waitForFunction(() => window.__t?.ready); await sleep(600)
  const st = () => p.evaluate(() => { const l = __t.layers[0]; const s = getSelection(); return { row: l.rowOfSelection(), text: String(s), reaches: l.reachesHiddenRows, rows: [...document.querySelectorAll(__t.rowSel)].slice(4, 6).map((e) => e.getAttribute(__t.idOf)) } })
  x("move:950,600", "click:950,600", "key:ctrl+f", "sleep:500", "type:zebrafish", "sleep:1500"); for (let i = 0; i < 5; i++) { if (i) { x("key:Return"); await sleep(1300) } screen(`${out}/${app.replace("&", "-")}-${run}-${i}.png`); console.log(app, run, i, JSON.stringify(await st())) } await c.close() }
await b.close(); process.exit()
