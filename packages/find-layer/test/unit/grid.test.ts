import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { engines } from "./engines.ts"
import { addLayerReaders } from "./layer-dom.ts"
import type { Page } from "playwright"
import type { TextLayer, TextLayerOptions } from "find-layer"
import { serve } from "../../bench/lib.ts"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

interface Grid {
  rows: string[][]
  scroller: HTMLElement
  track: HTMLElement
  make(options?: Partial<TextLayerOptions>): TextLayer
  /** A list screen readers can read. From 100,000 cells, Chromium gets grids. */
  makeLong(count: number, options?: Partial<TextLayerOptions>): TextLayer
  /** Makes one in `every` empty edits take this long, as open matches do. */
  slowEdits(ms: number, every?: number): () => void
  frame(): Promise<number>
  place(layer: TextLayer, row: number): number[]
  /** Whether a row's cells start at their columns, 70 px apart. */
  placeCells(layer: TextLayer, row: number, cells: number): boolean
  grids(layer: TextLayer): number
  /** A range like Find's match, which selects nothing. */
  match(layer: TextLayer, ...at: Parameters<TextLayer["select"]>): Range
}

declare global {
  // oxlint-disable-next-line no-var
  var g: Grid
}

async function open(page: Page) {
  await page.goto(`${base}test/unit/fixture.html`)
  await page.waitForFunction(() => window.ready)
  await page.evaluate(() => {
    const rows = Array.from({ length: 1000 }, (_, i) => [
      `ID-${i}`,
      `name ${i}`,
      `note ${i}`,
    ])
    const track = document.getElementById("track")!
    const scroller = document.getElementById("scroller")!
    track.style.height = "20000px"
    window.g = {
      rows,
      scroller,
      track,
      make: (options) =>
        window.lib.createTextLayer({
          container: track,
          scrollElement: scroller,
          count: rows.length,
          getText: (i) => rows[i],
          rowHeight: 20,
          columns: [0, 120, 240],
          ariaHidden: true,
          ...options,
        }),
      makeLong(count, options) {
        track.style.height = count * 20 + "px"
        return window.g.make({
          ariaHidden: false,
          count,
          getText: (i) => rows[i % rows.length],
          ...options,
        })
      },
      slowEdits(ms, every = 1) {
        const { deleteData } = CharacterData.prototype
        let edits = 0
        CharacterData.prototype.deleteData = function (offset, count) {
          const isSlow = !count && ++edits % every === 0
          const end = performance.now() + (isSlow ? ms : 0)
          while (performance.now() < end);
          deleteData.call(this, offset, count)
        }
        return () => (CharacterData.prototype.deleteData = deleteData)
      },
      frame: () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        ),
      place(layer, row) {
        const from = track.getBoundingClientRect()
        const boxes = rows[row].flatMap((text, c) =>
          text ? layer.select(row, c, 0, 1)!.getBoundingClientRect() : [],
        )
        const lefts = boxes.map((box) => Math.round(box.left - from.left))
        const tops = boxes.map((box) => Math.floor((box.top - from.top) / 20))
        return tops.every((top) => top === row) ? lefts : [NaN, ...tops]
      },
      placeCells(layer, row, cells) {
        const from = track.getBoundingClientRect()
        return Array.from({ length: cells }, (_, c) => c).every((c) => {
          const box = layer.select(row, c, 0, 1)!.getBoundingClientRect()
          return (
            Math.abs(box.left - from.left - c * 70) < 1 &&
            Math.floor((box.top - from.top) / 20) === row
          )
        })
      },
      grids: (layer) => layer.element.querySelectorAll(".fl-grid").length,
      match(layer, ...at) {
        const range = layer.select(...at)!.cloneRange()
        getSelection()!.removeAllRanges()
        return range
      },
    }
  })
}

