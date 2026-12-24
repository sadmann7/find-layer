import { chromium, firefox } from "playwright"; import { serve } from "./lib.mjs"
const [n, dir] = process.argv.slice(2); const sv = await serve(); const b = await { chromium, firefox }[n].launch()
for (const q of ["app=tan&mode=bare", "app=tan&mode=app", "app=tan&mode=app&mouse", "app=tan&mode=app&mouse&dark"]) {
  const p = await b.newPage({ viewport: { width: 1000, height: 420 } }); await p.goto(`${sv.base}?${q}`); await p.waitForFunction(() => window.__t?.ready); await p.waitForTimeout(500)
  await p.evaluate(() => document.addEventListener("copy", (e) => setTimeout(() => {}), true))
  const copy = () => p.evaluate(() => { const e = new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: new DataTransfer() }); document.dispatchEvent(e); return e.clipboardData.getData("text/plain") || String(getSelection()) })
  const cells = await p.locator("[role=gridcell]").all(); const at = async (i, dx) => { const r = await cells[i].boundingBox(); return [r.x + dx, r.y + r.height / 2] }
  const [x, y] = await at(1, 15); await p.mouse.move(x, y); await p.mouse.down(); const [u, v] = await at(1 + 9 * 2, 60); await p.mouse.move(u, v, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(150)
  await p.screenshot({ path: `${dir}/select-${n}-${q.replace(/app=tan&mode=/, "").replace(/\W/g, "-")}.png` })
  const drag = await copy(); await p.mouse.click(x, y); await p.keyboard.press("Control+a"); await p.waitForTimeout(200); const all = await copy()
  console.log(n, q, JSON.stringify({ drag: drag.slice(0, 160), lines: drag.split("\n").length, allLines: all.split("\n").length, ord: (all.match(/ORD-\d+/g) ?? []).length, uniq: new Set(all.match(/ORD-\d+/g) ?? []).size, tail: all.slice(-60) })); await p.close()
}
await b.close(); process.exit()
