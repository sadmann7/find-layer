import path from "node:path"
import { serve, launch, x, capture, sleep } from "./lib.ts"
const { server, base } = await serve(path.resolve(import.meta.dirname, ".."))
const { browser, page } = await launch("firefox")
await page.goto(`${base}test/unit/fixture.html`); await page.waitForFunction(() => (window as any).ready)
await page.evaluate(() => {
  const w = window as any, track = document.getElementById("track")!; track.style.height = "20000px"
  w.layer = w.lib.createTextLayer({ container: track, scrollElement: document.getElementById("scroller"), count: 1000, getText: (i: number) => ["ID" + i, i % 40 ? "Ann Smith" : "Bob zebra", "Open"], rowHeight: 20, columns: [0, 120, 240], groupSize: 50 })
  document.body.insertAdjacentHTML("beforeend", "<textarea></textarea>")
  w.pos = () => [getSelection()!.toString(), w.layer.rowOfSelection(), getSelection()!.anchorOffset, getSelection()!.focusOffset]
})
await page.mouse.click(700, 400)
x("key:ctrl+f", "sleep:500", "type:bob zebra", "sleep:800", "key:Return", "sleep:500", "key:Return", "sleep:700")
capture("/tmp/claude-1000/-home-agent--t3-worktrees-find-layer-sadman-base-802-firefox-83835a454c6668be/6c5f39c9-d5f3-4f34-9d39-03972d1f07ec/scratchpad/find1.png")
const pos = () => page.evaluate(() => (window as any).pos())
console.log("find open", await pos())
await page.evaluate(() => document.dispatchEvent(new ClipboardEvent("copy"))); await sleep(400)
capture("/tmp/claude-1000/-home-agent--t3-worktrees-find-layer-sadman-base-802-firefox-83835a454c6668be/6c5f39c9-d5f3-4f34-9d39-03972d1f07ec/scratchpad/find2.png"); console.log("after copy", await pos())
x("key:Return", "sleep:700"); capture("/tmp/claude-1000/-home-agent--t3-worktrees-find-layer-sadman-base-802-firefox-83835a454c6668be/6c5f39c9-d5f3-4f34-9d39-03972d1f07ec/scratchpad/find3.png"); console.log("next", await pos())
x("key:Escape", "sleep:300", "key:ctrl+c", "sleep:500"); console.log("esc+real copy", await pos())
x("key:F3", "sleep:700"); console.log("F3", await pos()); x("key:Escape", "sleep:300")
await page.evaluate(() => { (window as any).layer.element.ownerDocument.getElementById("scroller")!.scrollTop = 0 }); await sleep(300)
x("key:ctrl+a", "sleep:500")
await page.click("textarea", { button: "middle" }); await sleep(400)
const v = await page.inputValue("textarea"); console.log("primary paste", v.length, "x1f", v.split(String.fromCharCode(31)).length - 1, JSON.stringify(v.slice(0, 80)))
await browser.close(); server.close()
