// Median cost of one 2,000px scroll step (script, style and layout forced), per mode.
import { open, serve, start, xvfb } from "./lib.mjs"
await xvfb(); const sv = await serve()
for (const b of ["chromium", "firefox"]) { const br = await start(b)
  for (const app of ["tan", "rw2", "ag", "tanchat"]) { const out = {}
    for (let round = 0; round < 3; round++) for (const mode of ["bare", "layer", "ghost"]) { const s = await open(br, `${sv.base}?app=${app}&mode=${mode}`)
      const ms = await s.page.evaluate(async () => { const el = [...document.querySelectorAll("#app *")].find((e) => e.scrollHeight > 50000 && /auto|scroll/.test(getComputedStyle(e).overflowY)); const t = []; for (let i = 1; i < 60; i++) { await new Promise(requestAnimationFrame); const a = performance.now(); el.scrollTop = i * 2000; el.dispatchEvent(new Event("scroll")); await new Promise((r) => requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0) })); t.push(performance.now() - a) } t.sort((a, b) => a - b); return t[30] })
      ;(out[mode] ??= []).push(+ms.toFixed(1)); await s.close() }
    console.log(b, app, JSON.stringify(out)) }
  await br.b.close() }
process.exit()
