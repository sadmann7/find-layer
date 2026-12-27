// Firefox checks every open match in the same tree on each text change, so the
// layer keeps its blocks in small shadow roots there and nowhere else.
import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { PNG } from "pngjs"
import type { Page } from "playwright"
import type { TextLayerOptions } from "find-layer"
import { engines } from "./engines.ts"
import { addLayerReaders } from "./layer-dom.ts"
import { serve } from "../../bench/lib.ts"

let server: import("node:http").Server, base: string
before(async () => {
  ;({ server, base } = await serve(path.resolve(import.meta.dirname, "../..")))
})
after(() => server.close())

async function open(page: Page, css = "p {}") {
  await page.goto(`${base}test/unit/fixture.html`)
  await page.waitForFunction(() => window.ready)
  await page.addStyleTag({ content: css })
  await page.evaluate(() => {
    const container = document.getElementById("track")!
    container.style.height = "40000px"
    window.mountList = (extra = {}) => {
      const rows = Array.from({ length: 2000 }, (_, i) => `ID-${i}`)
      const options: TextLayerOptions = {
        container,
        scrollElement: document.getElementById("scroller")!,
        count: rows.length,
        getText: (i) => [rows[i], "name", "note"],
        rowHeight: 20,
        columns: [0, 120, 240],
        groupSize: 10,
        ...extra,
      }
      return { rows, layer: window.lib.createTextLayer(options) }
    }
    // The blocks in each tree, or none for blocks in the layer's own tree.
    window.rootSizes = (root) => {
      const hosts = Array.from(root.children).filter((el) => el.shadowRoot)
      return hosts.flatMap(({ shadowRoot }) => [
        Array.from(shadowRoot!.children).filter((el) => !el.shadowRoot).length,
        ...window.rootSizes(shadowRoot!),
      ])
    }
  })
}

