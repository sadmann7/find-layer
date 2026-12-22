import path from "node:path"
import { serve, launch, x, sleep } from "./lib.ts"
const { server, base } = await serve(path.resolve(import.meta.dirname, ".."))
const { browser, page } = await launch("firefox")
for (const mode of ["drag"]) {
  await page.goto("about:blank"); await page.goto(`${base}test/unit/fixture.html`); await page.waitForFunction(() => (window as any).ready)
  await page.evaluate((mode) => {
    const w = window as any, track = document.getElementById("track")!; track.style.height = "20000px"
    w.layer = w.lib.createTextLayer({ container: track, scrollElement: document.getElementById("scroller"), count: 1000, getText: (i: number) => ["ID" + i, i % 40 ? "Ann Smith" : "Bob zebra", "Open"], rowHeight: 20, columns: [0, 120, 240], groupSize: 50, selectable: w.mouseSelection })
    document.body.insertAdjacentHTML("beforeend", "<p id=p>plain text to drag</p><textarea></textarea>")
    w.pos = () => [getSelection()!.toString(), w.layer.rowOfSelection()]
  }, mode)
  const pos = () => page.evaluate(() => (window as any).pos())
  if (mode === "drag") {
    x("key:ctrl+a", "sleep:400")
    const a = (await page.locator("#p").boundingBox())!, t = (await page.locator("textarea").boundingBox())!
    await page.mouse.move(a.x + 20, a.y + 6); await page.mouse.down(); await page.mouse.move(a.x + 40, a.y + 10, { steps: 5 }); await page.mouse.move(t.x + 20, t.y + 10, { steps: 8 }); await page.mouse.up(); await sleep(400)
    const v = await page.inputValue("textarea"); console.log("drag drop", v.length, "x1f", v.split("\x1f").length - 1, await page.evaluate(() => (window as any).types))
    // select with the mouse, then middle click
    await page.fill("textarea", ""); await page.evaluate(() => { getSelection()!.removeAllRanges() }); await page.mouse.move(5, 5); await page.mouse.down(); await page.mouse.move(280, 50, { steps: 6 }); await page.mouse.up(); await sleep(300)
    console.log("mouse selected", JSON.stringify(await pos()))
    await page.click("textarea", { button: "middle" }); await sleep(400)
    console.log("mouse select + middle click", JSON.stringify(await page.inputValue("textarea")))
    break
  }
  await page.mouse.click(700, 400)
  x("key:ctrl+f", "sleep:500", "type:bob zebra", "sleep:800", "key:Return", "sleep:500", "key:Escape", "sleep:400")
  const p1 = await pos(); if (mode === "copy") x("key:ctrl+c", "sleep:400")
  const p2 = await pos(); x("key:F3", "sleep:700"); const p3 = await pos(); x("key:F3", "sleep:700")
  console.log(mode, p1, p2, p3, await pos()); x("key:Escape", "sleep:300")
}
await browser.close(); server.close()
