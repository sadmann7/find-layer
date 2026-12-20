// Whether people can select text and follow links through the layer.
//
// Usage: node bench/wrapped/pointer.ts <chromium|firefox>.
import { join } from "node:path"
import { chromium, firefox } from "playwright"
import { serve } from "../lib.ts"

const name = process.argv[2] ?? "chromium"
const { server, base } = await serve(join(import.meta.dirname, ".."))
const browser = await (name === "firefox" ? firefox : chromium).launch()
const page = await browser.newPage()
await page.goto(`${base}wrapped/chat.html?variant=nested-flat&n=1000&rich=1`)
await page.waitForFunction(() => document.documentElement.dataset.ready)
const box = await page.evaluate(() => {
  const code = document.querySelector(".fw-row:not([hidden]) code")!
  code.addEventListener("click", () => (document.title = "layer clicked"))
  const row = code.parentElement!.getBoundingClientRect()
  const { x, y, width, height } = code.getBoundingClientRect()
  return { x, y, width, height, left: row.x, top: row.y }
})
const at = [box.x + box.width / 2, box.y + box.height / 2] as const
const selected = async () => page.evaluate(() => getSelection()!.toString())
await page.mouse.move(box.left + 20, box.top + 18)
await page.mouse.down()
await page.mouse.move(box.left + 200, box.top + 19, { steps: 8 })
await page.mouse.up()
const drag = await selected()
await page.mouse.click(box.left + 40, box.top + 18)
await page.mouse.dblclick(box.left + 120, box.top + 18)
const double = await selected()
await page.mouse.click(...at)
const before = await page.title()
await page.addStyleTag({ content: ".fw-row code{pointer-events:auto}" })
await page.mouse.click(...at)
const after = await page.title()
await page.addStyleTag({ content: ".fw-row{pointer-events:auto}" })
await page.mouse.move(box.left + 20, box.top + 18)
await page.mouse.down()
await page.mouse.move(box.left + 200, box.top + 19, { steps: 8 })
await page.mouse.up()
console.log(
  name,
  JSON.stringify({
    drag,
    double,
    before,
    after,
    dragWithPointerEvents: await selected(),
  }),
)
await browser.close()
server.close()