for (const [name, type] of engines) {
  test(name, async (t) => {
    const browser = await type.launch()
    const page = await browser.newPage()
    await addLayerReaders(page)
    t.after(() => browser.close())
    const isFirefox = name === "firefox"

    await t.test(
      "only plain multi-row blocks in Firefox use roots",
      async () => {
        await open(page)
        const sizes = await page.evaluate(() => {
          const sizesWith = (extra?: Partial<TextLayerOptions>) => {
            const { layer } = window.mountList(extra)
            const sizes = window.rootSizes(layer.element)
            layer.destroy()
            return sizes
          }
          return {
            plain: sizesWith(),
            split: sizesWith({ split: "all" }),
            selectable: sizesWith({ selectable: window.mouseSelection }),
            rowBlocks: sizesWith({ groupSize: 1 }),
            chatRows: sizesWith({
              groupSize: 1,
              getText: (i) => `ID-${i}`,
              getRowStart: (i) => i * 20,
              getRowSize: () => 20,
            }),
          }
        })
        const roots = isFirefox ? Array(20).fill(10) : []
        assert.deepEqual(sizes, {
          plain: roots,
          split: roots,
          selectable: roots,
          rowBlocks: [],
          chatRows: [],
        })
      },
    )

    if (isFirefox)
      await t.test("selected text keeps the page's colors", async () => {
        const drag = async (css: string) => {
          await open(page, css)
          await page.evaluate(() => {
            window.mountList({ selectable: window.mouseSelection })
          })
          await page.mouse.move(12, 50)
          await page.mouse.down()
          await page.mouse.move(200, 130, { steps: 4 })
          await page.mouse.up()
          const { data } = PNG.sync.read(await page.screenshot())
          let green = 0
          for (let i = 0; i < data.length; i += 4)
            if (data[i] < 20 && data[i + 1] > 150 && data[i + 2] < 20) green++
          return green
        }
        assert.equal(await drag("p {}"), 0)
        assert.ok((await drag("::selection { background: #00aa00 }")) > 500)
      })

    await t.test("roots stay small and ordered through edits", async () => {
      await open(page)
      const out = await page.evaluate(() => {
        const { rows, layer } = window.mountList()
        const match = textNodesOf(layer.element).find((node) =>
          node.data.includes("ID-505"),
        )!
        const range = document.createRange()
        range.setStart(match, match.data.indexOf("ID-505"))
        range.setEnd(match, range.startOffset + 6)
        let id = 2000
        let largest = 0
        let isInOrder = true
        const check = () => {
          largest = Math.max(largest, ...window.rootSizes(layer.element))
          const text = textOf(layer.element).match(/ID-\d+/g) ?? []
          isInOrder &&= text.join() === rows.join()
        }
        const insert = (at: number, n: number) => {
          rows.splice(at, 0, ...Array.from({ length: n }, () => `ID-${id++}`))
          layer.insert(at, n)
          check()
        }
        const remove = (at: number, n: number) => {
          rows.splice(at, n)
          layer.remove(at, n)
          check()
        }
        for (let i = 0; i < 15; i++) insert(0, 30)
        for (let i = 0; i < 15; i++) insert(450 + 1050, 30)
        insert(0, 1000)
        insert(1460, 1000)
        for (let i = 0; i < 40; i++) insert(rows.length, 7)
        const kept = range.toString()
        remove(100, 900)
        remove(rows.length - 900, 900)
        remove(0, rows.length)
        const left = window.rootSizes(layer.element)
        insert(0, 250)
        return { largest, isInOrder, kept, left, again: rows.length }
      })
      assert.deepEqual(
        { ...out, largest: out.largest <= 10 },
        {
          largest: true,
          isInOrder: true,
          kept: "ID-505",
          left: [],
          again: 250,
        },
        JSON.stringify(out),
      )
      assert.equal(out.largest > 0, isFirefox)
    })

    await t.test("page styles for the blocks reach their text", async () => {
      await open(
        page,
        `.fl-layer .fl-group { color: rgb(1, 2, 3); font: 700 15px/1.2 serif;
          letter-spacing: 2px; padding-inline-start: 30px }`,
      )
      for (const dir of ["ltr", "rtl"])
        for (const variable of [false, true]) {
          const out = await page.evaluate(
            ([dir, variable]) => {
              const scroller = document.getElementById("scroller")!
              scroller.dir = dir as string
              const { layer } = window.mountList(
                variable
                  ? { getRowStart: (i) => i * 20, getRowSize: () => 20 }
                  : {},
              )
              const range = layer.select(3, 0, 0, 4)!
              const box = range.getBoundingClientRect()
              const track = layer.element.getBoundingClientRect()
              const { color, fontWeight, fontSize, letterSpacing } =
                getComputedStyle(range.startContainer.parentElement!)
              layer.destroy()
              return {
                inset: Math.round(
                  dir === "rtl"
                    ? track.right - box.right
                    : box.left - track.left,
                ),
                style: [color, fontWeight, fontSize, letterSpacing],
              }
            },
            [dir, variable] as const,
          )
          assert.deepEqual(
            out,
            { inset: 30, style: ["rgb(1, 2, 3)", "700", "15px", "2px"] },
            `${dir} ${variable}`,
          )
        }
    })

    await t.test("cells sit in their columns in both directions", async () => {
      await open(page)
      for (const dir of ["ltr", "rtl"])
        for (const words of [
          ["ID", "name", "note"],
          ["שם", "קוד", "הערה"],
          ["שם", "name", "הערה"],
        ]) {
          const edges = await page.evaluate(
            ([dir, words]) => {
              document.getElementById("scroller")!.dir = dir as string
              const { layer } = window.mountList({ getText: () => words })
              const track = layer.element.getBoundingClientRect()
              const edges = Array.from(words, (word, c) => {
                const box = layer
                  .select(3, c, 0, word.length)!
                  .getBoundingClientRect()
                return Math.abs(
                  Math.round(
                    dir === "rtl"
                      ? track.right - box.right
                      : box.left - track.left,
                  ),
                )
              })
              layer.destroy()
              return edges
            },
            [dir, words] as const,
          )
          // WebKit's text boxes can be a pixel off.
          assert.ok(
            edges.every((edge, c) => Math.abs(edge - c * 120) <= 1),
            `${dir} ${words}: ${edges}`,
          )
        }
    })

    for (const wide of [1, 3, 55])
      await t.test(
        `roots stay small and line up when row ${wide} is the first full row`,
        async () => {
          await open(page)
          for (const dir of ["ltr", "rtl"]) {
            const out = await page.evaluate(
              ([dir, wide]) => {
                document.getElementById("scroller")!.dir = dir as string
                const cells = Array.from({ length: 40 }, (_, c) => `c${c}`)
                const { layer } = window.mountList({
                  getText: (i) => (i < +wide ? "Group header" : cells),
                  columns: cells.map((_, c) => c * 60),
                  groupSize: undefined,
                })
                const track = layer.element.getBoundingClientRect()
                const edges = [wide as number, 700, 1999].map((row) => {
                  const box = layer
                    .select(row, 2, 0, 2)!
                    .getBoundingClientRect()
                  return dir === "rtl"
                    ? track.right - box.right
                    : box.left - track.left
                })
                const sizes = window.rootSizes(layer.element)
                layer.destroy()
                return { edges, largest: Math.max(0, ...sizes) }
              },
              [dir, wide] as const,
            )
            // WebKit's text boxes can be a pixel off.
            assert.ok(
              out.edges.every((edge) => Math.abs(edge - 120) <= 1),
              `${dir}: ${out.edges}`,
            )
            assert.equal(out.largest, isFirefox ? 10 : 0)
          }
        },
      )

    await t.test(
      "a row that loads later moves rows in other roots",
      async () => {
        await open(page)
        const out = await page.evaluate(() => {
          const rows: (string | string[])[] = Array.from(
            { length: 400 },
            () => ["ID", "name"],
          )
          rows[0] = "Group header"
          const { layer } = window.mountList({
            count: rows.length,
            getText: (i) => rows[i],
            columns: undefined,
            groupSize: 2,
          })
          document.getElementById("scroller")!.scrollTop = 200
          layer.sync()
          const track = document.getElementById("track")!
          const edgeOf = (row: number) => {
            const box = blocksOf(layer.element)
              .flatMap((block) => textNodesOf(block))
              .filter((node) => node.data.includes("name"))[row - 1]
            const range = document.createRange()
            range.selectNodeContents(box)
            return Math.round(
              (range.getBoundingClientRect().left -
                track.getBoundingClientRect().left) /
                (track.clientWidth / 6),
            )
          }
          const before = [edgeOf(15), edgeOf(25)]
          rows[300] = ["ID", "name", "note"]
          layer.update(300)
          return { before, after: [edgeOf(15), edgeOf(25)] }
        })
        assert.deepEqual(out, { before: [3, 3], after: [2, 2] })
      },
    )

    await t.test("a reveal reaches listeners on the page once", async () => {
      await open(page)
      const events = await page.evaluate(() => {
        const events: string[] = []
        const { layer } = window.mountList({
          onReveal: ({ groupStart }) => events.push(`reveal ${groupStart}`),
        })
        for (const capture of [true, false])
          document.addEventListener(
            "beforematch",
            () => events.push(capture ? "capture" : "bubble"),
            capture,
          )
        blocksOf(layer.element)[150].dispatchEvent(
          new Event("beforematch", { bubbles: true }),
        )
        return events
      })
      assert.deepEqual(events.toSorted(), ["bubble", "capture", "reveal 1500"])
    })
  })
}
