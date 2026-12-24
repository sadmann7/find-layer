// clip.mjs <chromium|firefox>: the same grid with and without overflow: clip on its parent.
import http from "node:http"
import fs from "node:fs"
import path from "node:path"
import * as pw from "playwright"
import { PNG } from "pngjs"
const name = process.argv[2], site = path.resolve(import.meta.dirname, "../dist")
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" }
const server = http.createServer((q, r) => { const f = path.join(site, new URL(q.url, "http://x").pathname); if (!fs.existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { "content-type": types[path.extname(f)] ?? "application/octet-stream" }); fs.createReadStream(f).pipe(r) })
await new Promise((r) => server.listen(0, "127.0.0.1", r))
const b = await pw[name].launch(process.env.CHANNEL ? { channel: process.env.CHANNEL } : {})
console.log(name, b.version())
const median = (a) => a.sort((x, y) => x - y)[a.length >> 1]
for (const mode of ["bare", "layer", "app"]) {
  const got = []
  for (const clip of ["", "&clip"]) {
    const p = await b.newPage({ viewport: { width: 1300, height: 900 } })
    await p.goto(`http://127.0.0.1:${server.address().port}/index.html?app=tan&dark&n=5000&mouse&mode=${mode}${clip}`)
    await p.waitForFunction(() => window.__t?.ready)
    const overflow = await p.evaluate(() => getComputedStyle(document.getElementById("app")).overflow)
    const shots = []
    for (const row of [0, 2500, 4999]) { await p.evaluate((i) => window.__t.scrollTo(i), row); await p.waitForTimeout(400); shots.push(await p.screenshot()) }
    const g = await p.locator(".grid").boundingBox()
    await p.mouse.move(g.x + 125, g.y + 100); await p.mouse.down(); await p.mouse.move(g.x + 420, g.y + 260, { steps: 8 }); await p.mouse.up()
    await p.waitForTimeout(200)
    const sel = await p.evaluate(() => String(getSelection()))
    shots.push(await p.screenshot())
    const ms = await p.evaluate(async () => {
      const s = document.querySelector(".grid"), out = []
      for (let i = 0; i < 90; i++) { const t = performance.now(); s.scrollTop = 1000 + i * 137; s.dispatchEvent(new Event("scroll")); s.getBoundingClientRect(); await new Promise(requestAnimationFrame); const c = new MessageChannel(), d = new Promise((r) => (c.port1.onmessage = r)); c.port2.postMessage(0); await d; out.push(performance.now() - t) }
      return out
    })
    got.push({ overflow, shots, sel, ms: median(ms) }); await p.close()
  }
  const [a, c] = got
  const px = a.shots.map((s, i) => { const x = PNG.sync.read(s).data, y = PNG.sync.read(c.shots[i]).data; let n = 0; for (let k = 0; k < x.length; k += 4) if (x[k] !== y[k] || x[k + 1] !== y[k + 1] || x[k + 2] !== y[k + 2]) n++; return n })
  console.log(JSON.stringify({ mode, overflow: [a.overflow, c.overflow], differentPixels: px, selectedChars: [a.sel.length, c.sel.length], sameSelection: a.sel === c.sel, frameMs: [a.ms, c.ms].map((v) => +v.toFixed(2)) }))
}
await b.close(); server.close()
