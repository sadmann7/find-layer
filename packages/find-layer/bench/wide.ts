import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"
import { chromium, firefox } from "playwright"
import { serve } from "./lib.ts"

const root = path.resolve(import.meta.dirname, "..")
const sha256 = createHash("sha256")
  .update(readFileSync(path.join(root, "site/lib/find-layer.js")))
  .digest("hex")
const { server, base } = await serve(root)
try {
  for (const engine of [chromium, firefox]) {
    for (const columns of [3, 200]) {
      const browser = await engine.launch()
      try {
        const page = await browser.newPage()
        await page.goto(base + "test/unit/fixture.html")
        await page.waitForFunction(() => window.ready)
        const result = await page.evaluate(async (width) => {
          const count = 10000
          const container = document.getElementById("track")!
          const scroller = document.getElementById("scroller")!
          container.style.height = `${count * 20}px`
          container.style.width = `${width * 120}px`
          const cells = Array.from({ length: width - 1 }, (_, i) => `cell ${i}`)
          const layer = window.lib.createTextLayer({
            container,
            scrollElement: scroller,
            count,
            rowHeight: 20,
            columns: Array.from({ length: width }, (_, i) => i * 120),
            getText: (i) => [...cells, `end ${i}`],
          })
          // oxlint-disable-next-line unicorn/consistent-function-scoping -- Playwright runs this callback in the page.
          const frame = () =>
            new Promise<number>((r) => requestAnimationFrame(r))
          const intervals = []
          const before = layer.stats()
          await frame()
          let last = await frame()
          for (let step = 1; step <= 40; step++) {
            const fraction = step / 40
            scroller.scrollTop =
              fraction * (scroller.scrollHeight - scroller.clientHeight)
            scroller.scrollLeft =
              fraction * (scroller.scrollWidth - scroller.clientWidth)
            layer.sync()
            const time = await frame()
            intervals.push(time - last)
            last = time
          }
          const after = layer.stats()
          const group = layer.element.lastElementChild!
          const end = group.lastChild as Text
          const range = document.createRange()
          range.setStart(end, end.length - 8)
          range.setEnd(end, end.length)
          const cell = range.getBoundingClientRect()
          const view = scroller.getBoundingClientRect()
          const visible =
            getComputedStyle(group).contentVisibility !== "hidden" &&
            cell.width > 0 &&
            cell.left >= view.left &&
            cell.right <= view.right &&
            cell.top >= view.top &&
            cell.bottom <= view.bottom
          const text = range.toString()
          layer.destroy()
          intervals.sort((a, b) => a - b)
          return {
            count,
            columns: width,
            before,
            after,
            visible,
            text,
            medianMs: (intervals[19] + intervals[20]) / 2,
            p95Ms: intervals[37],
            over50ms: intervals.filter((ms) => ms > 50).length,
          }
        }, columns)
        console.log(
          JSON.stringify({
            sha256,
            engine: engine.name(),
            version: browser.version(),
            ...result,
          }),
        )
        assert.equal(result.text, "end 9999")
        assert.ok(
          result.visible,
          "The last cell must be in view after scrolling",
        )
      } finally {
        await browser.close()
      }
    }
  }
} finally {
  server.close()
}