for (const [name, type] of engines) {
  const isChromium = name === "chromium"
  test(name, async (context) => {
    const browser = await type.launch()
    const page = await browser.newPage({
      viewport: { width: 800, height: 600 },
    })
    await addLayerReaders(page)
    const errors: string[] = []
    page.on("pageerror", (e) => errors.push(e.message))
    context.after(() => browser.close())

    await context.test("only Chromium leaves rows uncut", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        const layer = g.make()
        await g.frame()
        return {
          grids: g.grids(layer),
          isCut: !!blocksOf(layer.element)[0].querySelector(".fl-sp"),
          place: g.place(layer, 5),
          fonts: Array.from(document.fonts).length,
        }
      })
      assert.deepEqual(out, {
        grids: isChromium ? 10 : 0,
        isCut: !isChromium,
        place: [0, 120, 240],
        fonts: isChromium ? 2 : 0,
      })
    })

    if (!isChromium) return

    const wide = Array.from({ length: 31 }, (_, c) => `c${c}`)
    const cases: Record<
      string,
      { css?: string; options?: Partial<TextLayerOptions>; wide?: boolean }
    > = {
      "cut whole": { options: { split: "all" } },
      "of varying heights": {
        options: { getRowStart: (i) => i * 20, getRowSize: () => 20 },
      },
      "right-to-left": { css: "direction: rtl" },
      "with letter-spacing": { css: "letter-spacing: 1px" },
      "aligned right": { css: "text-align: right" },
      "of more than 30 columns": { wide: true },
      "with a cell past 20,000 px": { options: { columns: [0, 120, 40000] } },
    }
    for (const [kind, { css = "", options, wide: isWide }] of Object.entries(
      cases,
    ))
      await context.test(`a list ${kind} is cut`, async () => {
        await open(page)
        const out = await page.evaluate(
          async ({ css, isWide, wide, kind, plain }) => {
            const options: Partial<TextLayerOptions> = plain
            if (kind === "of varying heights")
              Object.assign(options, {
                getRowStart: (i: number) => i * 20,
                getRowSize: () => 20,
              })
            g.track.style.cssText += css
            if (isWide) {
              g.rows.fill(wide)
              options.columns = undefined
            }
            const layer = g.make(options)
            await g.frame()
            return {
              grids: g.grids(layer),
              cells: layer.element.querySelectorAll(".fl-sp").length > 0,
              text: textOf(blocksOf(layer.element)[0]).split("\n")[3],
            }
          },
          {
            css,
            isWide,
            wide,
            kind,
            plain: JSON.parse(JSON.stringify(options ?? {})),
          },
        )
        assert.deepEqual(out, {
          grids: 0,
          cells: true,
          text: isWide ? wide.join("\t") : "ID-3\tname 3\tnote 3",
        })
      })

    const openSelectable = async () => {
      await open(page)
      return page.evaluate(async () => {
        const layer = g.make({ selectable: window.mouseSelection })
        await g.frame()
        return g.grids(layer)
      })
    }
    const scrollTo = (row: number) =>
      page.evaluate(async (row) => {
        g.scroller.scrollTop = row * 20
        await g.frame()
      }, row)
    const copyRows = async () => {
      await page.keyboard.press("ControlOrMeta+C")
      await page.evaluate(() => {
        const field = document.createElement("textarea")
        field.style.cssText = "position:fixed;top:0"
        document.body.append(field)
        field.focus({ preventScroll: true })
      })
      await page.keyboard.press("ControlOrMeta+V")
      return page.inputValue("textarea")
    }
    const rowsOf = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => from + i)
        .map((i) => `ID-${i}\tname ${i}\tnote ${i}`)
        .join("\n")

    await context.test("screen readers get cut rows", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        const layer = g.makeLong(100_000)
        await g.frame()
        const blocks = Array.from(blocksOf(layer.element)).slice(0, 10)
        return blocks.map((el) => [
          el.classList.contains("fl-grid"),
          el.querySelectorAll(".fl-sp").length > 0,
          el.textContent!.includes("\x85"),
        ])
      })
      const hidden = Array.from({ length: 9 }, () => [true, false, true])
      assert.deepEqual(out, [[false, true, false], ...hidden])
    })

    await context.test(
      "screen readers get the text of rows that edits are too slow to cut",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          const restore = g.slowEdits(0.7)
          const layer = g.makeLong(100_000)
          await g.frame()
          const [block] = blocksOf(layer.element)
          const read = () => [
            block.dataset.read?.split("\n").slice(0, 3),
            block.firstElementChild!.ariaHidden,
          ]
          const uncut = read()
          g.rows[1] = ["ID-1", "changed"]
          layer.update(1)
          const updated = read()
          g.rows.splice(0, 1)
          layer.remove(0)
          const removed = read()
          restore()
          await new Promise((r) => setTimeout(r, 600))
          getSelection()!.collapse(document.body, 0)
          await g.frame()
          const pressed = read()
          g.scroller.scrollTop = 5000
          await g.frame()
          g.scroller.scrollTop = 0
          await g.frame()
          return { uncut, updated, removed, pressed, cut: read() }
        })
        const row = (i: number) => `ID-${i}\tname ${i}\tnote ${i}`
        const changed = "ID-1\tchanged"
        assert.deepEqual(out, {
          uncut: [[row(0), row(1), row(2)], "true"],
          updated: [[row(0), changed, row(2)], "true"],
          removed: [[changed, row(2), row(3)], "true"],
          pressed: [[changed, row(2), row(3)], "true"],
          cut: [undefined, null],
        })
      },
    )

    await context.test("a focused block keeps its focus when cut", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        const restore = g.slowEdits(0.7)
        const layer = g.makeLong(100_000)
        await g.frame()
        const [block] = blocksOf(layer.element)
        const isUncut = () => block.classList.contains("fl-grid")
        layer.select(3, 1, 0, 1)
        layer.focusRow(3)
        await g.frame()
        const states = [isUncut()]
        let blurs = 0
        block.addEventListener("focusout", () => blurs++)
        restore()
        await new Promise((r) => setTimeout(r, 600))
        g.scroller.scrollTop = 40
        await g.frame()
        states.push(isUncut(), document.activeElement === block)
        return { states, blurs }
      })
      assert.deepEqual(out, { states: [true, false, true], blurs: 0 })
    })

    await context.test("only lists of 100,000 cells get grids", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        const counts = (count: number, options?: Partial<TextLayerOptions>) => {
          const layer = g.makeLong(count, options)
          const grids = g.grids(layer)
          layer.destroy()
          return [grids, document.fonts.size]
        }
        const oneCell = { getText: (i: number) => `row ${i}` }
        return [
          counts(1000),
          counts(33_333),
          counts(99_999, oneCell),
          counts(33_400),
          counts(100_000, oneCell),
        ]
      })
      assert.deepEqual(out, [
        [0, 0],
        [0, 0],
        [0, 0],
        [333, 2],
        [999, 2],
      ])
    })

    await context.test(
      "a query with a tab matches two cells of a hidden row in shorter lists",
      async () => {
        await open(page)
        const found = await page.evaluate(() => {
          g.makeLong(1000)
          return window.find("ID-700\tname 700")
        })
        assert.ok(found)
      },
    )

    await context.test(
      "selected text keeps its block uncut while matches slow edits down",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          const restore = g.slowEdits(0.1, 10)
          const layer = g.makeLong(100_000)
          await g.frame()
          const [block] = blocksOf(layer.element)
          const isUncut = () => block.classList.contains("fl-grid")
          const states = [isUncut()]
          await new Promise((r) => setTimeout(r, 600))
          const text = layer.select(3, 1, 0, 4)!.toString()
          await g.frame()
          states.push(isUncut())
          restore()
          return { states, text }
        })
        assert.deepEqual(out, { states: [true, true], text: "name" })
      },
    )

    for (const cells of [3, 10])
      await context.test(
        `a list of ${cells} columns crosses 100,000 cells and back`,
        async () => {
          await open(page)
          const out = await page.evaluate(async (cells) => {
            const texts: string[][] = []
            let made = 0
            const add = (n: number) => {
              for (let k = 0; k < n; k++) {
                const id = made++
                texts.push(
                  Array.from({ length: cells }, (_, c) => `r${id}c${c}.`),
                )
              }
            }
            const limit = Math.ceil(100_000 / cells)
            add(limit - 200)
            const layer = g.makeLong(texts.length, {
              getText: (i) => texts[i],
              columns: Array.from({ length: cells }, (_, c) => c * 70),
            })
            const resize = (count: number) => {
              if (count > texts.length) add(count - texts.length)
              else texts.length = count
              g.track.style.height = count * 20 + "px"
              layer.setCount(count)
            }
            await g.frame()
            await new Promise((r) => setTimeout(r, 200))
            const match = g.match(layer, 500, 1, 0, 6)
            g.scroller.scrollTop = 0
            await g.frame()
            layer.select(3, 2, 0, 4)
            await g.frame()
            layer.sync()
            const old = Array.from(blocksOf(layer.element)).slice(0, -1)
            const html = () => old.map((el) => el.outerHTML).join("")
            const read = () => [
              match.toString(),
              getSelection()!.toString(),
              layer.rowOfSelection(),
            ]
            const before = html()
            const grids = [g.grids(layer)]
            const reads = [read()]
            const isSame: boolean[] = []
            let mostGrids = 0
            for (let k = 0; k < 5; k++) {
              resize(limit + 300)
              await g.frame()
              mostGrids = Math.max(mostGrids, g.grids(layer))
              reads.push(read())
              isSame.push(html() === before)
              resize(limit - 100)
              await g.frame()
              reads.push(read())
              isSame.push(html() === before)
            }
            resize(limit + 300)
            await g.frame()
            getSelection()!.removeAllRanges()
            const placed = [2, limit - 150, limit + 50, limit + 299].map(
              (row) => [
                layer.rowOf(layer.select(row, 1, 0, 1)!.startContainer) !==
                  undefined,
                g.placeCells(layer, row, cells),
                layer.select(row, 1, 0, 99)!.toString() === texts[row][1],
              ],
            )
            // Rows go into a block from before the list was long.
            texts.splice(
              250,
              0,
              Array.from({ length: cells }, () => "new"),
            )
            layer.insert(250)
            await g.frame()
            g.scroller.scrollTop = 40_000
            await g.frame()
            const isKept = old.every((el) => el.isConnected)
            const order = [249, 250, 251].map((row) =>
              layer.select(row, 1, 0, 99)!.toString(),
            )
            grids.push(mostGrids)
            return { grids, reads, isSame, isKept, placed, order }
          }, cells)
          assert.equal(out.grids[0], 0)
          assert.ok(out.grids[1] > 1)
          for (const read of out.reads)
            assert.deepEqual(read, ["r500c1", "r3c2", 3])
          assert.ok(out.isSame.every(Boolean))
          assert.ok(out.isKept)
          for (const placed of out.placed)
            assert.deepEqual(placed, [true, true, true])
          assert.deepEqual(out.order, ["r249c1.", "new", "r250c1."])
        },
      )

    await context.test("rows added above others get grids too", async () => {
      await open(page)
      const grids = await page.evaluate(() => {
        const layer = g.makeLong(20_000)
        layer.insert(0, 20_000)
        return g.grids(layer)
      })
      // The block in view is cut.
      assert.equal(grids, 199)
    })

    await context.test("rows after a loading row get grids", async () => {
      await open(page)
      const out = await page.evaluate(() => {
        const layer = g.makeLong(1, {
          getText: (i) => (i ? g.rows[i % 1000] : "loading"),
        })
        g.track.style.height = 60_000 * 20 + "px"
        layer.setCount(60_000)
        return [g.grids(layer), g.place(layer, 950)]
      })
      assert.deepEqual(out, [599, [0, 120, 240]])
    })

    await context.test("a long list gets grids once a row widens", async () => {
      await open(page)
      const grids = await page.evaluate(() =>
        g.grids(
          g.makeLong(60_000, {
            getText: (i) => (i < 100 ? "loading" : g.rows[i % 1000]),
          }),
        ),
      )
      assert.equal(grids, 598)
    })

    for (const [kind, spacing, options] of [
      ["one row per block", "", { groupSize: 1 }],
      ["letter-spacing", "1px", {}],
      ["letter-spacing and ariaHidden", "1px", { ariaHidden: true }],
    ] as const)
      await context.test(
        `appends to a long list with ${kind} read no styles`,
        async () => {
          await open(page)
          const reads = await page.evaluate(
            ({ spacing, options }) => {
              g.scroller.style.letterSpacing = spacing
              const layer = g.makeLong(34_000, options)
              layer.setCount(34_001)
              const { getComputedStyle } = window
              let reads = 0
              window.getComputedStyle = (...args) => {
                reads++
                return getComputedStyle(...args)
              }
              for (let k = 2; k < 12; k++) layer.setCount(34_000 + k)
              window.getComputedStyle = getComputedStyle
              return reads
            },
            { spacing, options },
          )
          assert.equal(reads, 0)
        },
      )

    await context.test(
      "a long list with letter-spacing stays cut as it grows",
      async () => {
        await open(page)
        const grids = await page.evaluate(async () => {
          g.scroller.style.letterSpacing = "1px"
          const layer = g.makeLong(33_000)
          layer.setCount(35_000)
          await g.frame()
          return g.grids(layer)
        })
        assert.equal(grids, 0)
      },
    )

    await context.test("a mouse drag cuts only its blocks", async () => {
      assert.equal(await openSelectable(), 10)
      await page.mouse.move(1, 10)
      await page.mouse.down()
      await page.mouse.move(380, 50, { steps: 5 })
      await page.mouse.up()
      const { text, grids } = await page.evaluate(() => ({
        text: getSelection()!.toString(),
        grids: document.querySelectorAll(".fl-grid").length,
      }))
      assert.equal(text, rowsOf(0, 2))
      assert.equal(await copyRows(), rowsOf(0, 2))
      assert.equal(grids, 9)
    })

    for (const [direction, from, to, away] of [
      ["down", 0, 485, 0],
      ["up", 985, 510, 0],
      ["down to the next to last block", 510, 860, 200],
    ] as const)
      await context.test(
        `a drag ${direction} copies the hidden rows between`,
        async () => {
          assert.equal(await openSelectable(), 10)
          await scrollTo(from)
          const y = (row: number) =>
            page.evaluate(
              (row) =>
                row * 20 -
                g.scroller.scrollTop +
                g.scroller.getBoundingClientRect().top +
                10,
              row,
            )
          const isDown = from < to
          const [start, end] = [isDown ? from : from + 9, isDown ? to + 9 : to]
          await page.mouse.move(isDown ? 1 : 380, await y(start))
          await page.mouse.down()
          await page.mouse.move(200, 100, { steps: 3 })
          await scrollTo(to)
          await page.mouse.move(isDown ? 380 : 1, await y(end), { steps: 3 })
          await page.mouse.up()
          await scrollTo(away)
          assert.equal(
            await copyRows(),
            rowsOf(Math.min(start, end), Math.max(start, end)),
          )
        },
      )

    for (const isShadow of [false, true])
      await context.test(
        `a selection between hidden blocks copies whole${isShadow ? " in a shadow root" : ""}`,
        async () => {
          await open(page)
          await page.evaluate(async (isShadow) => {
            if (isShadow) {
              const host = document.body.appendChild(
                document.createElement("div"),
              )
              g.scroller.style.cssText = "height: 300px; overflow: auto"
              host.attachShadow({ mode: "open" }).append(g.scroller)
            }
            const layer = g.make({ selectable: window.mouseSelection })
            await g.frame()
            const [from, to] = [255, 455].map((row) => {
              const text = blocksOf(layer.element)[
                Math.floor(row / 100)
              ].querySelector("flrows")!.firstChild as Text
              return [text, text.data.indexOf(`ID-${row}`) + 1] as const
            })
            getSelection()!.setBaseAndExtent(...from, ...to)
          }, isShadow)
          assert.equal(await copyRows(), rowsOf(255, 455).slice(1, -23))
        },
      )

    const holdMatches = () =>
      page.evaluate(() => {
        const text = document.createTextNode("match")
        const ranges = Array.from({ length: 100_000 }, () => {
          const range = document.createRange()
          range.setEnd(text, 5)
          return range
        })
        Object.assign(window, { ranges })
      })
    const gridCount = () =>
      page.evaluate(() => document.querySelectorAll(".fl-grid").length)
    const dragRows = async (from: [number, number], to: [number, number]) => {
      await page.mouse.move(...from)
      await page.mouse.down()
      await page.mouse.move(...to, { steps: 5 })
      await page.mouse.up()
    }
    const copied = () =>
      page.evaluate(() => {
        const event = new ClipboardEvent("copy", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        })
        document.dispatchEvent(event)
        return event.clipboardData!.getData("text/plain")
      })

    const painted = () =>
      page.evaluate(() =>
        Array.from(CSS.highlights.get("fl-selected")!, (range) =>
          range.startContainer!.textContent!.slice(
            range.startOffset,
            range.endOffset,
          ),
        ),
      )

    for (const [direction, from, to] of [
      ["forwards", [1, 10], [380, 210]],
      ["backwards", [380, 210], [1, 10]],
    ] as [string, [number, number], [number, number]][])
      await context.test(
        `a drag ${direction} across blocks cuts none while Find holds many matches`,
        async () => {
          await openSelectable()
          await holdMatches()
          await scrollTo(95)
          await dragRows(from, to)
          assert.equal(await gridCount(), 10)
          assert.deepEqual(await painted(), rowsOf(95, 105).split(/[\t\n]/))
          assert.equal(await copyRows(), rowsOf(95, 105))
          assert.equal(await gridCount(), 10)
        },
      )

    await context.test(
      "keys move a selection the same way while Find holds many matches",
      async () => {
        const keys =
          "Down Right Right Left Left Left Up Up Control+Right Control+Right Control+Right Control+Right Control+Left Control+Left Control+Left Home Home Left Left End End Right Right Down Down Down Down Down Down End Control+Down Control+Up Up Up Up Up Up Up Up Up Up Up Up Up Up Up Up Up Up Home".split(
            " ",
          )
        const run = async (isCrowded: boolean) => {
          await open(page)
          await page.evaluate(async () => {
            g.rows[98] = ["ID-98"]
            g.rows[101] = ["ID-101", "", "a long note about row 101"]
            g.make({ selectable: window.mouseSelection })
            await g.frame()
          })
          if (isCrowded) await holdMatches()
          await scrollTo(88)
          await dragRows([130, 130], [160, 150])
          const out = [["drag", await copied()]]
          for (const key of keys) {
            await page.keyboard.press(
              `Shift+${key.replace(/(Up|Down|Left|Right)$/, "Arrow$1")}`,
            )
            await page.evaluate(() => g.frame())
            out.push([key, await copied()])
          }
          return { out, grids: await gridCount() }
        }
        const cut = await run(false)
        const whole = await run(true)
        assert.deepEqual(whole.out, cut.out)
        assert.deepEqual([cut.grids, whole.grids], [8, 10])
      },
    )

    for (const isSelectable of [true, false])
      await context.test(
        `Select All copies the same ${isSelectable ? "" : "without mouse selection "}while Find holds many matches`,
        async () => {
          const run = async (isCrowded: boolean) => {
            await open(page)
            await page.evaluate(async (isSelectable) => {
              document.body.prepend("before")
              document.body.append("after")
              g.make({
                selectable: isSelectable ? window.mouseSelection : undefined,
              })
              await g.frame()
            }, isSelectable)
            if (isCrowded) await holdMatches()
            await page.keyboard.press("ControlOrMeta+A")
            await page.evaluate(() => g.frame())
            return { grids: await gridCount(), text: await copyRows() }
          }
          const cut = await run(false)
          const whole = await run(true)
          assert.deepEqual([cut.grids, whole.grids], [9, 10])
          assert.match(whole.text, /^before\s+ID-0\tname 0\tnote 0\nID-1\t/)
          assert.equal(whole.text, cut.text)
        },
      )

    await context.test(
      "dragging a selection that covers the list drops the same while Find holds many matches",
      async () => {
        const run = async (isCrowded: boolean) => {
          await open(page)
          await page.evaluate(async () => {
            document.body.insertAdjacentHTML("afterbegin", "<p>before</p>")
            g.make()
            await g.frame()
          })
          if (isCrowded) await holdMatches()
          await page.keyboard.press("ControlOrMeta+A")
          const dragged = page.evaluate(
            () =>
              new Promise<string[]>((resolve) =>
                document.addEventListener("dragstart", ({ dataTransfer }) =>
                  resolve(
                    ["text/plain", "text/html"].map((type) =>
                      dataTransfer!.getData(type),
                    ),
                  ),
                ),
              ),
          )
          const box = (await page.locator("p").first().boundingBox())!
          await page.mouse.move(box.x + 10, box.y + 8)
          await page.mouse.down()
          await page.mouse.move(box.x + 60, box.y + 40, { steps: 5 })
          const [text, html] = await dragged
          await page.mouse.up()
          return { text, html, grids: await gridCount() }
        }
        const cut = await run(false)
        const whole = await run(true)
        assert.deepEqual([cut.grids, whole.grids], [9, 10])
        assert.match(whole.text, /ID-0\tname 0\tnote 0\nID-1\t/)
        assert.equal(whole.text, cut.text)
        // oxlint-disable-next-line no-control-regex
        assert.doesNotMatch(whole.html, /[\x1f\x80-\x9f]/)
      },
    )

    await context.test(
      "a selection within the list copies plain rows without mouse selection",
      async () => {
        await open(page)
        await page.evaluate(async () => {
          const layer = g.make()
          await g.frame()
          g.scroller.scrollTop = 95 * 20
          await g.frame()
          Object.assign(window, { layer })
        })
        await holdMatches()
        await page.evaluate(async () => {
          const { layer } = window as unknown as { layer: TextLayer }
          const from = layer.select(98, 1, 0, 1)!.cloneRange()
          const to = layer.select(101, 1, 0, 4)!.cloneRange()
          getSelection()!.setBaseAndExtent(
            to.endContainer,
            to.endOffset,
            from.startContainer,
            from.startOffset,
          )
          await g.frame()
        })
        assert.equal(await gridCount(), 10)
        assert.equal(await copyRows(), rowsOf(98, 101).slice(6, -13))
      },
    )

    for (const input of ["menu key", "right click"])
      await context.test(
        `a ${input} opens the menu on selected text while Find holds many matches`,
        async () => {
          await openSelectable()
          await holdMatches()
          await page.evaluate(() => {
            g.scroller.tabIndex = 0
          })
          await scrollTo(95)
          await dragRows([1, 10], [380, 210])
          await page.evaluate(() => {
            window.addEventListener("contextmenu", (event) => {
              const { clientX, clientY } = event
              const caret = document.caretPositionFromPoint(clientX, clientY)
              window.menu = [
                !!caret &&
                  getSelection()!
                    .getRangeAt(0)
                    .isPointInRange(caret.offsetNode, caret.offset),
              ]
            })
          })
          if (input === "menu key") await page.keyboard.press("ContextMenu")
          else await page.mouse.click(20, 90, { button: "right" })
          assert.deepEqual(await page.evaluate(() => window.menu), [true])
          assert.equal(await gridCount(), 10)
          assert.equal(await copyRows(), rowsOf(95, 105))
        },
      )

    for (const input of ["key", "right click"])
      await context.test(
        `a ${input} cuts a selected block once Find lets go of its matches`,
        async () => {
          await openSelectable()
          await holdMatches()
          await dragRows([1, 10], [380, 50])
          assert.equal(await gridCount(), 10)
          await page.evaluate(() => {
            Object.assign(window, { ranges: [] })
          })
          await page.requestGC()
          await page.waitForFunction(() => {
            const text = document.createTextNode("")
            const start = performance.now()
            for (let i = 0; i < 1000; i++) text.deleteData(0, 0)
            return performance.now() - start < 5
          })
          await page.waitForTimeout(600)
          if (input === "key") await page.keyboard.press("Shift+ArrowDown")
          else await page.mouse.click(20, 30, { button: "right" })
          await page.evaluate(() => g.frame())
          const out = await page.evaluate(() => [
            document.querySelectorAll(".fl-grid").length,
            CSS.highlights.get("fl-selected")!.size,
            getSelection()!.toString(),
          ])
          assert.deepEqual(out, [9, 0, rowsOf(0, input === "key" ? 3 : 2)])
        },
      )

    await context.test(
      "a page's selection colors are kept while Find holds many matches",
      async () => {
        await openSelectable()
        await holdMatches()
        await page.addStyleTag({
          content: "::selection { background: rgb(1, 2, 3); color: red }",
        })
        await dragRows([1, 10], [380, 50])
        const colors = await page.evaluate(() => {
          const style = getComputedStyle(
            document.querySelector("flrows")!,
            "::highlight(fl-selected)",
          )
          return [style.backgroundColor, style.color]
        })
        assert.deepEqual(colors, ["rgb(1, 2, 3)", "rgb(255, 0, 0)"])
      },
    )

    await context.test(
      "rows edited in a selection copy right while Find holds many matches",
      async () => {
        await open(page)
        await page.evaluate(async () => {
          const layer = g.make({ selectable: window.mouseSelection })
          await g.frame()
          Object.assign(window, { layer })
        })
        await holdMatches()
        await dragRows([1, 10], [380, 90])
        await page.evaluate(async () => {
          const { layer } = window as unknown as { layer: TextLayer }
          g.rows[2] = ["ID-2", "a longer name", "note 2"]
          layer.update(2)
          g.rows.splice(1, 1)
          layer.remove(1)
          await g.frame()
        })
        const text =
          "ID-0\tname 0\tnote 0\nID-2\ta longer name\tnote 2\nID-3\tname 3\tnote 3\nID-4\tname 4\tnote 4"
        assert.equal(await copied(), text)
        assert.deepEqual(await painted(), text.split(/[\t\n]/))
        assert.equal(await gridCount(), 10)
      },
    )

    await context.test(
      "an edited row inside a selection is painted right while Find holds many matches",
      async () => {
        await open(page)
        await page.evaluate(async () => {
          const layer = g.make({ selectable: window.mouseSelection })
          await g.frame()
          Object.assign(window, { layer })
        })
        await holdMatches()
        await scrollTo(95)
        await dragRows([1, 50], [380, 150])
        const rows = rowsOf(97, 102)
        for (const name of ["a longer name", "same length"]) {
          await page.evaluate((name) => {
            g.rows[98][1] = name
            ;(window as unknown as { layer: TextLayer }).layer.update(98)
          }, name)
          const text = rows.replace("name 98", name)
          assert.deepEqual(await painted(), text.split(/[\t\n]/))
          assert.equal(await copied(), text)
        }
      },
    )

    for (const [kind, keys] of [
      ["leaves the top of the list", "Up Up Up"],
      ["shrinks from the end after Select All", "Left Left Up Right"],
    ])
      await context.test(
        `a selection ${kind} the same way while Find holds many matches`,
        async () => {
          const run = async (isCrowded: boolean) => {
            await open(page)
            await page.evaluate(async (isAll) => {
              if (!isAll)
                g.scroller.insertAdjacentHTML(
                  "beforebegin",
                  "<p>above the list",
                )
              g.make({ count: 20 })
              await g.frame()
            }, keys.startsWith("Left"))
            if (isCrowded) await holdMatches()
            await page.evaluate(async (isAll) => {
              const layer = document.querySelector(".fl-layer")!
              const text = document
                .createTreeWalker(
                  layer.querySelector(".fl-group:not(.fl-ruler)")!,
                  NodeFilter.SHOW_TEXT,
                )
                .nextNode() as Text
              const at = text.data.indexOf("name 1")
              if (!isAll)
                getSelection()!.setBaseAndExtent(text, at + 2, text, at)
              await g.frame()
            }, keys.startsWith("Left"))
            if (keys.startsWith("Left"))
              await page.keyboard.press("ControlOrMeta+A")
            const out = []
            for (const key of keys.split(" ")) {
              await page.keyboard.press(`Shift+Arrow${key}`)
              await page.evaluate(() => g.frame())
              out.push(
                await page.evaluate(() =>
                  getSelection()!
                    .toString()
                    // oxlint-disable-next-line no-control-regex
                    .replace(/[\n\x85]\x80\x1f/g, "\n")
                    // oxlint-disable-next-line no-control-regex
                    .replace(/\x85.\x1f/g, "\t")
                    .trim(),
                ),
              )
            }
            return out
          }
          const cut = await run(false)
          assert.ok(new Set(cut).size > 1)
          assert.deepEqual(await run(true), cut)
        },
      )

    await context.test(
      "keys move the same way after rows go from the start of a block while Find holds many matches",
      async () => {
        const run = async (isCrowded: boolean) => {
          await open(page)
          await page.evaluate(async () => {
            const layer = g.make({
              count: 100,
              selectable: window.mouseSelection,
            })
            await g.frame()
            g.rows.unshift(["new 0"], ["new 1"])
            layer.insert(0, 2)
            await g.frame()
            Object.assign(window, { layer })
          })
          if (isCrowded) await holdMatches()
          await dragRows([100, 105], [60, 50])
          await page.evaluate(async () => {
            g.rows.splice(2, 1)
            ;(window as unknown as { layer: TextLayer }).layer.remove(2)
            await g.frame()
          })
          const out = []
          for (const key of ["Right", "Left", "Left"]) {
            await page.keyboard.press(`Shift+Arrow${key}`)
            await page.evaluate(() => g.frame())
            out.push(await copied())
          }
          return out
        }
        const cut = await run(false)
        assert.ok(new Set(cut).size > 1)
        assert.deepEqual(await run(true), cut)
      },
    )

    await context.test(
      "keys keep the row in view in a scaled list while Find holds many matches",
      async () => {
        await openSelectable()
        await holdMatches()
        await page.evaluate(() => {
          document.body.style.cssText =
            "transform: scale(0.5); transform-origin: 0 0"
        })
        await dragRows([1, 95], [60, 105])
        for (let i = 0; i < 15; i++)
          await page.keyboard.press("Shift+ArrowDown")
        const box = await page.evaluate(async () => {
          await g.frame()
          const last = [...CSS.highlights.get("fl-selected")!].at(-1)!
          const range = document.createRange()
          range.setStart(last.startContainer!, last.startOffset)
          range.setEnd(last.endContainer!, last.endOffset)
          return [
            range.getBoundingClientRect().bottom,
            g.scroller.getBoundingClientRect().bottom,
          ]
        })
        assert.ok(box[0] <= box[1] + 0.5, box.join())
        assert.equal(await gridCount(), 10)
      },
    )

    await context.test("a click cuts nothing", async () => {
      await openSelectable()
      await page.mouse.click(125, 30)
      await page.evaluate(() => g.frame())
      const grids = await page.evaluate(
        () => document.querySelectorAll(".fl-grid").length,
      )
      assert.equal(grids, 10)
    })

    await context.test("the page never sees a separator", async () => {
      await openSelectable()
      await page.evaluate(() =>
        window.addEventListener("mousedown", () =>
          Object.assign(window, { seen: getSelection()!.toString() }),
        ),
      )
      await page.mouse.click(125, 30, { clickCount: 3 })
      const seen = await page.evaluate(
        () => (window as unknown as { seen: string }).seen,
      )
      assert.equal(seen, rowsOf(1, 1))
    })

    for (const [kind, css] of [
      ["right-to-left", "direction: rtl"],
      ["letter-spacing", "letter-spacing: 1px"],
      ["right alignment", "text-align: right"],
    ])
      await context.test(
        `a list that gets ${kind} later is cut as it shows`,
        async () => {
          await open(page)
          const out = await page.evaluate(async (css) => {
            const layer = g.make()
            await g.frame()
            const before = g.grids(layer)
            g.track.style.cssText += css
            layer.measure()
            layer.sync()
            await g.frame()
            const spacers = layer.element.querySelectorAll(".fl-sp").length
            g.rows[4][1] = "changed"
            layer.update(4)
            return {
              before,
              after: g.grids(layer),
              isCut: spacers > 0,
              cell: layer.select(4, 1, 0, 7)?.toString(),
            }
          }, css)
          assert.deepEqual(out, {
            before: 10,
            after: 9,
            isCut: true,
            cell: "changed",
          })
        },
      )

    await context.test(
      "columns moved past 20,000 px later are cut as they show, with matches kept",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          const layer = g.make()
          await g.frame()
          const matches = [4, 904].map((i) =>
            layer.select(i, 1, 0, 6)!.cloneRange(),
          )
          layer.setColumns([0, 120, 40000])
          const track = g.track.getBoundingClientRect()
          // App search reads the place of a match right after it selects it.
          const box = layer.select(500, 2, 0, 4)!.getBoundingClientRect()
          await g.frame()
          return {
            left: Math.round(box.left - track.left),
            matches: matches.map((range) => [
              range.toString(),
              layer.rowOf(range.startContainer, range.startOffset),
              !!range.startContainer.parentElement!.closest(".fl-grid"),
            ]),
            place: [5, 905].map((i) => g.place(layer, i)),
          }
        })
        assert.deepEqual(out, {
          left: 40000,
          matches: [
            ["name 4", 4, false],
            ["name 9", 904, false],
          ],
          place: [
            [0, 120, 40000],
            [0, 120, 40000],
          ],
        })
      },
    )

    await context.test(
      "blocks keep a match while rows get wider, then too wide",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          const layer = g.make({ columns: undefined })
          await g.frame()
          const match = g.match(layer, 6, 1, 0, 6)
          const read = (row: number) => ({
            match: match.toString(),
            row: layer.rowOf(match.startContainer, match.startOffset),
            isGrid: !!match.startContainer.parentElement!.closest(".fl-grid"),
            last: String(g.match(layer, row, g.rows[row].length - 1, 0, 9)),
          })
          const out = []
          for (const cells of [5, 31]) {
            g.rows[7] = Array.from({ length: cells }, (_, c) => `r7c${c}`)
            layer.update(7)
            await g.frame()
            out.push(read(7))
          }
          return out
        })
        assert.deepEqual(out, [
          { match: "name 6", row: 6, isGrid: true, last: "r7c4" },
          { match: "name 6", row: 6, isGrid: false, last: "r7c30" },
        ])
      },
    )

    for (const [kind, text] of [
      ["one of the separators", "a\x85\x80\x1fb"],
      ["an open text direction", "\u2067ab"],
      ["a combining mark first", "\u0301ab"],
      ["a skin tone first", "\u{1f3fd}ab"],
      ["a byte order mark first", "\ufeffab"],
      ["too much text", "long ".repeat(300)],
    ])
      await context.test(
        `only the block with ${kind} in a cell is cut`,
        async () => {
          await open(page)
          const out = await page.evaluate(async (text) => {
            const { rows } = g
            rows[5] = ["ID-5", text, "note 5"]
            const layer = g.make()
            await g.frame()
            const built = g.grids(layer)
            const match = g.match(layer, 250, 2, 0, 8)
            rows[251] = ["ID-251", text, "note 251"]
            layer.update(251)
            await g.frame()
            g.scroller.scrollTop = 5000
            await g.frame()
            return {
              built,
              updated: g.grids(layer),
              match: match.toString(),
              cells: [5, 251].map((i) =>
                layer.select(i, 1, 0, text.length)?.toString(),
              ),
              place: [252, 350].map((i) => g.place(layer, i)),
            }
          }, text)
          assert.deepEqual(out, {
            built: 9,
            updated: 8,
            match: "note 250",
            cells: [text, text],
            place: [
              [0, 120, 240],
              [0, 120, 240],
            ],
          })
        },
      )

    await context.test("the widest cells stay on their row", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        g.rows[3] = ["漢".repeat(1000), "字".repeat(1000), "漢".repeat(1000)]
        const layer = g.make({ columns: [0, 120, 6000] })
        await g.frame()
        return {
          grids: g.grids(layer),
          place: [3, 4].map((i) => g.place(layer, i)),
        }
      })
      assert.deepEqual(out, {
        grids: 10,
        place: [
          [0, 120, 6000],
          [0, 120, 6000],
        ],
      })
    })

    await context.test("empty cells keep the others in place", async () => {
      await open(page)
      const places = await page.evaluate(async () => {
        g.rows[0] = ["", "name 0", ""]
        g.rows[1] = ["", "", "note 1"]
        g.rows[2] = [""]
        g.rows[3] = ["ID-3"]
        const layer = g.make()
        await g.frame()
        return [0, 1, 3, 4].map((i) => g.place(layer, i))
      })
      assert.deepEqual(places, [[120], [240], [0], [0, 120, 240]])
    })

    for (const [kind, isShadow] of [
      ["the page", false],
      ["a shadow root", true],
    ] as const)
      await context.test(
        `a selection in ${kind} cuts only its blocks`,
        async () => {
          await open(page)
          const out = await page.evaluate(async (isShadow) => {
            let root = document as Document | ShadowRoot
            if (isShadow) {
              const host = document.body.appendChild(
                document.createElement("div"),
              )
              root = host.attachShadow({ mode: "open" })
              g.scroller.style.cssText = "height: 300px; overflow: auto"
              root.append(g.scroller)
            }
            g.track.insertAdjacentHTML(
              "beforebegin",
              "<style>::selection { background: rgb(1, 2, 3) }</style>",
            )
            const layer = g.make()
            await g.frame()
            const selection = (root as Document).getSelection()!
            const read = () => {
              const rows = layer.element.querySelector("flrows")!
              const style = getComputedStyle(rows, "::selection")
              return [g.grids(layer), style.backgroundColor]
            }
            const none = read()
            layer.select(4, 1, 0, 6)
            await g.frame()
            const cell = [g.grids(layer), selection.toString()]
            selection.selectAllChildren(g.scroller)
            await g.frame()
            return {
              none,
              cell,
              all: g.grids(layer),
              text: selection.toString(),
            }
          }, isShadow)
          assert.deepEqual(out.none, [10, "rgba(0, 0, 0, 0)"])
          assert.deepEqual(out.cell, [9, "name 4"])
          assert.equal(out.all, 9)
          assert.match(out.text, /^ID-0\tname 0\tnote 0\nID-1\t/)
          // oxlint-disable-next-line no-control-regex
          assert.doesNotMatch(out.text, /[\x1f\x80-\x9f]/)
        },
      )

    for (const [key, cell, text] of [
      ["ArrowDown", 0, "ID-4\tname 4\tnote 4\nID-5"],
      ["ArrowUp", 2, "\nID-4\tname 4\t"],
      ["End", 0, "ID-4\tname 4\tnote 4"],
      ["Home", 2, "ID-4\tname 4\t"],
    ] as const)
      await context.test(`Shift+${key} from a match goes by row`, async () => {
        await open(page)
        await page.evaluate(async (cell) => {
          const layer = g.make()
          await g.frame()
          layer.select(4, cell, 0, 4)
          await g.frame()
        }, cell)
        await page.keyboard.press(`Shift+${key}`)
        const out = await page.evaluate(() => getSelection()!.toString())
        assert.ok(out.endsWith(text), JSON.stringify(out))
      })

    await context.test(
      "Shift+ArrowDown right after a selection goes by row",
      async () => {
        await open(page)
        await page.evaluate(async () => {
          const layer = g.make()
          await g.frame()
          window.addEventListener(
            "keydown",
            (event) => {
              if (event.key === "ArrowDown") layer.select(4, 0, 0, 4)
            },
            true,
          )
        })
        await page.keyboard.press("Shift+ArrowDown")
        const out = await page.evaluate(() => getSelection()!.toString())
        assert.equal(out, "ID-4\tname 4\tnote 4\nID-5")
      },
    )

    for (const [key, row, text] of [
      ["ArrowDown", 99, "name 99\tnote 99\nID-100\tname"],
      ["ArrowUp", 100, " 99\tnote 99\nID-100\t"],
    ] as const)
      await context.test(`Shift+${key} goes on in the next block`, async () => {
        await open(page)
        await page.evaluate(async (row) => {
          const layer = g.make()
          g.scroller.scrollTop = 1900
          await g.frame()
          layer.select(row, 1, 0, 4)
          await g.frame()
        }, row)
        await page.keyboard.press(`Shift+${key}`)
        const out = await page.evaluate(() => getSelection()!.toString())
        assert.equal(out.trimEnd(), text.trimEnd())
      })

    await context.test("a cell the row lacks can't be selected", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        g.rows[5].length = 1
        const layer = g.make()
        await g.frame()
        return [layer.select(5, 2, 0, 1), layer.select(6, 2, 0, 4)?.toString()]
      })
      assert.deepEqual(out, [undefined, "note"])
    })

    await context.test("rows inserted between blocks cut none", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        const layer = g.make()
        g.scroller.scrollTop = 2000
        await g.frame()
        g.rows.splice(
          100,
          0,
          ...Array.from({ length: 150 }, (_, i) => [`new ${i}`, "b", "c"]),
        )
        layer.insert(100, 150)
        await g.frame()
        const grids = g.grids(layer)
        return {
          grids,
          place: [99, 100, 250].map((i) => g.place(layer, i)),
        }
      })
      assert.deepEqual(out, {
        grids: 12,
        place: Array.from({ length: 3 }, () => [0, 120, 240]),
      })
    })

    await context.test(
      "a block next to a selected one is placed as soon as it shows",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          const layer = g.make()
          await g.frame()
          const [, block, next] = blocksOf(layer.element)
          getSelection()!.setBaseAndExtent(
            document.body,
            document.body.childNodes.length,
            next,
            0,
          )
          await g.frame()
          g.scroller.scrollTop = 3900
          layer.sync()
          return [
            block.classList.contains("fl-grid"),
            block.querySelectorAll(".fl-sp").length > 0,
          ]
        })
        assert.deepEqual(out, [false, true])
      },
    )

    await context.test("a selection cuts no blocks far from it", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        const layer = g.make()
        await g.frame()
        layer.select(5, 1, 0, 1)
        await g.frame()
        const before = g.grids(layer)
        g.scroller.scrollTop = 10000
        await g.frame()
        return [before, g.grids(layer)]
      })
      assert.deepEqual(out, [9, 9])
    })

    await context.test(
      "a selected row out of view keeps its place",
      async () => {
        await open(page)
        const lefts = await page.evaluate(async () => {
          const layer = g.make()
          await g.frame()
          const range = layer.select(150, 2, 0, 4)!
          const from = g.track.getBoundingClientRect().left
          const lefts = []
          for (let i = 0; i < 4; i++) {
            lefts.push(Math.round(range.getBoundingClientRect().left - from))
            await new Promise(requestAnimationFrame)
          }
          return lefts
        })
        assert.deepEqual(lefts, [240, 240, 240, 240])
      },
    )

    await context.test(
      "a cell's selection grown by one character is copied without separators",
      async () => {
        await open(page)
        await page.evaluate(async () => {
          const layer = g.make()
          await g.frame()
          layer.select(4, 1, 0, 6)
          await g.frame()
        })
        await page.keyboard.press("Shift+ArrowRight")
        const text = await page.evaluate(async () => {
          document.dispatchEvent(new ClipboardEvent("copy"))
          return getSelection()!.toString()
        })
        assert.equal(text, "name 4\t")
      },
    )

    await context.test(
      "a selected row out of view is cut when columns stop fitting",
      async () => {
        await open(page)
        const left = await page.evaluate(async () => {
          const layer = g.make()
          await g.frame()
          const range = layer.select(500, 1, 0, 6)!.cloneRange()
          await g.frame()
          layer.setColumns([0, 130, 40000])
          await new Promise((r) => setTimeout(r, 700))
          return Math.round(
            range.getBoundingClientRect().left -
              g.track.getBoundingClientRect().left,
          )
        })
        assert.equal(left, 130)
      },
    )

    await context.test(
      "copied rows have the cells they last got, without asking the app",
      async () => {
        await open(page)
        const text = await page.evaluate(async () => {
          g.rows[2] = ["ID-2"]
          const layer = g.make()
          await g.frame()
          g.rows[2] = ["ID-2", "new"]
          layer.update(2)
          g.rows[3] = ["ID-3"]
          layer.update(3)
          g.rows.length = 0
          getSelection()!.selectAllChildren(document.body)
          document.dispatchEvent(new ClipboardEvent("copy"))
          return getSelection()!.toString()
        })
        assert.match(text, /note 1\nID-2\tnew\nID-3\nID-4\tname 4\t/)
        assert.deepEqual(errors, [])
      },
    )

    await context.test(
      "copying the page gives tabs and line breaks, and keeps the layer whole",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          g.rows[2] = ["ID-2"]
          const copy = (ariaHidden: boolean) => {
            const layer = g.make({ ariaHidden, count: 20 })
            layer.sync()
            getSelection()!.selectAllChildren(document.body)
            document.dispatchEvent(new ClipboardEvent("copy"))
            const text = getSelection()!.toString()
            const row = layer.rowOf(layer.select(19, 2, 0, 7)!.startContainer)
            layer.destroy()
            return { text, row }
          }
          return { grid: copy(true), cut: copy(false) }
        })
        assert.equal(out.grid.text, out.cut.text)
        assert.match(out.grid.text, /ID-2\nID-3\tname 3\tnote 3/)
      },
    )

    await context.test(
      "a large insert in view leaves few rows drawn",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          const layer = g.make()
          await g.frame()
          const match = g.match(layer, 4, 1, 0, 6)
          g.rows.splice(
            5,
            0,
            ...Array.from({ length: 500 }, (_, i) => [`new ${i}`, "b", "c"]),
          )
          layer.insert(5, 500)
          await g.frame()
          return {
            isGrid: !!match.startContainer.parentElement!.closest(".fl-grid"),
            match: match.toString(),
            place: [4, 5, 9].map((i) => g.place(layer, i)),
          }
        })
        assert.deepEqual(out, {
          isGrid: false,
          match: "name 4",
          place: Array.from({ length: 3 }, () => [0, 120, 240]),
        })
      },
    )

    await context.test("moving columns changes no fonts", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        const one = g.make()
        const before = [...document.fonts]
        const two = g.make()
        one.setColumns([0, 130, 260])
        await g.frame()
        const place = g.place(one, 5)
        one.destroy()
        one.setColumns([0, 140, 280])
        two.destroy()
        const after = [...document.fonts]
        return {
          place,
          isSame: before.every((font, i) => font === after[i]),
          added: after.length - before.length,
        }
      })
      assert.deepEqual(out, { place: [0, 130, 260], isSame: true, added: 0 })
    })

    for (const [kind, css] of [
      ["fonts are cleared", ""],
      ["a max-width is set on everything", "* { max-width: 100% }"],
      ["text gets exact widths", "* { text-rendering: geometricPrecision }"],
    ])
      await context.test(`cells stay in place when ${kind}`, async () => {
        await open(page)
        const out = await page.evaluate(async (css) => {
          const layer = g.make()
          await g.frame()
          const ranges = [0, 1, 2].map((c) => g.match(layer, 5, c, 0, 2))
          const lefts = () =>
            ranges.map((range) => range.getBoundingClientRect().left)
          const before = lefts()
          if (css)
            document.head.append(
              Object.assign(document.createElement("style"), {
                textContent: css,
              }),
            )
          else document.fonts.clear()
          await g.frame()
          return {
            grids: g.grids(layer),
            moved: lefts().map((left, c) => Math.round(left - before[c])),
          }
        }, css)
        assert.deepEqual(out, { grids: 10, moved: [0, 0, 0] })
      })

    await context.test("the page's own data-read gets no text", async () => {
      await open(page)
      const content = await page.evaluate(() => {
        g.make()
        document.body.dataset.read = "true"
        return getComputedStyle(document.body, "::before").content
      })
      assert.equal(content, "none")
    })

    await context.test("a page that blocks fonts still works", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        const { FontFace } = window
        window.FontFace = class extends FontFace {
          constructor(
            family: string,
            _: unknown,
            options?: FontFaceDescriptors,
          ) {
            super(family, new Uint8Array(4), options)
          }
        }
        const layer = g.make()
        await g.frame()
        return { grids: g.grids(layer), place: g.place(layer, 5) }
      })
      assert.deepEqual(out, { grids: 0, place: [0, 120, 240] })
    })

    await context.test(
      "a policy without font sources doesn't block the layer's fonts",
      async () => {
        const url = `${base}test/unit/fixture.html`
        await page.route(url, async (route) => {
          const response = await route.fetch()
          await route.fulfill({
            response,
            headers: {
              ...response.headers(),
              "content-security-policy":
                "default-src 'none'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; font-src 'none'",
            },
          })
        })
        await open(page)
        await page.unroute(url)
        const out = await page.evaluate(async () => {
          const layer = g.make()
          await g.frame()
          return { grids: g.grids(layer), place: g.place(layer, 5) }
        })
        assert.deepEqual(out, { grids: 10, place: [0, 120, 240] })
      },
    )

    await context.test(
      "cells keep their places on dense displays",
      async () => {
        for (const scale of [1.5, 3]) {
          const dense = await type.launch({
            args: [`--force-device-scale-factor=${scale}`],
          })
          const context = await dense.newContext({ viewport: null })
          const page = await context.newPage()
          await open(page)
          const out = await page.evaluate(async () => {
            const layer = g.make()
            await g.frame()
            return {
              grids: g.grids(layer),
              place: g.place(layer, 5),
              ratio: devicePixelRatio,
            }
          })
          await dense.close()
          assert.deepEqual(out, {
            grids: 10,
            place: [0, 120, 240],
            ratio: scale,
          })
        }
      },
    )

    await context.test("the last row changes after a full block", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        const layer = g.make({ count: 100 })
        layer.setCount(101)
        g.rows[99] = ["ID-99", "changed", "note 99"]
        layer.update(99)
        await g.frame()
        return [99, 100].map((i) => layer.select(i, 1, 0, 8)?.toString())
      })
      assert.deepEqual(out, ["changed", "name 100"])
    })

    for (const [kind, columns, cells] of [
      ["a long cell", [0, 120, 240], ["ID-5", "long ".repeat(210), "note 5"]],
      ["31 cells", undefined, Array.from({ length: 31 }, (_, c) => `c${c}`)],
    ] as [string, number[] | undefined, string[]][])
      await context.test(
        `a visible row that gets ${kind} moves no other`,
        async () => {
          await open(page)
          const out = await page.evaluate(
            async ({ columns, cells }) => {
              for (const row of g.rows) row.length = 2
              const layer = g.make({ columns })
              await g.frame()
              const ranges = [2, 9].flatMap((i) =>
                [0, 1].map((c) => g.match(layer, i, c, 0, 2)),
              )
              const lefts = () =>
                ranges.map((range) =>
                  Math.round(range.getBoundingClientRect().left),
                )
              const isGrid = g.grids(layer) > 0
              const before = lefts()
              g.rows[5] = cells
              layer.update(5)
              const after = lefts()
              layer.sync()
              return { isGrid, before, after, synced: lefts() }
            },
            { columns, cells },
          )
          assert.ok(out.isGrid)
          assert.deepEqual(out.after, out.synced)
          if (columns) assert.deepEqual(out.after, out.before)
        },
      )

    await context.test(
      "a cell added in a column too far out is placed right away",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          for (const row of g.rows) row.length = 2
          const layer = g.make({ columns: [0, 120, 40000] })
          await g.frame()
          const built = g.grids(layer)
          g.rows[5] = ["ID-5", "name 5", "far"]
          layer.update(5)
          g.rows.length = 900
          layer.setCount(900)
          await Promise.resolve()
          return { built, grids: g.grids(layer), place: g.place(layer, 5) }
        })
        assert.deepEqual(out, { built: 10, grids: 8, place: [0, 120, 40000] })
      },
    )

    await context.test(
      "a cell selected right after such an update stays selected",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          for (const row of g.rows) row.length = 2
          const layer = g.make({ columns: [0, 120, 40000] })
          await g.frame()
          g.rows[5] = ["ID-5", "name 5", "far"]
          layer.update(5)
          layer.select(5, 1, 0, 4)
          await g.frame()
          return [String(getSelection()), layer.rowOfSelection()]
        })
        assert.deepEqual(out, ["name", 5])
      },
    )

    await context.test("rows removed from the top move no cells", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        const out = []
        for (const [cells, n] of [
          [1, 30],
          [3, 10],
          [30, 1],
        ]) {
          const rows = g.rows.map((_, i) =>
            Array.from({ length: cells }, (_, c) => `r${i}c${c}`),
          )
          const columns = rows[0].map((_, c) => c * 40)
          const layer = g.make({ getText: (i) => rows[i], columns })
          await g.frame()
          rows.splice(0, n)
          layer.remove(0, n)
          await g.frame()
          const from = g.track.getBoundingClientRect()
          const box = layer.select(4, cells - 1, 0, 2)!.getBoundingClientRect()
          out.push([
            g.grids(layer) > 0,
            Math.round(box.left - from.left) - columns[cells - 1],
            Math.floor((box.top - from.top) / 20),
          ])
          layer.destroy()
        }
        return out
      })
      assert.deepEqual(out, [
        [true, 0, 4],
        [true, 0, 4],
        [true, 0, 4],
      ])
    })

    await context.test("two copies of the library share a page", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        const layer = g.make()
        const script = performance
          .getEntriesByType("resource")
          .map((e) => e.name)
          .filter((name) => name.endsWith(".js"))
        let copies = 0
        for (const url of script) {
          const copy = await import(`${url}?copy`)
          const make = Object.values(copy).find(
            (value) =>
              typeof value === "function" &&
              value.name === window.lib.createTextLayer.name,
          ) as typeof window.lib.createTextLayer | undefined
          if (!make || (make as unknown) === window.lib.createTextLayer)
            continue
          copies++
          make({
            container: g.track,
            scrollElement: g.scroller,
            count: 1000,
            getText: (i) => g.rows[i],
            rowHeight: 20,
            columns: [0, 200, 400],
            ariaHidden: true,
          })
          break
        }
        await g.frame()
        return { copies, place: g.place(layer, 5) }
      })
      assert.deepEqual(out, { copies: 1, place: [0, 120, 240] })
    })

    await context.test("an indent on the page doesn't move cells", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        g.track.style.textIndent = "20px"
        const layer = g.make()
        await g.frame()
        return { grids: g.grids(layer), place: g.place(layer, 5) }
      })
      assert.deepEqual(out, { grids: 10, place: [0, 120, 240] })
    })

    await context.test("a hidden block has short lines", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        const layer = g.make({ columns: undefined, count: 900 })
        for (let n = 901; n <= 1000; n++) layer.setCount(n)
        await g.frame()
        const block = blocksOf(layer.element).at(-1)!
        const hidden = block.closest<HTMLElement>("[hidden]")!
        hidden.style.contentVisibility = "visible"
        const range = document.createRange()
        range.selectNodeContents(block)
        const tops = Array.from(range.getClientRects(), (rect) => rect.top)
        return new Set(tops).size
      })
      assert.ok(out >= 10, `${out} lines`)
    })

    await context.test("no page errors", () => assert.deepEqual(errors, []))
  })
}
