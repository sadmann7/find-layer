// Which ways of drawing text does each browser's Find skip? One screenshot per way.
import { bar, screen, sleep, x, xvfb, start } from "./lib.mjs"
import { webkit } from "playwright"
import fs from "node:fs"
const out = "out/inert"; fs.mkdirSync(out, { recursive: true }); await xvfb()
const pages = { plain: `<p>zebrafish</p>`, inert: `<p>other <span inert>zebrafish</span></p>`, before: `<style>[data-t]::before{content:attr(data-t)}</style><p>other <span data-t="zebrafish"></span></p>`, inertbefore: `<style>[data-t]::before{content:attr(data-t)}</style><p>other <span inert data-t="zebrafish"></span></p>`,
  both: `<p style="position:relative"><span inert>zebrafish</span><span style="position:absolute;left:0;top:0;color:transparent">zebrafish</span></p>` }
for (const name of ["chromium", "firefox", "webkit"]) {
  const b = name === "webkit" ? await webkit.launch({ headless: false }) : (await start(name)).b
  for (const [k, html] of Object.entries(pages)) {
    try { const c = await b.newContext(name === "webkit" ? {} : { viewport: null }), p = await c.newPage(); await p.setContent(`<title>${k}</title><body style="font:30px sans-serif">${html}`); await sleep(600)
      const wf = await p.evaluate(() => { const r = window.find("zebrafish", false, false, true); getSelection().removeAllRanges(); return r })
      x("move:300,300", "click:300,300"); x("key:ctrl+f", "sleep:400", "type:zebrafish", "sleep:1200"); screen(`${out}/${name}-${k}.png`); console.log(name, b.version(), k, "window.find", wf); x("key:Escape"); await c.close() } catch (e) { console.log(name, k, "ERR", e.message.slice(0, 200)) }
  }
  await b.close()
}
process.exit()
