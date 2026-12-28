// Columns when rows have different numbers of cells, in real browsers. Find
// reaches a row either way, so these checks read where each cell is drawn.
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { engines } from "./engines.ts"
import { addLayerReaders } from "./layer-dom.ts"
import type { Page } from "playwright"
import type { RowText, TextLayer, TextLayerOptions } from "find-layer"
import { serve } from "../../bench/lib.ts"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

declare global {
  var mountRows: (
    rows: RowText[],
    extra?: Partial<TextLayerOptions> & { variable?: boolean },
  ) => TextLayer
  var leftOf: (word: string) => number
  var loops: number
  var leftsOf: (row: number) => number[]
}

async function open(page: Page, suffix = "") {
  // Changing only the hash wouldn't load the page again.
  await page.goto("about:blank")
  await page.goto(`${base}test/unit/fixture.html${suffix}`)
  await page.waitForFunction(() => window.ready)
  await page.evaluate(() => {
    let layer: TextLayer
    window.mountRows = (rows, { variable, ...extra } = {}) => {
      const container = document.getElementById("track")!
      container.style.height = "4000px"
      layer = window.lib.createTextLayer({
        container,
        scrollElement: document.getElementById("scroller")!,
        count: rows.length,
        getText: (i) => rows[i],
        ...(variable
          ? { getRowStart: (i) => i * 20, getRowSize: () => 20 }
          : { rowHeight: 20 }),
        columns: [0, 120, 300],
        ...extra,
      })
      return layer
    }
    window.leftOf = (word) => {
      for (const n of textNodesOf(layer.element)) {
        const at = n.data.search(new RegExp(`${word}(?!\\d)`))
        if (at < 0) continue
        const range = document.createRange()
        range.setStart(n, at)
        range.setEnd(n, at + word.length)
        const track = document.getElementById("track")!
        return Math.round(
          range.getBoundingClientRect().left -
            track.getBoundingClientRect().left,
        )
      }
      return -1
    }
    window.leftsOf = (row) =>
      ["id", "name", "state"].map((cell) => leftOf(cell + row))
  })
}

const cells = (i: number): RowText => [`id${i}`, `name${i}`, `state${i}`]
const list = (first: RowText, count = 200): RowText[] =>
  Array.from({ length: count }, (_, i) => (i ? cells(i) : first))

