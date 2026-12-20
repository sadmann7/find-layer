// Long lists in Chromium keep blocks that were never drawn in lighter text,
// with U+000B between cells. These checks hold in every engine, since a drawn
// block must read the same whichever way it was stored.
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { engines } from "./engines.ts"
import type { Page } from "playwright"
import type { TextLayerOptions } from "find-layer"
import { serve } from "../../bench/lib.ts"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

async function open(
  page: Page,
  extra: Partial<Pick<TextLayerOptions, "count" | "groupSize">> & {
    cells?: number
    variable?: boolean
    isSelectable?: boolean
  } = {},
) {
  await page.goto(`${base}test/unit/fixture.html`)
  await page.waitForFunction(() => window.ready)
  await page.evaluate(
    ({ cells = 3, variable, isSelectable, count = 22000, ...extra }) => {
      const rows = Array.from({ length: count }, (_, i) =>
        [`ID-${i}`, `name${i % 7}`, `note ${i} word${i}`].slice(0, cells),
      )
      const options: TextLayerOptions = {
        container: document.getElementById("track")!,
        scrollElement: document.getElementById("scroller")!,
        count: rows.length,
        getText: (i) => (cells === 1 ? rows[i][0] : rows[i]),
        ...(variable
          ? { getRowStart: (i) => i * 20, getRowSize: () => 20 }
          : { rowHeight: 20 }),
        columns: cells === 1 ? undefined : [0, 120, 240],
        groupSize: 50,
        selectable: isSelectable ? window.mouseSelection : undefined,
        ...extra,
      }
      const layer = window.lib.createTextLayer(options)
      document.getElementById("track")!.style.height = rows.length * 20 + "px"
      const scroller = document.getElementById("scroller")!
      const frame = () =>
        new Promise<number>((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        )
      function rangeOn(word: string) {
        const walker = document.createTreeWalker(
          layer.element,
          NodeFilter.SHOW_TEXT,
        )
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const m = new RegExp(`(?<![\\w-])${word}(?![\\w-])`).exec(
            (n as Text).data,
          )
          if (m) {
            const r = document.createRange()
            r.setStart(n, m.index)
            r.setEnd(n, m.index + word.length)
            return r
          }
        }
        throw new Error("Missing word: " + word)
      }
      window.t = { rows, layer, options, scroller, frame, rangeOn }
    },
    extra,
  )
}

// The block holding a row, and the text it should read once drawn.
const blockOf = (page: Page, row: number) =>
  page.evaluate((row) => {
    const size = t.options.groupSize!
    const blocks = t.layer.element.querySelectorAll(".fl-group:not(.fl-ruler)")
    const first = row - (row % size)
    const el = blocks[first / size]
    return {
      text: el.textContent,
      expected: t.rows
        .slice(first, first + size)
        .map((r) => r.join("\t"))
        .join("\n"),
      isLight: el.classList.contains("fl-light"),
    }
  }, row)

const show = (page: Page, row: number) =>
  page.evaluate(async (row) => {
    t.scroller.scrollTop = row * 20
    await t.frame()
  }, row)

