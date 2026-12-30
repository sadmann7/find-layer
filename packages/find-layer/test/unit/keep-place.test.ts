// The browser's find match is a live range, so a selection that keeps its text
// node through a reset stands in for it.
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import type { TextLayerOptions } from "find-layer"
import { serve } from "../../bench/lib.ts"
import { engines } from "./engines.ts"
import { addLayerReaders } from "./layer-dom.ts"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

const changes = ["filter", "clear", "hide", "sort", "widen"] as const
const shapes = {
  columns: { columns: "100px 200px 1fr" },
  "ariaHidden columns": { columns: "100px 200px 1fr", ariaHidden: true },
  "single rows": { groupSize: 1 },
  "uneven columns": { columns: "100px 200px 1fr", uneven: true },
  "uneven rows": { cells: 1, uneven: true, groupSize: 1 },
  "right-to-left columns": { columns: "100px 200px 1fr", dir: "rtl" },
}

async function change({
  kind,
  shape,
}: {
  kind: (typeof changes)[number]
  shape: (typeof shapes)[keyof typeof shapes]
}) {
  const { cells, uneven, dir, ...extra } = {
    cells: 3,
    uneven: false,
    dir: "ltr",
    ...shape,
  }
  const container = document.getElementById("track")!
  const scroller = document.getElementById("scroller")!
  const frame = () =>
    new Promise((done) =>
      requestAnimationFrame(() => requestAnimationFrame(done)),
    )
  const all = Array.from({ length: 6000 }, (_, i) =>
    [`id${i}`, `city${i % 7}`, `note${i} plum`].slice(-cells),
  )
  const half = all.filter((_, i) => i % 2 === 0)
  let rows = kind === "clear" ? half : all
  const starts: number[] = []
  const sizeOf = (i: number) =>
    uneven ? 20 + (rows[i].at(-1)!.length % 3) : 20
  function place() {
    starts.length = 0
    let top = 0
    rows.forEach((_, i) => {
      starts.push(top)
      top += sizeOf(i)
    })
    container.style.height = `${top}px`
  }
  place()
  scroller.dir = dir
  const options: TextLayerOptions = {
    container,
    scrollElement: scroller,
    count: rows.length,
    getText: (i) => (cells === 1 ? rows[i][0] : rows[i]),
    // An app has no sizes for its old rows once it filters them out.
    getRowStart: (i) => {
      if (!(i in starts)) throw new Error(`no row ${i}`)
      return starts[i]
    },
    getRowSize: (i) => sizeOf(i),
    ...extra,
  }
  if (!uneven) {
    delete options.getRowStart
    delete options.getRowSize
    options.rowHeight = 20
  }
  const layer = window.lib.createTextLayer(options)
  const at = kind === "clear" ? 1002 : 2004
  scroller.scrollTop = starts[at] - 100
  await frame()
  const word = layer.select(at, cells - 1, 0, 8)!
  const node = word.startContainer
  const text = getSelection()!.toString()

  if (kind === "filter") rows = half
  if (kind === "clear") rows = all
  if (kind === "hide") rows = rows.map((row) => row.slice(-2))
  if (kind === "widen")
    rows = rows.map((row) => [...row.slice(0, -1), "new", row.at(-1)!])
  if (kind === "sort") rows = all.toReversed()
  place()
  layer.reset(rows.length)
  const selected = {
    text: getSelection()!.toString(),
    isSameNode: getSelection()!.anchorNode === node,
    row: layer.rowOfSelection(),
  }
  await frame()

  function look(layer: import("find-layer").TextLayer) {
    const [first, last] = layer.rows.inView()
    const places: string[] = []
    for (let i = first; i <= last; i++)
      for (let c = 0; c < rows[i].length; c++) {
        const box = layer.select(i, c, 0, 2)!.getBoundingClientRect()
        places.push(`${i}:${c} ${Math.round(box.x)},${Math.round(box.y)}`)
      }
    const text = rows.map((_, i) => layer.rows.heldText(i)).join("\n")
    return { places, text }
  }
  const kept = look(layer)
  const height = layer.element.offsetHeight
  layer.destroy()
  options.count = rows.length
  const fresh = look(window.lib.createTextLayer(options))
  return {
    before: text,
    selected,
    row: { filter: 1002, clear: 2004 }[kind as string] ?? at,
    kept,
    fresh,
    height,
    bottom: container.offsetHeight,
  }
}

