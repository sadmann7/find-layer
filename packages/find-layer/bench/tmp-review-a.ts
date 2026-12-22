import { firefox } from "playwright"
import path from "node:path"
import { serve } from "./lib.ts"
const { server, base } = await serve(path.resolve(import.meta.dirname, ".."))
const b = await firefox.launch()
console.log(b.version())
async function open(hash: string, extra: string) {
  const p = await b.newPage({ viewport: { width: 800, height: 600 } })
  p.on("pageerror", (e) => console.log("PAGEERROR", e.message))
  await p.goto(`${base}test/unit/fixture.html${hash}`)
  await p.waitForFunction(() => (window as any).ready)
  await p.evaluate((extra) => {
    const rows = Array.from({ length: 1000 }, (_, i) => [`ID-${i}`, `name${i % 7}`, `note ${i} word${i}`])
    const track = document.getElementById("track")!, scroller = document.getElementById("scroller")!
    track.style.height = "20000px"
    const w = window as any
    const base = { container: track, scrollElement: scroller, count: 1000, getText: (i: number) => rows[i], rowHeight: 20, columns: [0, 120, 240], groupSize: 50 }
    const options = { ...base, ...new Function("rows", "w", "return " + extra)(rows, w) }
    if (options.getRowStart) delete (options as any).rowHeight
    w.t = { rows, options, layer: w.lib.createTextLayer(options), scroller }
    document.body.insertAdjacentHTML("beforeend", "<p><b>after</b></p><textarea>field</textarea>")
    addEventListener("paste", (e) => { w.text = e.clipboardData!.getData("text/plain"); w.html = e.clipboardData!.getData("text/html") })
  }, extra)
  return p
}
async function copy(p: any) {
  await p.keyboard.press("Control+c"); await p.focus("textarea"); await p.keyboard.press("Control+v")
  return p.evaluate(() => ({ text: (window as any).text, html: (window as any).html }))
}
const n = (s: string) => s.split("\x1f").length - 1
const v = "{getRowStart:i=>i*20,getRowSize:()=>20"
for (const [name, hash, extra] of [
  ["fixed", "", "{}"], ["variable", "", v + "}"],
  ["nested", "", v + ",groupSize:1,getText:i=>rows[i].join(' '),columns:undefined}"],
  ["1cell", "", "{getText:i=>rows[i].join(' '),columns:undefined}"],
  ["old FF 1cell", "#no-until-found", "{getText:i=>rows[i].join(' '),columns:undefined}"],
  ["old FF 3cell", "#no-until-found", "{}"],
  ["all", "", "{split:'all'}"],
  ["mouse", "", "{selectable:w.mouseSelection}"],
]) {
  const p = await open(hash, extra)
  const before = await p.evaluate(() => (window as any).t.layer.element.textContent)
  await p.keyboard.press("Control+a")
  const r = await copy(p)
  console.log(name, "text len", r.text.length, "x1f", n(r.text), "html x1f", n(r.html), "htmllen", r.html.length, "restored", before === await p.evaluate(() => (window as any).t.layer.element.textContent))
  // selection inside the layer from row 2 to hidden row 300, scrolled away
  await p.evaluate(() => { const w = window as any, g = w.t.layer.element.querySelectorAll(".fl-group:not(.fl-ruler)"); (document.activeElement as any).blur(); w.sel = [g[0], 0, g[Math.min(g.length-1, 8)], 1]; getSelection()!.setBaseAndExtent(g[0], 0, g[Math.min(g.length - 1, 8)], 1); w.t.scroller.scrollTop = 6000 })
  await p.waitForTimeout(100)
  const q = await copy(p)
  console.log("   inner sel: text len", q.text.length, "x1f", n(q.text), "html", n(q.html), "lines", q.text.split("\n").length)
  await p.close()
}
await b.close(); server.close()