for (const [name, type] of engines) {
  test(name + " long lists", async (context) => {
    const browser = await type.launch()
    const page = await browser.newPage({
      viewport: { width: 800, height: 600 },
    })
    const errors: string[] = []
    page.on("pageerror", (e) => errors.push(e.message))
    context.after(() => browser.close())
    const isBlink = name === "chromium"

    await context.test(
      "a block that was never drawn reads the same once it is drawn",
      async () => {
        for (const options of [{}, { variable: true }, { cells: 1 }]) {
          await open(page, options)
          const hidden = await blockOf(page, 6020)
          const isLight = isBlink && options.cells !== 1
          assert.equal(hidden.isLight, isLight)
          assert.equal(hidden.text.replace(/\v/g, "\t"), hidden.expected)
          if (isLight) assert.doesNotMatch(hidden.text, /\t/)
          await show(page, 6020)
          const drawn = await blockOf(page, 6020)
          assert.equal(drawn.text, drawn.expected)
          assert.equal(drawn.isLight, false)
        }
      },
    )

    await context.test(
      "ranges in a block keep their words when it is drawn or found",
      async () => {
        for (const reveal of ["scroll", "find"]) {
          await open(page)
          const words = await page.evaluate(async (reveal) => {
            const block = t.layer.element.querySelectorAll(".fl-group")[121]
            const node = block.firstChild as Text
            // A range over the bracketed part of the first match in the block.
            const rangeOn = (pattern: RegExp) => {
              const m = pattern.exec(node.data)!
              const start = m.index + m[0].indexOf(m[1])
              const range = document.createRange()
              range.setStart(node, start)
              range.setEnd(node, start + m[1].length)
              return range
            }
            const ranges = [
              /^(ID-6000)/,
              /ID-6020[\t\v](name0)/,
              /(word6020)/,
              /\n(ID-6021)/,
              / (6030) /,
              /(word6049)$/,
            ].map(rangeOn)
            if (reveal === "find")
              block.dispatchEvent(new Event("beforematch", { bubbles: true }))
            else t.scroller.scrollTop = 6020 * 20
            await t.frame()
            return ranges.map((r) => [
              r.toString(),
              t.layer.rowOf(r.startContainer, r.startOffset),
            ])
          }, reveal)
          assert.deepEqual(words, [
            ["ID-6000", 6000],
            ["name0", 6020],
            ["word6020", 6020],
            ["ID-6021", 6021],
            ["6030", 6030],
            ["word6049", 6049],
          ])
        }
      },
    )

    await context.test(
      "edits to blocks that were never drawn show once they are drawn",
      async () => {
        await open(page)
        const state = await page.evaluate(() => {
          const { rows, layer } = t
          const node = layer.element.querySelectorAll(".fl-group")[101]
            .firstChild as Text
          const found = layer.rowOf(node, node.data.indexOf("ID-5003"))
          rows[5003][2] = "changed"
          layer.update(5003)
          rows[5010] = ["ID-5010", "name", "grown", "extra"]
          layer.update(5010)
          rows.splice(7010, 0, ["NEW-A", "x", "first"], ["NEW-B", "y", "next"])
          layer.insert(7010, 2)
          rows.splice(7102, 0, ["TOP", "z", "start of a block"])
          layer.insert(7102, 1)
          rows.splice(9020, 130)
          layer.remove(9020, 130)
          rows.pop()
          layer.remove(rows.length)
          rows.push(["END-A", "a", "tail"], ["END-B", "b", "tail"])
          layer.insert(rows.length - 2, 2)
          return { found, count: layer.count, length: rows.length }
        })
        assert.equal(state.found, 5003)
        assert.equal(state.count, state.length)
        const read = (row: number) =>
          page.evaluate(async (row) => {
            t.scroller.scrollTop = row * 20
            await t.frame()
            const el = t.layer.select(row, 0, 0, 2)!.startContainer
              .parentElement!
            const first = t.layer.rowOf(el.firstChild!)!
            return {
              line: el.textContent.split("\n")[row - first],
              expected: t.rows[row].join("\t"),
              row: t.layer.rowOfSelection(),
            }
          }, row)
        const last = state.length - 1
        for (const row of [
          5003,
          5010,
          7009,
          7010,
          7011,
          7012,
          7101,
          7102,
          7103,
          9019,
          9020,
          9021,
          9300,
          last - 2,
          last - 1,
          last,
        ]) {
          const got = await read(row)
          assert.equal(got.line, got.expected, `row ${row}`)
          assert.equal(got.row, row)
        }
      },
    )

    await context.test(
      "cell text can't hold the separators of a block",
      async () => {
        await open(page)
        const line = await page.evaluate(async () => {
          t.rows[6020] = ["a\vb", "c\fd", "e\tf\ng"]
          t.layer.update(6020)
          t.scroller.scrollTop = 6020 * 20
          await t.frame()
          const range = t.layer.select(6020, 0, 0, 1)!
          return range.startContainer.parentElement!.textContent.split("\n")[20]
        })
        assert.equal(line, isBlink ? "a b\tc\fd\te f g" : "a\vb\tc\fd\te f g")
      },
    )

    await context.test(
      "lists under 20,000 rows keep their tabs, and grow into lighter blocks",
      async () => {
        await open(page, { count: 19960 })
        const state = await page.evaluate(async () => {
          const { rows, layer } = t
          const light = () => layer.element.querySelectorAll(".fl-light").length
          const before = light()
          for (let i = 19960; i < 20200; i++)
            rows.push([`ID-${i}`, `name${i % 7}`, `note ${i} word${i}`])
          layer.setCount(rows.length)
          const after = light()
          t.scroller.scrollTop = 20100 * 20
          await t.frame()
          const range = layer.select(20120, 2, 0, 4)!
          return {
            before,
            after,
            text: range.toString(),
            row: layer.rowOfSelection(),
            block: range.startContainer.parentElement!.textContent.includes(
              "ID-20120\tname2\tnote 20120 word20120\nID-20121",
            ),
          }
        })
        assert.equal(state.before, 0)
        assert.equal(state.after, isBlink ? 4 : 0)
        assert.deepEqual(
          [state.text, state.row, state.block],
          ["note", 20120, true],
        )
      },
    )

    await context.test(
      "rows drawn while edits are slow read the same and stay in place",
      async () => {
        await open(page)
        const state = await page.evaluate(async () => {
          // Many live ranges make every text edit slow, as a find bar holding
          // thousands of matches does.
          t.scroller.scrollTop = 2000 * 20
          await t.frame()
          const quick = t.layer.select(2003, 1, 0, 5)!.getBoundingClientRect()
          const held: Range[] = []
          for (let i = 0; i < 150000; i++) held.push(document.createRange())
          t.scroller.scrollTop = 6020 * 20
          await t.frame()
          const range = t.layer.select(6021, 1, 0, 5)!
          const el = range.startContainer.parentElement!
          const lines = el.textContent.split("\n")
          return {
            box: [
              range.getBoundingClientRect().left,
              range.getBoundingClientRect().width,
            ],
            quick: [quick.left, quick.width],
            held: held.length,
            count: lines.length,
            drawn: lines[21].replace(/\v/g, "\t"),
            expected: t.rows[6021].join("\t"),
            text: range.toString(),
            below: lines[49].replace(/\v/g, "\t"),
            last: t.rows[6049].join("\t"),
            isLight: el.classList.contains("fl-light"),
          }
        })
        assert.equal(state.count, 50)
        assert.equal(state.drawn, state.expected)
        assert.equal(state.text, "name1")
        assert.deepEqual(state.box, state.quick)
        assert.equal(state.below, state.last)
        assert.equal(state.isLight, isBlink)
      },
    )

    await context.test(
      "a copy over blocks that were never drawn has tabs",
      async () => {
        await open(page, { isSelectable: true })
        const state = await page.evaluate(() => {
          const blocks = t.layer.element.querySelectorAll(
            ".fl-group:not(.fl-ruler)",
          )
          const last = blocks[121].lastChild as Text
          getSelection()!.setBaseAndExtent(
            blocks[120].firstChild!,
            0,
            last,
            last.length,
          )
          const event = new ClipboardEvent("copy", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          })
          document.dispatchEvent(event)
          return {
            copied: event.clipboardData!.getData("text/plain"),
            expected: t.rows
              .slice(6000, 6100)
              .map((r) => r.join("\t"))
              .join("\n"),
          }
        })
        assert.equal(state.copied, state.expected)
      },
    )

    await context.test("no page errors", () => assert.deepEqual(errors, []))
  })
}
