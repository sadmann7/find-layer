import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import type { Page } from "playwright"
import { serve } from "../../bench/lib.ts"
import { engines } from "./engines.ts"
import { addLayerReaders } from "./layer-dom.ts"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

async function open(page: Page) {
  await page.goto(`${base}test/unit/fixture.html`)
  await page.waitForFunction(() => window.ready)
}

for (const [name, type] of engines) {
  if (name !== "chromium") continue
  test(name, async (context) => {
    const browser = await type.launch()
    const page = await browser.newPage({
      viewport: { width: 800, height: 600 },
    })
    await addLayerReaders(page)
    context.after(() => browser.close())

    async function scrollByRow(editMs = 0, cells = 3) {
      await open(page)
      return page.evaluate(
        async ({ editMs, cells }) => {
          window.requestIdleCallback = () => 0
          const { deleteData } = CharacterData.prototype
          if (editMs)
            CharacterData.prototype.deleteData = function (offset, count) {
              const end = performance.now() + (count ? 0 : editMs)
              deleteData.call(this, offset, count)
              while (performance.now() < end);
            }
          const container = document.getElementById("track")!
          const scroller = document.getElementById("scroller")!
          container.style.height = "20000px"
          const layer = window.lib.createTextLayer({
            container,
            scrollElement: scroller,
            count: 1000,
            getText: (i) =>
              Array.from({ length: cells }, (_, c) => `${c}cell${i}`),
            rowHeight: 20,
            columns: Array.from({ length: cells }, (_, c) => c * 100),
            groupSize: 100,
          })
          const added: number[] = []
          const lefts = new Set<number>()
          for (let row = 1; row <= 20; row++) {
            const before = layer.stats().splitRows
            scroller.scrollTop = row * 20
            await new Promise((done) =>
              requestAnimationFrame(() => requestAnimationFrame(done)),
            )
            added.push(layer.stats().splitRows - before)
            for (const node of textNodesOf(layer.element)) {
              const at = node.data.search(
                new RegExp(`(?<!\\d)2cell${row + 14}(?!\\d)`),
              )
              if (at < 0) continue
              const range = document.createRange()
              range.setStart(node, at)
              range.setEnd(node, at + 1)
              lefts.add(Math.round(range.getBoundingClientRect().left))
            }
          }
          return { added, lefts: [...lefts] }
        },
        { editMs, cells },
      )
    }

    await context.test("scrolling cuts many rows at once", async () => {
      const { added, lefts } = await scrollByRow()
      const cuts = added.filter(Boolean).length
      assert.ok(cuts > 0 && cuts <= 2, added.join())
      assert.deepEqual(lefts, [200])
    })

    await context.test("a wide list cuts fewer rows at once", async () => {
      const { added, lefts } = await scrollByRow(0, 20)
      assert.ok(Math.max(...added) > 1, added.join())
      assert.ok(Math.max(...added) <= 8, added.join())
      assert.deepEqual(lefts, [200])
    })

    await context.test(
      "scrolling cuts only the rows it needs while edits are slow",
      async () => {
        const { added, lefts } = await scrollByRow(0.1)
        assert.ok(Math.max(...added) <= 2, added.join())
        assert.deepEqual(lefts, [200])
      },
    )
  })
}
