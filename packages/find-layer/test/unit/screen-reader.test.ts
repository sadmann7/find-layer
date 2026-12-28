// What a screen reader gets from the patterns in the docs: a grid with labeled
// cells and the layer hidden with ariaHidden, and a chat that owns its text.
// Transcripts come from Guidepup's Virtual Screen Reader in a real browser.
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { engines } from "./engines.ts"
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

for (const [name, type] of engines) {
  test(name, async (t) => {
    const browser = await type.launch()
    const page = await browser.newPage()
    t.after(() => browser.close())

    await t.test(
      "each shown row is read once, in order, cell by cell",
      async () => {
        await page.goto(`${base}test/unit/fixture.html`)
        await page.waitForFunction(() => window.ready)
        await page.addStyleTag({
          path: path.join(root, "test/types/quickstart.css"),
        })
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
            row.className = "order"
            row.style.top = `${i * 20}px`
            row.style.height = "20px"
            row.style.gridTemplateColumns = "120px 120px 1fr"
            for (const text of rows[i]) {
              const cell = document.createElement("div")
              cell.setAttribute("role", "gridcell")
              cell.setAttribute("aria-label", text)
              row.append(cell)
            }
            track.append(row)
          }
          const layer = window.lib.createTextLayer({
            container: track,
            scrollElement: scroller,
            count: rows.length,
            getText: (i) => rows[i],
            rowHeight: 20,
            columns: [0, 120, 240],
            ariaHidden: true,
          })
          window.app = { layer, rows: rows.length }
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
        if (name === "chromium" || name === "firefox") {
          const content = await page
            .getByRole("gridcell")
            .first()
            .evaluate((cell) => getComputedStyle(cell, "::before").content)
          assert.equal(content, name === "chromium" ? '"ID-0"' : '"" / "ID-0"')
        }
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

    if (name === "chromium")
      await t.test(
        "only the labels are text, even after a handoff",
        async () => {
          await page.evaluate(() => {
            const input = document.createElement("input")
            document.body.append(input)
            input.focus()
            window.app.layer!.select(1, 2, 0, 4)
            window.app.layer!.focusRow(1)
          })
          const cdp = await page.context().newCDPSession(page)
          const { nodes } = await cdp.send("Accessibility.getFullAXTree")
          const text = nodes
            .filter(
              (node) => !node.ignored && node.role?.value === "StaticText",
            )
            .map((node) => node.name?.value)
          assert.deepEqual(
            text,
            [0, 1, 2].flatMap((i) => [`ID-${i}`, `Customer ${i}`, `note ${i}`]),
          )
        },
      )

    await t.test(
      "wrapped rows with gaps show what TanStack draws",
      async () => {
        await page.goto(`${base}test/unit/wrap.html`)
        await page.waitForFunction(() => window.ready)
        const out = await page.evaluate(async () => {
          w.track.style.height = "7200px"
          const layer = w.createTextLayer({
            container: w.track,
            scrollElement: w.scroller,
            count: 100,
            wrap: w.wrapText,
            overscan: 0,
            ariaHidden: true,
            getText: (i) => `message ${i}`,
            getRowStart: (i) => i * 72,
            getRowSize: () => 60,
          })
          const shown: Record<number, number[]> = {}
          // The bottom edge falls in a row, in a gap and on a row's end.
          for (const top of [3017, 3005, 3000]) {
            w.scroller.scrollTop = top
            await w.frame()
            shown[top] = Array.from(
              layer.element.querySelectorAll(
                ".fl-block:not([hidden]) > .fl-row:not([hidden])",
              ),
              (el) => layer.rowOf(el)!,
            )
          }
          layer.select(43, 0, 0, 7)
          layer.focusRow(43)
          return { shown, focused: document.activeElement!.className }
        })
        assert.deepEqual(out, {
          shown: {
            3000: [41, 42, 43, 44, 45],
            3005: [41, 42, 43, 44, 45, 46],
            3017: [41, 42, 43, 44, 45, 46],
          },
          focused: name === "chromium" ? "" : "fl-block",
        })
      },
    )

    for (const [row, bundle] of [
      [0, "chat-page"],
      [100, "chat-page"],
      [100, "chat-page-wrap"],
    ] as const)
      await t.test(
        `a ${bundle} at message ${row} shows text only in the messages it draws`,
        async () => {
          await page.route("**/lib/chat-page.js", (route) =>
            route.fulfill({
              path: path.join(root, `test/page/lib/${bundle}.js`),
            }),
          )
          await page.goto(`${base}test/page/chat.html?n=200&plain=1`)
          await page.waitForSelector("html[data-ready]")
          const { drawn, silent, stray } = await page.evaluate(async (row) => {
            const chat = window.__chat
            const height = document.querySelector(".message")!.clientHeight
            chat.scroller().scrollTop = row * height
            for (let k = 0; k < 10; k++) await chat.frame()
            const owned = Array.from(
              document.querySelectorAll("[aria-owns]"),
              (el) => el.getAttribute("aria-owns")!,
            )
            const shown = Array.from(
              document.querySelectorAll(
                ".fl-block:not([hidden]) > .fl-row:not([hidden])",
              ),
              (el) => el.id,
            )
            return {
              drawn: owned.length,
              silent: owned.filter((id) => !shown.includes(id)),
              stray: shown.filter((id) => !owned.includes(id)),
            }
          }, row)
          assert.ok(drawn > 4)
          assert.deepEqual({ silent, stray }, { silent: [], stray: [] })
        },
      )
  })
}