for (const [name, type] of engines) {
  test(name, async (context) => {
    const browser = await type.launch()
    const page = await browser.newPage({
      viewport: { width: 800, height: 600 },
    })
    await addLayerReaders(page)
    const errors: string[] = []
    page.setDefaultTimeout(5000)
    page.on("pageerror", (e) => errors.push(e.message))
    context.after(() => browser.close())

    for (const [kind, first] of [
      ["a string", "Group header"],
      ["one cell", ["Group header"]],
      ["two cells", ["Group header", "note"]],
      ["no text", ""],
    ] as const)
      for (const extra of [
        {},
        { columns: "120px 180px 1fr" },
        { columns: undefined },
        { variable: true },
        { variable: true, groupSize: 1 },
        { split: "all" as const },
      ])
        await context.test(
          `columns line up under a first row with ${kind} (${JSON.stringify(extra)})`,
          async () => {
            await open(page)
            const out = await page.evaluate(
              ({ rows, extra }) => {
                mountRows(rows, extra)
                return [leftsOf(1), leftsOf(5), leftOf("Group header")]
              },
              { rows: list(first), extra },
            )
            const edges =
              "columns" in extra && !extra.columns
                ? [0, 200, 400]
                : [0, 120, 300]
            assert.deepEqual(out, [edges, edges, first ? 0 : -1])
          },
        )

    if (name === "firefox")
      for (const extra of [{}, { variable: true }])
        await context.test(
          `a match below the view moves to its column (${JSON.stringify(extra)})`,
          async () => {
            await open(page)
            const left = await page.evaluate(
              async ({ rows, extra }) => {
                const layer = mountRows(rows, extra)
                const node = textNodesOf(layer.element).find((n) =>
                  n.data.includes("state30"),
                )!
                const at = node.data.indexOf("state30")
                const selected = new Promise((resolve) =>
                  document.addEventListener("selectionchange", resolve, {
                    once: true,
                  }),
                )
                getSelection()!.setBaseAndExtent(node, at, node, at + 7)
                await selected
                return getSelection()!.getRangeAt(0).getBoundingClientRect()
                  .left
              },
              { rows: list(cells(0)), extra },
            )
            assert.equal(Math.round(left), 300)
          },
        )

    await context.test("a short row in the middle keeps its text", async () => {
      await open(page)
      const rows = list(cells(0))
      rows[2] = "Group header that is wider than its column"
      rows[4] = ["Subtotal"]
      const out = await page.evaluate((rows) => {
        mountRows(rows)
        return [
          leftsOf(1),
          leftOf("Group header that is wider than its column"),
          leftsOf(3),
          leftOf("Subtotal"),
          leftsOf(5),
        ]
      }, rows)
      assert.deepEqual(out, [[0, 120, 300], 0, [0, 120, 300], 0, [0, 120, 300]])
    })

    for (const suffix of ["", "?apple"])
      await context.test(
        `rows that load later line up and keep a match's range ${suffix}`,
        async () => {
          await open(page, suffix)
          const out = await page.evaluate(
            (loaded) => {
              const rows: RowText[] = loaded.map((_, i) =>
                i === 6 ? "Group header" : "",
              )
              const layer = mountRows(rows)
              const match = layer.select(6, 0, 6, 12)!
              const node = match.startContainer
              const load = (i: number) => {
                rows[i] = loaded[i]
                layer.update(i)
              }
              load(9)
              load(150)
              const isSameNode = match.startContainer === node
              for (const i of [0, 1, 3]) load(i)
              layer.sync()
              return {
                lefts: [0, 1, 3, 9].map(leftsOf),
                match: getSelection()!.toString(),
                isSameNode,
                header: leftOf("Group header"),
              }
            },
            list(cells(0)),
          )
          assert.deepEqual(out, {
            lefts: Array.from({ length: 4 }, () => [0, 120, 300]),
            match: "header",
            isSameNode: true,
            header: 0,
          })
        },
      )

    for (const extra of [{}, { variable: true, groupSize: 1 }])
      await context.test(
        `right-to-left columns match a list of full rows (${JSON.stringify(extra)})`,
        async () => {
          await open(page)
          const out = await page.evaluate(
            ({ lists, extra }) => {
              document.getElementById("track")!.dir = "rtl"
              return lists.map((rows) => {
                const layer = mountRows(rows, extra)
                const lefts = leftsOf(3)
                layer.destroy()
                return lefts
              })
            },
            { lists: [list("Group header"), list(cells(0))], extra },
          )
          assert.deepEqual(out[0], out[1])
        },
      )

    for (const dir of ["ltr", "rtl"])
      await context.test(
        `the layer covers rows wider than its container (${dir})`,
        async () => {
          await open(page)
          const out = await page.evaluate(
            ({ rows, dir }) => {
              const track = document.getElementById("track")!
              track.dir = dir
              const row = document.createElement("div")
              row.style.cssText = "height:20px;width:1200px"
              track.append(row)
              const columns = "1fr 1fr 200px"
              const layer = mountRows(rows, { columns })
              const read = () => {
                const block = textNodesOf(layer.element)
                  .find((node) => node.data.includes("state3"))!
                  .parentElement!.closest(".fl-group")!
                return {
                  covered: block.getBoundingClientRect().width,
                  scrolls: track.scrollWidth,
                  lefts: leftsOf(3),
                }
              }
              const out = [read()]
              row.style.width = "700px"
              layer.setColumns("200px 1fr 200px")
              out.push(read())
              row.style.width = "100%"
              layer.measure()
              out.push(read())
              return { out, width: track.clientWidth }
            },
            { rows: list(cells(0)), dir },
          )
          assert.deepEqual(
            out.out.map(({ covered, scrolls }) => [covered, scrolls]),
            [
              [1200, 1200],
              [700, 700],
              [out.width, out.width],
            ],
          )
          if (dir === "ltr")
            assert.deepEqual(
              out.out.map(({ lefts }) => lefts),
              [
                [0, 500, 1000],
                [0, 200, 500],
                [0, 200, out.width - 200],
              ],
            )
        },
      )

    await context.test(
      "something past the edge for a moment leaves the list as it was",
      async () => {
        await open(page)
        const out = await page.evaluate(
          async (rows) => {
            const track = document.getElementById("track")!
            const layer = mountRows(rows, { columns: "1fr 1fr 100px" })
            const before = [track.scrollWidth, ...leftsOf(3)]
            const row = document.createElement("div")
            row.style.cssText = "height:20px;white-space:nowrap"
            row.textContent = "long ".repeat(400)
            track.append(row)
            layer.sync()
            const during = leftsOf(3)
            row.remove()
            layer.sync()
            await new Promise((resolve) => setTimeout(resolve, 200))
            return { before, during, after: [track.scrollWidth, ...leftsOf(3)] }
          },
          list(cells(0)),
        )
        assert.deepEqual(out.during, out.before.slice(1))
        assert.deepEqual(out.after, out.before)
      },
    )

    await context.test("rows drawn after a scroll are covered", async () => {
      await open(page)
      const out = await page.evaluate(
        async (rows) => {
          const track = document.getElementById("track")!
          const layer = mountRows(rows, { columns: undefined })
          const read = () =>
            textNodesOf(layer.element)
              .find((node) => node.data.includes("state3"))!
              .parentElement!.closest(".fl-group")!
              .getBoundingClientRect().width
          const settle = () =>
            new Promise((resolve) => setTimeout(resolve, 200))
          layer.sync()
          const row = document.createElement("div")
          row.style.cssText = "height:20px;width:1200px"
          track.append(row)
          await settle()
          const out = [read()]
          row.style.width = "700px"
          layer.sync()
          out.push(read())
          await settle()
          out.push(read())
          return out
        },
        list(cells(0)),
      )
      assert.deepEqual(out, [1200, 1200, 700])
    })

    await context.test("a row edited to be wider is covered", async () => {
      await open(page)
      const out = await page.evaluate(
        async (rows) => {
          const track = document.getElementById("track")!
          const row = document.createElement("div")
          row.style.cssText = "height:20px;width:100%"
          track.append(row)
          const layer = mountRows(rows, { columns: undefined })
          const wait = (ms: number) =>
            new Promise((resolve) => setTimeout(resolve, ms))
          layer.sync()
          await wait(60)
          rows[3] = ["id3", "name3", "state3 " + "long ".repeat(100)]
          layer.update(3)
          await wait(60)
          row.style.width = "1200px"
          await wait(300)
          return textNodesOf(layer.element)
            .find((node) => node.data.includes("state3"))!
            .parentElement!.closest(".fl-group")!
            .getBoundingClientRect().width
        },
        list(cells(0)),
      )
      assert.equal(out, 1200)
    })

    await context.test(
      "a single wide child doesn't set the columns",
      async () => {
        await open(page)
        const out = await page.evaluate(
          (rows) => {
            const track = document.getElementById("track")!
            const plain = mountRows(rows, { columns: "1fr 1fr 100px" })
            const before = leftsOf(0)
            plain.destroy()
            track.insertAdjacentHTML(
              "beforeend",
              '<div style="width:100%;height:20px"><div style="width:1200px;height:20px"></div></div>',
            )
            mountRows(rows, { columns: "1fr 1fr 100px" })
            return [before, leftsOf(0)]
          },
          list(cells(0)).slice(0, 1),
        )
        assert.deepEqual(out[1], out[0])
      },
    )

    await context.test("wide rows in a wrapper set the columns", async () => {
      await open(page)
      const out = await page.evaluate(
        (rows) => {
          const track = document.getElementById("track")!
          track.insertAdjacentHTML(
            "beforeend",
            '<div style="width:100%"><div style="height:20px;width:1200px"></div></div>',
          )
          mountRows(rows, { columns: "1fr 1fr 100px" })
          return leftsOf(3)
        },
        list(cells(0)),
      )
      assert.deepEqual(out, [0, 550, 1100])
    })

    await context.test("resizing under wide rows causes no loop", async () => {
      await open(page)
      await page.evaluate(() => {
        const track = document.getElementById("track")!
        document.body.append(track)
        const row = document.createElement("div")
        row.style.cssText = "height:20px;width:1200px"
        track.append(row)
        mountRows([["id0", "name0", "state0"]], {
          scrollElement: window,
          columns: "200px 1fr 1fr",
        })
        window.loops = 0
        addEventListener("error", () => window.loops++)
      })
      for (const width of [500, 650, 800]) {
        await page.setViewportSize({ width, height: 600 })
        await page.waitForTimeout(100)
      }
      assert.equal(await page.evaluate(() => window.loops), 0)
    })

    await context.test(
      "text longer than its row doesn't widen the list",
      async () => {
        await open(page)
        const out = await page.evaluate(
          (rows) => {
            const track = document.getElementById("track")!
            mountRows(rows, { columns: undefined })
            return track.scrollWidth - track.clientWidth
          },
          Array.from({ length: 200 }, () => "long ".repeat(400)),
        )
        assert.equal(out, 0)
      },
    )

    await context.test("a wider row moves rows already drawn", async () => {
      await open(page)
      const out = await page.evaluate(
        (rows) => {
          const short = rows.map((row): RowText => row.slice(0, 2))
          const layer = mountRows(short, { columns: undefined })
          const before = [leftOf("id2"), leftOf("name2")]
          short[150] = rows[150]
          layer.update(150)
          return [before, [leftOf("id2"), leftOf("name2")]]
        },
        list(cells(0)),
      )
      assert.deepEqual(out, [
        [0, 300],
        [0, 200],
      ])
    })

    for (const start of [0, 1])
      await context.test(
        `rows inserted into a layer of ${start} rows line up`,
        async () => {
          await open(page)
          const out = await page.evaluate(
            ({ all, start }) => {
              const rows = all.slice(0, start)
              const layer = mountRows(rows)
              rows.push(...all.slice(start))
              layer.setCount(rows.length)
              layer.sync()
              return [leftOf("Group header"), leftsOf(1), leftsOf(5)]
            },
            { all: list("Group header"), start },
          )
          assert.deepEqual(out, [0, [0, 120, 300], [0, 120, 300]])
        },
      )

    await context.test(
      "searchable leaves the same cells out whatever the first row holds",
      async () => {
        await open(page)
        const out = await page.evaluate((rows) => {
          const read = (searchable: boolean[]) => {
            const layer = mountRows(rows, { searchable })
            const out = [
              leftOf("Group header"),
              ...leftsOf(3),
              layer.select(3, 2, 0, 5)?.toString(),
              layer.select(3, searchable.indexOf(false), 0, 2)?.toString(),
            ]
            layer.destroy()
            return out
          }
          return [read([true, false, true]), read([false, true, true])]
        }, list("Group header"))
        assert.deepEqual(out, [
          [0, 0, -1, 300, "state", undefined],
          [-1, -1, 120, 300, "state", undefined],
        ])
      },
    )

    await context.test(
      "building reads each row once and keeps wide rows in small groups",
      async () => {
        await open(page)
        const out = await page.evaluate(() => {
          let reads = 0
          const layer = mountRows([], {
            count: 1000,
            columns: undefined,
            getText(i) {
              reads++
              return i
                ? Array.from({ length: 200 }, (_, c) => `${c}`)
                : "Group header"
            },
          })
          return [reads, layer.stats().groups]
        })
        // Chromium reads the first rows again when they turn out too wide for a grid.
        assert.deepEqual(out, [name === "chromium" ? 1002 : 1000, 100])
      },
    )

    await context.test(
      "without beforematch, a list stops drawing hidden rows once it has columns",
      { skip: name === "webkit" },
      async () => {
        await open(page, "#no-until-found")
        const out = await page.evaluate((all) => {
          const read = (layer: TextLayer) => [
            layer.reachesHiddenRows,
            layer.element.querySelectorAll(
              ".fl-group[aria-hidden]:not(.fl-ruler)",
            ).length,
            ...leftsOf(1),
          ]
          const rows: RowText[] = all.map(() => "")
          const layer = mountRows(rows, { groupSize: 1 })
          const before = read(layer)[0]
          rows[1] = all[1]
          layer.update(1)
          const updated = read(layer)
          layer.destroy()
          return [before, updated, read(mountRows(all, { groupSize: 1 }))]
        }, list("Group header"))
        const expected = [false, 0, 0, 120, 300]
        assert.deepEqual(out, [true, expected, expected])
      },
    )

    await context.test("no page errors", () => assert.deepEqual(errors, []))
  })
}
