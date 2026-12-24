// Repeats wrap.test.ts's smooth scroll in WebKit. Usage: smooth.ts <package dir> <times> [busy]
import { spawn } from "node:child_process"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
const [pkg, times, busy] = process.argv.slice(2)
const { webkit } = createRequire(path.join(pkg, "package.json"))("playwright")
const { serve } = await import(path.join(pkg, "bench/lib.ts"))
const { server, base } = await serve(pkg)
const load = busy ? Array.from({ length: os.cpus().length * 2 }, () => spawn(process.execPath, ["-e", "for(;;);"])) : []
const browser = await webkit.launch(), page = await browser.newPage({ viewport: { width: 800, height: 600 } })
let short = 0
const ms: number[] = [], done: number[] = []
for (let k = 0; k < +times; k++) {
  await page.goto(`${base}test/unit/wrap.html`)
  await page.waitForFunction(() => (window as any).ready)
  const out = await page.evaluate(async () => {
    const w = (window as any).w, rows = Array.from({ length: 400 }, (_, i) => `message ${i}.`), list = w.makeList(rows)
    const range = w.rangeOn(list.layer.element, "message 250.")
    w.select(range); w.reveal(range.startContainer.parentElement!.parentElement!); await w.frame()
    const grow = (row: number, by: number) => { list.sizes[row] += by; list.place(); list.layer.measure() }
    const { scroller } = w, target = scroller.scrollHeight - scroller.clientHeight, from = scroller.scrollTop, t0 = performance.now()
    scroller.scrollTo({ top: target, behavior: "smooth" })
    let arrived = -1
    for (let i = 0; i < 80; i++) { grow(399, 2); if (i === 3) grow(100, 30); await new Promise(requestAnimationFrame); if (arrived < 0 && target - scroller.scrollTop <= 1) arrived = Math.round(performance.now() - t0) }
    const left = target - scroller.scrollTop, at = Math.round(performance.now() - t0)
    await new Promise((r) => setTimeout(r, 1500))
    return { left, at, arrived, distance: target - from, later: target - scroller.scrollTop }
  })
  ms.push(out.at); done.push(out.arrived)
  if (out.left > 1) { short++; console.log("short", JSON.stringify(out)) }
}
console.log(path.resolve(pkg, "../.."), busy ?? "quiet", `${short}/${times} short; 80 frames took ${Math.min(...ms)}-${Math.max(...ms)} ms, arrived after ${Math.min(...done)}-${Math.max(...done)} ms`)
for (const p of load) p.kill()
await browser.close(); server.close(); process.exit(0)
