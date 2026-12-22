import path from "node:path"
import { serve, launch, x, sleep } from "./lib.ts"
const { server, base } = await serve(path.resolve(import.meta.dirname, ".."))
const { browser, page } = await launch("firefox")
const load = (cells: number, n: number) => page.goto("about:blank").then(() => page.goto(`${base}test/unit/fixture.html`)).then(() => page.waitForFunction(() => (window as any).ready)).then(() => page.evaluate(([cells, n]) => {
  const w = window as any, track = document.getElementById("track")!; track.style.height = n * 20 + "px"
  const row = Array.from({ length: cells }, (_, c) => "cell" + c)
  w.layer = w.lib.createTextLayer({ container: track, scrollElement: document.getElementById("scroller"), count: n, getText: () => row, rowHeight: 20, selectable: w.mouseSelection })
  document.body.insertAdjacentHTML("beforeend", "<p id=p>plain text to drag</p><textarea></textarea>")
}, [cells, n]))
for (const cells of [3, 20]) for (const all of [false, true]) {
  await load(cells, 5000); await page.mouse.click(700, 400)
  x("key:ctrl+f", "sleep:500", "type:cell", "sleep:3000"); if (all) x("key:alt+a", "sleep:5000")
  console.log(cells, "cells, highlight all:", all, await page.evaluate(async () => { const t = performance.now(); document.dispatchEvent(new ClipboardEvent("copy")); const c = performance.now() - t; const u = performance.now(); await new Promise((r) => setTimeout(r)); return [c, performance.now() - u] }))
  if (all) x("key:alt+a", "sleep:500"); x("key:Escape", "sleep:300")
}
for (const fix of [false, true]) {
  await load(3, 30)
  await page.evaluate((fix) => { const w = window as any; w.log = []; window.addEventListener("dragstart", (e) => { try { for (const t of ["text/plain", "text/html"]) { const d = e.dataTransfer!.getData(t); w.log.push(t, d.length, d.includes("\x1f")); if (fix) e.dataTransfer!.setData(t, d.replaceAll("\x1f", "")) } } catch (err) { w.log.push(String(err)) } }, true); getSelection()!.selectAllChildren(document.body) }, fix)
  const a = (await page.locator("#p").boundingBox())!, t = (await page.locator("textarea").boundingBox())!
  await page.mouse.move(a.x + 20, a.y + 6); await page.mouse.down(); await page.mouse.move(a.x + 40, a.y + 10, { steps: 5 }); await page.mouse.move(t.x + 20, t.y + 10, { steps: 8 }); await page.mouse.up(); await sleep(400)
  const v = await page.inputValue("textarea"); console.log("drop, rewrite in dragstart:", fix, v.length, v.split("\x1f").length - 1, await page.evaluate(() => (window as any).log))
}
await load(3, 30)
await page.mouse.move(5, 5); await page.mouse.down(); await page.mouse.move(280, 50, { steps: 6 }); await page.mouse.up(); await sleep(300)
await page.click("textarea", { button: "middle" }); await sleep(400)
console.log("mouseSelection + middle click", JSON.stringify(await page.inputValue("textarea")))
await browser.close(); server.close()