for (const [name, type] of engines) {
  test(name, async (context) => {
    const browser = await type.launch()
    const page = await browser.newPage({
      viewport: { width: 800, height: 600 },
    })
    await addLayerReaders(page)
    const errors: string[] = []
    page.on("pageerror", (error) => errors.push(error.message))
    context.after(() => browser.close())

    for (const [label, shape] of Object.entries(shapes))
      for (const kind of changes) {
        // A row in one cell has no column to hide or add.
        if ("cells" in shape && (kind === "hide" || kind === "widen")) continue
        await context.test(`${label} keep their place: ${kind}`, async () => {
          await page.goto(`${base}test/unit/fixture.html`)
          await page.waitForFunction(() => window.ready)
          const { before, selected, row, kept, fresh, height, bottom } =
            await page.evaluate(change, { kind, shape })
          assert.equal(before, "note2004")
          if (kind === "filter" || kind === "clear")
            assert.deepEqual(selected, { text: before, isSameNode: true, row })
          // Hiding a column can take the selected cell's text node with it.
          else if (label === "uneven columns" && kind === "hide")
            assert.ok(Math.abs(selected.row! - row) < 100)
          else assert.equal(selected.row, row)
          assert.deepEqual(kept.places, fresh.places)
          assert.equal(kept.text, fresh.text)
          assert.equal(height, bottom)
        })
      }

    await context.test("resets in a row keep the match", async () => {
      await page.goto(`${base}test/unit/fixture.html`)
      await page.waitForFunction(() => window.ready)
      const result = await page.evaluate(() => {
        // The first row's text comes back later in the list.
        const all = Array.from({ length: 6000 }, (_, i) => [
          `id${i % 1500 ? i : 0}`,
          "plum",
        ])
        const container = document.getElementById("track")!
        const scroller = document.getElementById("scroller")!
        let rows = all
        const layer = window.lib.createTextLayer({
          container,
          scrollElement: scroller,
          count: rows.length,
          rowHeight: 20,
          getText: (i) => rows[i],
        })
        container.style.height = "120000px"
        scroller.scrollTop = 1500 * 20
        layer.sync()
        const node = layer.select(1503, 0, 0, 6)!.startContainer
        const kept: unknown[] = []
        const steps = [
          (_: string[], i: number) => i % 3 === 0,
          (_: string[], i: number) => i % 9 === 0,
          () => true,
        ]
        for (const isIn of steps) {
          rows = all.filter(isIn)
          layer.reset(rows.length)
          const row = layer.rowOfSelection()!
          kept.push([rows[row][0], getSelection()!.anchorNode === node])
        }
        getSelection()!.removeAllRanges()
        container.style.height = "120000px"
        scroller.scrollTop = scroller.scrollHeight
        layer.sync()
        rows = all.slice(0, 500)
        layer.remove(500, 5500)
        layer.reset()
        const isWhole = rows.every(
          (cells, i) => layer.rows.heldText(i) === cells.join("\t"),
        )
        return { kept, isWhole, count: layer.count }
      })
      assert.deepEqual(result, {
        kept: Array.from({ length: 3 }, () => ["id1503", true]),
        isWhole: true,
        count: 500,
      })
    })

    await context.test(
      "a sparse filter keeps the match near its start",
      async () => {
        await page.goto(`${base}test/unit/fixture.html`)
        await page.waitForFunction(() => window.ready)
        const kept = await page.evaluate(() => {
          const all = Array.from({ length: 10_000 }, (_, i) => [
            `id${i}`,
            "plum",
          ])
          const container = document.getElementById("track")!
          const kept: string[] = []
          for (const groupSize of [undefined, 1])
            for (const every of [50, 400]) {
              let rows = all.filter((_, i) => i % every === 0)
              const layer = window.lib.createTextLayer({
                container,
                scrollElement: document.getElementById("scroller")!,
                count: rows.length,
                rowHeight: 20,
                groupSize,
                getText: (i) => rows[i],
              })
              layer.select(3, 0, 0, rows[3][0].length)
              rows = all
              layer.reset(rows.length)
              kept.push(
                `${layer.rowOfSelection()} ${getSelection()!.getRangeAt(0)}`,
              )
              layer.destroy()
            }
          return kept
        })
        assert.deepEqual(kept, [
          "150 id150",
          "1200 id1200",
          "150 id150",
          "1200 id1200",
        ])
      },
    )

    await context.test("reset reads only the new rows' sizes", async () => {
      await page.goto(`${base}test/unit/fixture.html`)
      await page.waitForFunction(() => window.ready)
      const result = await page.evaluate(() => {
        const all = Array.from({ length: 300 }, (_, i) => [`id${i}`, "plum"])
        const scroller = document.getElementById("scroller")!
        const container = document.getElementById("track")!
        container.style.height = "6000px"
        let rows = all
        const layer = window.lib.createTextLayer({
          container,
          scrollElement: scroller,
          count: rows.length,
          getText: (i) => rows[i],
          getRowStart: (i) => i * 20,
          getRowSize: (i) => {
            if (!rows[i]) throw new Error(`no row ${i}`)
            return 20
          },
        })
        scroller.scrollTop = 150 * 20
        layer.sync()
        layer.select(150, 0, 0, 5)
        rows = all.slice(60, 156)
        layer.reset(rows.length)
        return [
          layer.rowOfSelection(),
          getSelection()!.toString(),
          layer.element.offsetHeight,
        ]
      })
      assert.deepEqual(result, [90, "id150", 96 * 20])
    })

    await context.test(
      "a layer works after getText throws in reset",
      async () => {
        await page.goto(`${base}test/unit/fixture.html`)
        await page.waitForFunction(() => window.ready)
        const heights = await page.evaluate(() => {
          let isBroken = false
          const layer = window.lib.createTextLayer({
            container: document.getElementById("track")!,
            scrollElement: document.getElementById("scroller")!,
            count: 1000,
            rowHeight: 20,
            getText: (i) => {
              if (isBroken && i === 700) throw new Error("not loaded")
              return [`id${i}`, "plum"]
            },
          })
          isBroken = true
          try {
            layer.reset()
          } catch {}
          isBroken = false
          const broken = layer.count
          layer.insert(broken, 10)
          const grown = layer.element.offsetHeight - broken * 20
          layer.reset(1000)
          return [grown, layer.element.offsetHeight]
        })
        assert.deepEqual(heights, [200, 20_000])
      },
    )

    await context.test("a match in a chat stays through a reset", async () => {
      await page.goto(`${base}test/unit/wrap.html`)
      await page.waitForFunction(() => window.ready)
      const result = await page.evaluate(async () => {
        const all = Array.from(
          { length: 900 },
          (_, i) => `message ${i} ` + "word ".repeat(i % 40),
        )
        const list = w.makeList([...all])
        const { rows, sizes, layer } = list
        w.scroller.scrollTop = w.scroller.scrollHeight / 2
        await w.frame()
        const at = layer.rows.inView()[0] + 5
        const range = layer.select(at, 0, 0, 7)!
        const node = range.startContainer
        const change = (next: string[]) => {
          const row = rows[layer.rowOfSelection()!]
          rows.splice(0, rows.length, ...next)
          sizes.splice(0, sizes.length, ...next.map(() => 40))
          list.place()
          layer.reset(rows.length)
          list.draw()
          const selection = getSelection()!
          return {
            isSame: selection.anchorNode === node && node.isConnected,
            text: selection.toString(),
            isSameRow: rows[layer.rowOfSelection()!] === row,
            isWhole: rows.every((row, i) => layer.rows.heldText(i) === row),
          }
        }
        const filtered = change(all.filter((_, i) => i % 3 === at % 3))
        const cleared = change(all)
        await w.frame()
        return { filtered, cleared, drift: w.drift(list) }
      })
      const kept = {
        isSame: true,
        text: "message",
        isSameRow: true,
        isWhole: true,
      }
      assert.deepEqual(result.filtered, kept)
      assert.deepEqual(result.cleared, kept)
      assert.ok(result.drift.count > 0)
      assert.ok(result.drift.max < 0.5, `${result.drift.max}px off`)
    })

    await context.test("no page errors", () => assert.deepEqual(errors, []))
  })
}
