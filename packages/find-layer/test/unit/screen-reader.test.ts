// What a screen reader says for the accessible grid pattern: a grid in
// the list's rows with labeled cells, and the layer hidden with ariaHidden.
// Transcripts come from Guidepup's Virtual Screen Reader in a real browser.
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { chromium, firefox } from "playwright"
import { serve } from "../../bench/lib.ts"

const root = path.resolve(import.meta.dirname, "../..")
const reader = fs.readFileSync(
  path.join(
    root,
    "node_modules/@guidepup/virtual-screen-reader/lib/esm/index.browser.js",
  ),
  "utf8",
)
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

for (const [name, type] of [
  ["chromium", chromium],
  ["firefox", firefox],
] as const) {
  test(name, async (t) => {
    const browser = await type.launch()
    const page = await browser.newPage()
    t.after(() => browser.close())

    await t.test(
      "each shown row is read once, in order, cell by cell",
      async () => {
        await page.goto(`${base}test/unit/fixture.html`)
        await page.waitForFunction(() => window.ready)
        const spoken = await page.evaluate(async (reader) => {
          const rows = Array.from({ length: 2000 }, (_, i) => [
            `ID-${i}`,
            `Customer ${i}`,
            `note ${i}`,
          ])
          const track = document.getElementById("track")!
          const scroller = document.getElementById("scroller")!
          track.style.height = rows.length * 20 + "px"
          scroller.setAttribute("role", "grid")
          scroller.setAttribute("aria-label", "Orders")
          scroller.setAttribute("aria-rowcount", String(rows.length))
          for (let i = 0; i < 3; i++) {
            const row = document.createElement("div")
            row.setAttribute("role", "row")
            row.setAttribute("aria-rowindex", String(i + 1))
            row.setAttribute("aria-label", `Order ${i + 1}`)
            row.style.cssText = `position:absolute;left:0;right:0;height:20px;top:${i * 20}px`
            for (const text of rows[i]) {
              const cell = document.createElement("div")
              cell.setAttribute("role", "gridcell")
              cell.setAttribute("aria-label", text)
              row.append(cell)
            }
            track.append(row)
          }
          window.lib.createTextLayer({
            container: track,
            scrollElement: scroller,
            count: rows.length,
            getText: (i) => rows[i],
            rowHeight: 20,
            columns: [0, 120, 240],
            ariaHidden: true,
          })
          const { virtual }: typeof import("@guidepup/virtual-screen-reader") =
            await import(
              URL.createObjectURL(
                new Blob([reader], { type: "text/javascript" }),
              )
            )
          await virtual.start({ container: scroller })
          for (let k = 0; k < 16; k++) await virtual.next()
          const log = await virtual.spokenPhraseLog()
          await virtual.stop()
          return log
        }, reader)
        assert.deepEqual(spoken.slice(0, 17), [
          "grid, Orders, row count 2000",
          "row, Order 1, row index 1",
          "gridcell, ID-0",
          "gridcell, Customer 0",
          "gridcell, note 0",
          "end of row, Order 1, row index 1",
          "row, Order 2, row index 2",
          "gridcell, ID-1",
          "gridcell, Customer 1",
          "gridcell, note 1",
          "end of row, Order 2, row index 2",
          "row, Order 3, row index 3",
          "gridcell, ID-2",
          "gridcell, Customer 2",
          "gridcell, note 2",
          "end of row, Order 3, row index 3",
          "end of grid, Orders, row count 2000",
        ])
      },
    )
  })
}
