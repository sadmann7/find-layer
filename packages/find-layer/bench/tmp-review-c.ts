import { firefox } from "playwright"
import path from "node:path"
import { serve } from "./lib.ts"
const S = "/tmp/claude-1000/-home-agent--t3-worktrees-find-layer-sadman-base-802-firefox-83835a454c6668be/6c5f39c9-d5f3-4f34-9d39-03972d1f07ec/scratchpad"
const { server, base } = await serve(path.resolve(import.meta.dirname, ".."))
const b = await firefox.launch()
const p = await b.newPage({ viewport: { width: 640, height: 320 } })
p.on("pageerror", (e) => console.log("PAGEERROR", e.message))
for (const dir of ["ltr", "rtl"]) for (const variable of [false, true]) for (const single of [false, true]) {
  await p.goto(`${base}test/unit/fixture.html`); await p.waitForFunction(() => (window as any).ready)
  await p.evaluate(({ dir, variable, single }) => {
    const track = document.getElementById("track")!; track.dir = dir
    const rows = Array.from({ length: 100 }, (_, i) => ["שלום עולם " + i, "אבג דהו", "Ann (שלום) 12"])
    ;(window as any).layer = (window as any).lib.createTextLayer({ container: track, scrollElement: document.getElementById("scroller"), count: 100, getText: (i: number) => single ? rows[i].join(" ") : rows[i], ...(variable ? { getRowStart: (i: number) => i * 20, getRowSize: () => 20 } : { rowHeight: 20 }), columns: single ? undefined : [0, 180, 360] })
  }, { dir, variable, single })
  await p.waitForTimeout(200)
  const id = [dir, variable ? "var" : "fix", single ? "1" : "3"].join("-")
  const one = await p.screenshot({ path: S + "/" + id + "-before.png" })
  await p.evaluate(async () => { document.dispatchEvent(new ClipboardEvent("copy")) })
  await p.waitForTimeout(200)
  const two = await p.screenshot({ path: S + "/" + id + "-after.png" })
  console.log(id, one.equals(two) ? "same" : "DIFFERENT")
}
await b.close(); server.close()
