// An app that keeps drawing its own cells with `appText()`: right-aligned and
// centered columns, bold, colors, "…" and a pinned column.
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { build } from "esbuild"
import { PNG } from "pngjs"
import { engines } from "./engines.ts"
import { addLayerReaders } from "./layer-dom.ts"
import { serve } from "../../bench/lib.ts"
import type { Page } from "playwright"
import type { TextLayer } from "find-layer"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

interface GridOptions {
  mode?: "bare" | "layer"
  rtl?: boolean
  pageStyle?: string
  varying?: boolean
  isOff?: boolean
  isBeside?: boolean
  zoom?: number
  count?: number
  isLoading?: boolean
  merge?: "lazy" | "eager"
  extraColumns?: number
  longText?: boolean
}
interface Grid {
  layer?: TextLayer
  rows: string[][]
  scroller: HTMLElement
  track: HTMLElement
  draw(): void
  settle(): Promise<void>
  gaps(): { value: string; left: number; right: number; middle: number }[]
}
declare global {
  var grid: Grid
}

const css = `
#scroller { width: 520px; font: 14px/30px sans-serif; background: #fff }
#track { width: 860px }
.row { position: absolute; display: flex; width: 860px; border-bottom: 1px solid #ddd; box-sizing: border-box; background: #fff }
.cell { box-sizing: border-box; flex: none; padding: 0 10px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis }
.cell:nth-child(1) { width: 110px; position: sticky; inset-inline-start: 0; background: #eef; text-align: right }
.cell:nth-child(2) { width: 150px }
.cell:nth-child(3) { width: 120px; text-align: end; padding-inline-end: 24px }
.cell:nth-child(4) { width: 160px; text-align: center }
.cell:nth-child(5) { width: 120px; color: #c00; font-weight: 700 }
.cell:nth-child(6) { width: 200px }
`

async function open(page: Page, options: GridOptions = {}) {
  await page.goto(`${base}test/unit/fixture.html`)
  await page.waitForFunction(() => window.ready)
  await page.addStyleTag({ content: css })
  await page.evaluate(
    async ({
      mode = "layer",
      rtl,
      pageStyle,
      varying,
      isOff,
      isBeside,
      zoom,
      count = 1000,
      isLoading,
      merge,
      extraColumns = 0,
      longText,
    }) => {
      const scroller = document.getElementById("scroller")!
      const track = document.getElementById("track")!
      if (rtl) scroller.dir = "rtl"
      if (pageStyle) {
        document.body.style.cssText = pageStyle
        // A line wider than the list starts at its edge, however it's aligned.
        track.style.width = "1400px"
      }
      if (zoom) scroller.style.zoom = String(zoom)
      const makeRow = (i: number) => [
        isLoading ? "" : String(i * 7),
        rtl ? `דנה ${i}` : `Ada Lind ${i}`,
        (((i * 7919) % 90000) / 7).toFixed(2),
        "x".repeat((i % 5) + 1) + i,
        i % 3 ? "Paid" : "Overdue",
        `A long note that the cell cuts off, for row ${i}` +
          (longText && i % 4 === 0 ? ", with more to say".repeat(20) : ""),
        ...Array.from({ length: extraColumns }, (_, c) => `c${c}r${i}`),
      ]
      const rows = Array.from({ length: count }, (_, i) => makeRow(i))
      const sizeOf = (i: number) => (varying ? 31 + (i % 3) * 16 : 31)
      const startOf = (i: number) => {
        let top = 0
        for (let k = 0; k < i; k++) top += sizeOf(k)
        return top
      }
      const drawn = new Map<number, HTMLElement>()
      function drawRow(i: number) {
        const row = document.createElement("div")
        row.className = "row"
        row.setAttribute("role", "row")
        row.style.top = startOf(i) + "px"
        row.style.height = row.style.lineHeight = sizeOf(i) + "px"
        for (const text of rows[i]) {
          const cell = document.createElement("div")
          cell.className = "cell"
          cell.setAttribute("role", "gridcell")
          cell.textContent = text.replace(/^Dr\s+/, "")
          row.append(cell)
        }
        drawn.set(i, row)
        track.append(row)
      }
      const draw = () => {
        track.style.height = startOf(rows.length) + "px"
        const wanted = new Set<number>()
        for (let i = 0; i < rows.length; i++) {
          const top = startOf(i)
          if (top > scroller.scrollTop + 340) break
          if (top + sizeOf(i) > scroller.scrollTop - 40) wanted.add(i)
        }
        for (const [i, row] of drawn)
          if (!wanted.has(i)) {
            row.remove()
            drawn.delete(i)
          }
        for (const i of wanted) if (!drawn.has(i)) drawRow(i)
      }
      const redraw = () => {
        for (const row of drawn.values()) row.remove()
        drawn.clear()
        draw()
      }
      draw()
      scroller.addEventListener("scroll", draw)
      const beside = document.createElement("div")
      if (isBeside) {
        beside.style.cssText = `position:absolute;inset:0;height:${track.style.height};pointer-events:none`
        scroller.append(beside)
      }
      const layer =
        mode === "bare"
          ? undefined
          : window.lib.createTextLayer({
              container: isBeside ? beside : track,
              scrollElement: scroller,
              count: rows.length,
              getText: (i) => rows[i],
              ...(varying
                ? { getRowStart: startOf, getRowSize: sizeOf }
                : { rowHeight: 31 }),
              visibleText: window.appText(isBeside ? { cells: ".cell" } : {}),
              merge,
              selectable: isOff ? false : undefined,
            })
      const range = document.createRange()
      window.grid = {
        layer,
        rows,
        scroller,
        track,
        draw: redraw,
        // A busy WebKit can take longer than the timeout to send a scroll event.
        settle: () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => setTimeout(resolve, 250)),
          ),
        gaps() {
          const view = scroller.getBoundingClientRect()
          const found = []
          for (const [i, row] of drawn) {
            const box = row.getBoundingClientRect()
            if (box.top < view.top || box.bottom > view.bottom) continue
            for (const [c, cell] of Array.from(row.children).entries()) {
              const text = cell.querySelector("fl-text")
              if (!text) continue
              const shown = text.getBoundingClientRect()
              const { length } = rows[i][c]
              const drawnLength = text.getAttribute("data-text")!.length
              const selected = window.grid.layer!.select(
                i,
                c,
                length - drawnLength,
                length,
              )!
              range.setStart(selected.startContainer, selected.startOffset)
              range.setEnd(selected.endContainer, selected.endOffset)
              const own = range.getBoundingClientRect()
              found.push({
                value: rows[i][c],
                left: own.left - shown.left,
                right: own.right - shown.right,
                middle: (own.top + own.bottom - shown.top - shown.bottom) / 2,
              })
            }
          }
          getSelection()!.removeAllRanges()
          return found
        },
      }
      await window.grid.settle()
    },
    options,
  )
}

// Bold text is wider than the layer's copy, so a side or the center lines up.
async function assertAligned(page: Page, label: string) {
  for (let triesLeft = 8; ; triesLeft--) {
    const gaps = await page.evaluate(() => window.grid.gaps())
    assert.ok(gaps.length >= 24, `${label}: ${gaps.length} cells`)
    const off = gaps.filter(
      ({ left, right, middle }) =>
        Math.min(...[left, right, left + right].map(Math.abs)) > 1 ||
        Math.abs(middle) > 2,
    )
    if (!off.length) return
    assert.ok(triesLeft, `${label}: ${JSON.stringify(off)}`)
    await page.evaluate(() => window.grid.settle())
  }
}

interface Orders {
  layer: TextLayer
  rows: string[][]
  scroller: HTMLElement
  track: HTMLElement
  rowOf(i: number): HTMLElement
  shown(): [number, HTMLElement][]
  clear(): void
  frame(): Promise<void>
}
declare global {
  var orders: Orders
}

async function openOrdersWithButtons(page: Page, count = 1000) {
  await page.goto(`${base}test/unit/fixture.html`)
  await page.waitForFunction(() => window.ready)
  await page.evaluate(async (count) => {
    const scroller = document.getElementById("scroller")!
    const track = document.getElementById("track")!
    const rows = Array.from({ length: count }, (_, i) => [
      `Ada ${i}`,
      "1200",
      i % 2 ? "Due" : "Paid",
    ])
    const startOf = (i: number) => (i + +(i > 4)) * 31
    track.style.height = startOf(count) + "px"
    const heading = document.createElement("h3")
    heading.textContent = "Paid in March"
    heading.style.cssText = `position:absolute;margin:0;top:${5 * 31}px;font:14px/31px sans-serif`
    const header = document.createElement("header")
    header.textContent = "Orders to check"
    header.style.cssText =
      "position:sticky;top:0;height:20px;margin-bottom:-20px;font:12px/20px sans-serif;margin-left:480px"
    track.append(header, heading)
    const drawn = new Map<number, HTMLElement>()
    const draw = () => {
      for (const [i, row] of drawn) {
        const top = startOf(i) - scroller.scrollTop
        if (top > -31 && top < 300) continue
        row.remove()
        drawn.delete(i)
      }
      for (let i = 0; i < count; i++) {
        const top = startOf(i) - scroller.scrollTop
        if (top <= -31 || top >= 300 || drawn.has(i)) continue
        const row = document.createElement("div")
        row.style.cssText = `position:absolute;top:${startOf(i)}px;height:31px;font:14px/31px sans-serif;display:flex;gap:10px`
        row.innerHTML = `<span>${rows[i][0]}</span><i>VIP</i><span>$1,200.00</span><span>${rows[i][2]}</span><a href="#">Open</a><button>Refund</button><button>Paid</button>`
        drawn.set(i, row)
        track.append(row)
      }
    }
    draw()
    scroller.addEventListener("scroll", draw)
    const layer = window.lib.createTextLayer({
      container: track,
      scrollElement: scroller,
      count,
      getRowStart: startOf,
      getRowSize: () => 31,
      getText: (i) => rows[i],
      visibleText: window.appText(),
    })
    window.orders = {
      layer,
      rows,
      scroller,
      track,
      rowOf: (i) => drawn.get(i)!,
      shown: () => [...drawn],
      clear() {
        for (const row of drawn.values()) row.remove()
        drawn.clear()
        scroller.removeEventListener("scroll", draw)
        for (const el of [header, heading]) el.remove()
      },
      frame: () =>
        new Promise((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => setTimeout(resolve)),
          ),
        ),
    }
    await window.orders.frame()
  }, count)
}

const countOf = (page: Page, word: string) =>
  page.evaluate((word) => {
    const find = (window as unknown as { find(word: string): boolean }).find
    getSelection()!.removeAllRanges()
    let n = 0
    while (n < 50 && find(word)) n++
    getSelection()!.removeAllRanges()
    return n
  }, word)

function differentPixels(a: Buffer, b: Buffer): number {
  const [one, two] = [PNG.sync.read(a), PNG.sync.read(b)]
  assert.deepEqual([one.width, one.height], [two.width, two.height])
  let count = 0
  for (let i = 0; i < one.data.length; i += 4)
    if (!one.data.subarray(i, i + 4).equals(two.data.subarray(i, i + 4)))
      count++
  return count
}

test("a text layer without appText doesn't bundle it", async () => {
  const { metafile, outputFiles } = await build({
    stdin: {
      contents: `import { createTextLayer } from "find-layer"; createTextLayer({})`,
      resolveDir: root,
    },
    bundle: true,
    format: "esm",
    write: false,
    metafile: true,
  })
  const [{ inputs }] = Object.values(metafile.outputs)
  // Safari before 16.4 can't parse a module with a lookbehind in it.
  assert.doesNotMatch(outputFiles[0].text, /\(\?<[=!]/)
  assert.ok(!Object.keys(inputs).some((file) => file.includes("app-text")))
})

for (const [name, type] of engines) {
  test(`${name}: text an app draws itself`, async (t) => {
    const browser = await type.launch()
    const page = await browser.newPage()
    await addLayerReaders(page)
    const errors: string[] = []
    page.on("pageerror", (error) => errors.push(error.message))
    t.after(async () => {
      await browser.close()
      assert.deepEqual(errors, [])
    })
    const looks = (options: GridOptions) =>
      ["bare", "layer"].reduce<Promise<Buffer[]>>(async (shots, mode) => {
        const taken = await shots
        await open(page, { ...options, mode: mode as "bare" | "layer" })
        const target = page.locator("#scroller")
        taken.push(await target.screenshot())
        await page.evaluate(async () => {
          window.grid.scroller.scrollTo(
            getComputedStyle(window.grid.scroller).direction === "rtl"
              ? -150
              : 150,
            9000,
          )
          await window.grid.settle()
        })
        taken.push(await target.screenshot())
        return taken
      }, Promise.resolve([]))

    for (const [label, options] of [
      ["left to right", {}],
      ["right to left", { rtl: true }],
      ["at another zoom", { zoom: 1.25 }],
    ] as const)
      await t.test(
        `looks the same as without the layer, ${label}`,
        async () => {
          const [top, down, ownTop, ownDown] = await looks(options)
          assert.equal(differentPixels(top, ownTop), 0)
          assert.equal(differentPixels(down, ownDown), 0)
        },
      )

    await t.test("looks the same in forced colors", async (t) => {
      if (name === "webkit") return t.skip("WebKit has no forced colors")
      await page.emulateMedia({ forcedColors: "active" })
      const [top, , ownTop] = await looks({})
      await page.emulateMedia({ forcedColors: null })
      assert.equal(differentPixels(top, ownTop), 0)
    })

    for (const [label, options] of [
      ["one height", {}],
      ["many heights", { varying: true }],
      ["right to left", { rtl: true }],
      ["at another zoom", { zoom: 1.25 }],
      ["centered page", { pageStyle: "text-align: center" }],
      [
        "centered page, many heights",
        { pageStyle: "text-align: center", varying: true },
      ],
      ["right-aligned page", { pageStyle: "text-align: right" }],
      [
        "centered page, right to left",
        { pageStyle: "text-align: center", rtl: true },
      ],
      [
        "left-aligned page, right to left",
        { pageStyle: "text-align: left", rtl: true },
      ],
      ["centered last lines", { pageStyle: "text-align-last: center" }],
      ["indented page", { pageStyle: "text-indent: 40px" }],
    ] as const)
      await t.test(`highlights sit on the text, ${label}`, async () => {
        await open(page, options)
        await assertAligned(page, "top")
        await page.evaluate(async () => {
          window.grid.scroller.scrollTop = 12000
          await window.grid.settle()
        })
        await assertAligned(page, "after a jump")
        await page.evaluate(async () => {
          const { scroller, settle } = window.grid
          scroller.scrollLeft =
            getComputedStyle(scroller).direction === "rtl" ? -200 : 200
          await settle()
        })
        await assertAligned(page, "after scrolling sideways")
      })

    await t.test("Find counts each value once", async () => {
      // More rows would wait in hidden blocks, which only the find bar opens.
      await open(page, { count: 50 })
      for (const word of ["Ada Lind 3", "Paid", "xxxx3"]) {
        const expected = await page.evaluate((word) => {
          const { layer } = window.grid
          let n = 0
          for (const group of blocksOf(layer!.element))
            if (!group.hidden || group.style.contentVisibility)
              n += group.textContent!.split(word).length - 1
          return Math.min(n, 50)
        }, word)
        assert.ok(expected > 0)
        assert.equal(await countOf(page, word), expected, word)
      }
    })

    await t.test("the app can change what it draws", async () => {
      await open(page)
      const seen = await page.evaluate(async () => {
        const { track } = window.grid
        const cells = track.querySelectorAll(".cell")
        const shown = (cell: Element) =>
          Array.from(cell.querySelectorAll("fl-text:not([inert])"), (el) =>
            el.getAttribute("data-text"),
          ).join("|") + cell.textContent
        const tick = () => new Promise((resolve) => setTimeout(resolve))
        const out: string[] = []
        const [a, b, c, d, e] = cells
        ;(a.firstChild as Text).nodeValue = "written"
        b.textContent = "replaced"
        ;(c.firstChild as Text).nodeValue = ""
        d.firstChild!.remove()
        const moved = e.firstChild!
        const holder = document.createElement("span")
        e.append(holder)
        holder.append(moved)
        await tick()
        out.push(...[a, b, c, d, e].map(shown))
        ;(c.firstChild as Text).nodeValue = "back"
        a.innerHTML = `<b>one</b> <input value="typed"> <i contenteditable>edit</i>`
        await tick()
        out.push(shown(c), shown(a))
        return out
      })
      assert.deepEqual(seen, [
        "written",
        "replaced",
        "",
        "",
        "Overdue",
        "back",
        "one  edit",
      ])
    })

    await t.test("writes in one task, editors and reused rows", async () => {
      await open(page)
      const seen = await page.evaluate(async () => {
        const { layer, track, scroller, rows } = window.grid
        const cells = track.querySelectorAll<HTMLElement>(".cell")
        const drawn = (cell: Element) =>
          Array.from(cell.querySelectorAll("fl-text:not([inert])"), (el) =>
            el.getAttribute("data-text"),
          ).join("|") + cell.textContent
        const tick = () => new Promise((resolve) => setTimeout(resolve))
        const out: string[] = []
        const [a, b, c, d] = cells
        ;(a.firstChild as Text).data = "one"
        ;(a.firstChild as Text).data = "two"
        const text = document.createTextNode("three")
        b.replaceChildren(text)
        text.data = "four"
        c.contentEditable = "true"
        await tick()
        out.push(drawn(a), drawn(b), c.textContent!)
        rows[0][2] = c.textContent = "typed"
        layer!.update(0)
        c.contentEditable = "false"
        await new Promise(requestAnimationFrame)
        await tick()
        out.push(drawn(c), c.textContent!)

        const row = track.querySelector(".row:nth-child(2)")!
        row.remove()
        ;(d.firstChild as Text).data = "last"
        layer!.destroy()
        out.push(d.textContent!)
        const second = window.lib.createTextLayer({
          container: track,
          scrollElement: scroller,
          count: rows.length,
          rowHeight: 31,
          getText: (i) => rows[i],
          visibleText: window.appText(),
        })
        track.append(row)
        await tick()
        ;(row.children[1].firstChild as Text).data = "again"
        await tick()
        out.push(drawn(row.children[1]))
        second.destroy()
        out.push(row.children[1].textContent!)
        return out
      })
      assert.deepEqual(seen, [
        "two",
        "four",
        "0.00",
        "typed",
        "",
        "last",
        "again",
        "again",
      ])
    })

    await t.test("rows a grid writes to before they are back", async () => {
      await page.goto(`${base}test/unit/fixture.html`)
      await page.waitForFunction(() => window.ready)
      const seen = await page.evaluate(async () => {
        const body = document.createElement("div")
        body.innerHTML = `<p role="row"><i role="gridcell">old</i><i role="gridcell">kept</i></p>`
        const scroller = document.getElementById("scroller")!
        scroller.append(body)
        window.lib.createTextLayer({
          container: document.getElementById("track")!,
          scrollElement: scroller,
          count: 1,
          rowHeight: 20,
          getText: () => ["old", "kept"],
          visibleText: window.appText({ cells: "[role=gridcell]" }),
        })
        const tick = () => new Promise((resolve) => setTimeout(resolve))
        const row = body.firstElementChild!
        row.remove()
        await tick()
        ;(row.children[0].firstChild as Text).data = ""
        await tick()
        body.append(row)
        await tick()
        return Array.from(row.querySelectorAll("fl-text:not([inert])"), (el) =>
          el.getAttribute("data-text"),
        )
      })
      assert.deepEqual(seen, ["kept"])
    })

    await t.test("two layers over the same cells", async () => {
      await page.goto(`${base}test/unit/fixture.html`)
      await page.waitForFunction(() => window.ready)
      const seen = await page.evaluate(async () => {
        const scroller = document.getElementById("scroller")!
        const row = document.createElement("div")
        row.innerHTML = `<i class="cell">one</i><i class="cell">$1,200</i>`
        scroller.append(row)
        const create = () =>
          window.lib.createTextLayer({
            container: document.getElementById("track")!,
            scrollElement: scroller,
            count: 1,
            rowHeight: 20,
            getText: () => ["one", "$1,200"],
            visibleText: window.appText({ cells: ".cell" }),
          })
        create()
        const second = create()
        const tick = () => new Promise((resolve) => setTimeout(resolve))
        const [a, b] = row.querySelectorAll<HTMLElement>(".cell")
        const drawn = () =>
          Array.from(row.querySelectorAll("fl-text:not([inert])"), (el) =>
            el.getAttribute("data-text"),
          ).join("|") + row.textContent
        const out: string[] = []
        await tick()
        second.destroy()
        create()
        await tick()
        out.push(drawn())
        ;(a.firstChild as Text).data = "new"
        row.contentEditable = "false"
        await tick()
        out.push(drawn())
        ;(b.firstChild as Text).data = "1200"
        b.contentEditable = "true"
        await tick()
        out.push(b.textContent!, drawn())
        ;(a.firstChild as Text).data = "x"
        ;(a.firstChild as Text).data = ""
        await tick()
        out.push(drawn())
        return out
      })
      assert.deepEqual(seen, [
        "one|$1,200",
        "new|$1,200",
        "1200",
        "new1200",
        "1200",
      ])
    })

    await t.test("an empty first cell adds nothing on each cut", async () => {
      // Chromium leaves an even, left-to-right list uncut.
      await open(page, {
        rtl: true,
        count: 1000,
        isLoading: true,
        merge: "eager",
      })
      // Firefox cuts only the rows in view, the others the whole block.
      const cutRows = name === "firefox" ? 1 : 100
      const nodes: number[] = []
      for (let k = 0; k < 6; k++) {
        for (const top of [20000, 0]) {
          await page.evaluate(
            (top) =>
              new Promise<void>((resolve) => {
                const { scroller } = window.grid
                scroller.addEventListener("scroll", () => resolve(), {
                  once: true,
                })
                scroller.scrollTop = top
              }),
            top,
          )
          await page.waitForFunction(
            (cutRows) => window.grid.layer!.stats().splitRows >= cutRows,
            cutRows,
          )
        }
        nodes.push(await page.evaluate(() => window.grid.layer!.stats().nodes))
      }
      assert.ok(nodes[5] <= nodes[1], nodes.join())
    })

    await t.test("cells that fill in later", async () => {
      for (const varying of [false, true]) {
        await open(page, { varying, count: 240, isLoading: true })
        await page.evaluate(async () => {
          const { layer, rows, draw, settle } = window.grid
          for (const [i, row] of rows.entries()) {
            row[0] = String(i * 7)
            // The cell draws this one without its title.
            if (i % 2) row[1] = `Dr\u00a0 ${row[1]}`
            layer!.update(i)
          }
          draw()
          await settle()
        })
        await assertAligned(page, varying ? "many heights" : "one height")
      }
    })

    await t.test(
      "rows added, removed and edited keep their cells",
      async () => {
        for (const varying of [false, true]) {
          await open(page, { varying, count: 240 })
          const wrong = await page.evaluate(async () => {
            const { layer, rows, scroller, draw, settle } = window.grid
            let seed = 7
            const pick = (n: number) => (seed = (seed * 16807) % 2147483647) % n
            const make = (k: number) => [
              `n${k}`,
              `New ${k}`,
              "1.50",
              "y",
              "",
              "z",
            ]
            const wrong: string[] = []
            for (let k = 0; k < 120; k++) {
              const i = pick(rows.length)
              const n = 1 + pick(4)
              const kind = pick(5)
              if (kind === 0) {
                rows.splice(i, 0, ...Array.from({ length: n }, () => make(k)))
                layer!.insert(i, n)
              } else if (kind === 1) {
                const removed = rows.splice(i, n).length
                layer!.remove(i, removed)
              } else if (kind === 2) {
                rows[i] = make(k)
                layer!.update(i)
              } else if (kind === 3) {
                rows.push(make(k))
                layer!.setCount(rows.length)
              } else {
                scroller.scrollTop = pick(rows.length) * 31
                layer!.sync()
              }
              if (k % 10) continue
              const text = blocksOf(layer!.element).map(textOf).join("\n")
              if (text !== rows.map((row) => row.join("\t")).join("\n"))
                wrong.push(`text after step ${k}`)
            }
            draw()
            layer!.measure()
            await settle()
            return wrong
          })
          assert.deepEqual(wrong, [])
          await assertAligned(page, varying ? "many heights" : "one height")
        }
      },
    )

    await t.test("a list with one column and no other options", async () => {
      await page.goto(`${base}test/unit/fixture.html`)
      await page.waitForFunction(() => window.ready)
      const gap = await page.evaluate(async () => {
        const track = document.getElementById("track")!
        track.style.height = "2000px"
        for (let i = 0; i < 10; i++) {
          const row = document.createElement("div")
          row.style.cssText = `position:absolute;top:${i * 20}px;line-height:20px;left:${10 + i}px`
          row.textContent = `Name ${i}`
          track.append(row)
        }
        const layer = window.lib.createTextLayer({
          container: track,
          scrollElement: document.getElementById("scroller")!,
          count: 100,
          rowHeight: 20,
          getText: (i) => `Name ${i}`,
          visibleText: window.appText(),
        })
        await new Promise((resolve) => setTimeout(resolve, 250))
        const own = layer.select(4, 0, 0, 6)!.getBoundingClientRect()
        const shown = track
          .querySelectorAll("fl-text:not([inert])")[4]
          .getBoundingClientRect()
        return Math.abs(own.left - shown.left)
      })
      assert.ok(gap < 1, String(gap))
    })

    await t.test("text outside getText stays the app's own", async () => {
      await openOrdersWithButtons(page)
      const read = () =>
        page.evaluate(() => {
          const row = window.orders.rowOf(1)
          const own = (selector: string) =>
            Array.from(
              document.querySelectorAll(selector),
              (el) => el.textContent,
            )
          return {
            row: Array.from(row.children, (el) => el.textContent),
            headings: own("h3"),
            sticky: own("header"),
          }
        })
      const expected = {
        row: ["", "VIP", "", "", "Open", "Refund", "Paid"],
        headings: ["Paid in March"],
        sticky: ["Orders to check"],
      }
      assert.deepEqual(await read(), expected)
      await page.evaluate(async () => {
        const { scroller, frame } = window.orders
        scroller.scrollTop = 9000
        await frame()
        scroller.scrollTop = 0
        await frame()
      })
      assert.deepEqual(await read(), expected, "after scrolling back")
      await page.waitForTimeout(300)
      assert.deepEqual(await read(), expected, "once scrolling settles")
      assert.equal(await countOf(page, "Paid in March"), 1)
      assert.equal(await countOf(page, "Orders to check"), 1)
      const selected = await page.evaluate(() => {
        const refund = window.orders.rowOf(1).children[5]
        getSelection()!.selectAllChildren(refund)
        return String(getSelection())
      })
      assert.equal(selected, "Refund")
    })

    await t.test("Find counts each word on screen once", async () => {
      await openOrdersWithButtons(page, 8)
      const counts: Record<string, number> = {}
      for (const word of ["Refund", "VIP", "Open", "Paid", "Due", "200", "Ada"])
        counts[word] = await countOf(page, word)
      assert.deepEqual(counts, {
        Refund: 8,
        VIP: 8,
        Open: 8,
        Paid: 13,
        Due: 4,
        "200": 8,
        Ada: 8,
      })
    })

    await t.test(
      "buttons in rows drawn after a jump are the app's",
      async () => {
        await openOrdersWithButtons(page)
        const wrong = await page.evaluate(async () => {
          const { scroller, frame, shown } = window.orders
          const wrong: string[] = []
          for (const top of [40, 3100, 3140, 20000, 6200, 100, 24000, 0]) {
            scroller.scrollTop = top
            await frame()
            for (const [i, row] of shown())
              if (
                Array.from(row.children, (el) => el.textContent).join() !==
                ",VIP,,,Open,Refund,Paid"
              )
                wrong.push(`${top}: row ${i} ${row.textContent}`)
          }
          return wrong
        })
        assert.deepEqual(wrong, [])
      },
    )

    await t.test("rows reused for other rows, and cells edited", async () => {
      await openOrdersWithButtons(page)
      const seen = await page.evaluate(async () => {
        const { layer, rows, rowOf, frame } = window.orders
        const look = (row: Element) =>
          Array.from(row.children, (el) => {
            const copy = el.querySelector("fl-text")
            return copy ? `[${copy.getAttribute("data-text")}]` : el.textContent
          }).join(" ") +
          ` ${row.querySelectorAll("fl-text:not([inert])").length}`
        const write = (el: Element, text: string) =>
          ((el.firstChild as Text).data = text)
        const out: string[] = []
        const [name, , , status, , refund] = rowOf(2).children
        write(status, "Shipped")
        write(refund, "Undo")
        rows[2][2] = "Shipped"
        layer.update(2)
        await frame()
        out.push(look(rowOf(2)))
        write(name, "Grace 2")
        write(refund, "Shipped")
        await frame()
        rows[2][0] = "Grace 2"
        layer.update(2)
        await new Promise((resolve) => setTimeout(resolve, 300))
        out.push(look(rowOf(2)))
        write(refund, "Refund")
        write(status, "")
        await frame()
        out.push(look(rowOf(2)))
        write(status, "Shipped")
        await frame()
        out.push(look(rowOf(2)))

        const row = rowOf(3)
        row.style.top = 6 * 31 + "px"
        rowOf(5).remove()
        const next = ["Ada 5", "", "$1,200.00", rows[5][2]]
        for (const c of [0, 2, 3]) write(row.children[c], next[c])
        await frame()
        out.push(look(row))
        layer.destroy()
        out.push(look(row))
        return out
      })
      assert.deepEqual(seen, [
        "[Ada 2] VIP [$1,200.00] [Shipped] Open Undo Paid 3",
        "[Grace 2] VIP [$1,200.00] [Shipped] Open Shipped Paid 3",
        "[Grace 2] VIP [$1,200.00]  Open Refund Paid 2",
        "[Grace 2] VIP [$1,200.00] [Shipped] Open Refund Paid 3",
        "[Ada 5] VIP [$1,200.00] [Due] Open Refund Paid 3",
        "Ada 5 VIP $1,200.00 Due Open Refund Paid 0",
      ])
    })

    await t.test("rows added along with the layer, and sorted", async () => {
      await page.goto(`${base}test/unit/fixture.html`)
      await page.waitForFunction(() => window.ready)
      const seen = await page.evaluate(async () => {
        const track = document.getElementById("track")!
        const names = ["one", "two", "three", "four", "five"]
        const layer = window.lib.createTextLayer({
          container: track,
          scrollElement: document.getElementById("scroller")!,
          count: names.length,
          rowHeight: 20,
          getText: (i) => names[i],
          visibleText: window.appText(),
        })
        const rows = names.map((name, i) => {
          const row = document.createElement("div")
          row.style.cssText = `position:absolute;top:${i * 20}px;line-height:20px;transition:top .7s linear`
          row.append(name)
          track.append(row)
          return row
        })
        const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
        const read = () =>
          rows
            .map((row) =>
              Array.from(row.querySelectorAll("fl-text:not([inert])"), (el) =>
                el.getAttribute("data-text"),
              ).join("|"),
            )
            .join() + rows.map((row) => row.textContent).join("")
        await wait(300)
        const out = [read()]
        ;(rows[0].firstChild as Text).data = names[0] = "first"
        layer.update(0)
        await wait(50)
        out.push(read())
        names.reverse()
        for (const [i, row] of rows.entries())
          row.style.top = (names.length - 1 - i) * 20 + "px"
        layer.reset()
        await wait(1200)
        out.push(read())
        names.reverse()
        layer.reset()
        for (const row of rows) row.style.transition = "none"
        for (let step = 0; step <= 30; step++) {
          for (const [i, row] of rows.entries())
            row.style.top =
              (names.length - 1 - i) * 20 +
              ((2 * i - names.length + 1) * 20 * step) / 30 +
              "px"
          await wait(16)
        }
        await wait(300)
        out.push(read())
        return out
      })
      assert.deepEqual(seen, [
        "one,two,three,four,five",
        "first,two,three,four,five",
        "first,two,three,four,five",
        "first,two,three,four,five",
      ])
    })

    await t.test("a list inside a row keeps its own layer", async () => {
      await page.goto(`${base}test/unit/fixture.html`)
      await page.waitForFunction(() => window.ready)
      const seen = await page.evaluate(async () => {
        const track = document.getElementById("track")!
        const add = (
          container: HTMLElement,
          scrollElement: HTMLElement,
          rowHeight: number,
          names: string[],
        ) => {
          const rows = names.map((name, i) => {
            const row = document.createElement("div")
            row.style.cssText = `position:absolute;top:${i * rowHeight}px;height:${rowHeight}px;line-height:20px`
            row.innerHTML = `<span>${name}</span>`
            container.append(row)
            return row
          })
          window.lib.createTextLayer({
            container,
            scrollElement,
            count: names.length,
            rowHeight,
            getText: (i) => names[i],
            visibleText: window.appText(),
          })
          return rows
        }
        const [outer] = add(track, document.getElementById("scroller")!, 100, [
          "Orders",
          "Returns",
        ])
        const inner = document.createElement("div")
        inner.style.cssText = "position:relative;height:60px;width:200px"
        outer.append(inner)
        add(inner, inner, 20, ["one", "two", "three"])
        await new Promise((resolve) => setTimeout(resolve, 600))
        let writes = 0
        new MutationObserver((records) => (writes += records.length)).observe(
          inner,
          { subtree: true, childList: true, characterData: true },
        )
        await new Promise((resolve) => setTimeout(resolve, 500))
        const copies = track.querySelectorAll("fl-text:not([inert])")
        return [
          writes,
          Array.from(copies, (el) => el.getAttribute("data-text")).join(),
        ]
      })
      assert.deepEqual(seen, [0, "Orders,one,two,three,Returns"])
    })

    await t.test("text in a cell's place that isn't the cell's", async () => {
      await page.goto(`${base}test/unit/fixture.html`)
      await page.waitForFunction(() => window.ready)
      const wrong = await page.evaluate(async () => {
        const track = document.getElementById("track")!
        const scroller = document.getElementById("scroller")!
        track.style.height = "8000px"
        const nameOf = (i: number) => (i % 3 ? `Name ${i}` : "Untitled")
        const drawRowsAhead = (first: number) => {
          for (let i = first; i < first + 150; i++) {
            const row = document.createElement("div")
            row.style.cssText = `position:absolute;top:${i * 20}px;height:20px;font:12px/20px sans-serif`
            row.innerHTML = `<span>${nameOf(i)}</span><button>Refund</button>`
            track.append(row)
          }
        }
        drawRowsAhead(0)
        window.lib.createTextLayer({
          container: track,
          scrollElement: scroller,
          count: 400,
          rowHeight: 20,
          getText: (i) => [
            i % 3 ? `Name ${i}` : `#${i}`,
            `user${i}@example.com`,
            "12 Elm Street",
            "Springfield",
            "Leave at the door",
          ],
          visibleText: window.appText(),
        })
        const wait = () => new Promise((resolve) => setTimeout(resolve, 500))
        await wait()
        drawRowsAhead(150)
        const wrong: string[] = []
        for (const first of [130, 260, 0]) {
          scroller.scrollTop = first * 20
          await wait()
          for (let i = first; i < first + 14; i++) {
            const text = track.querySelectorAll("button")[i].parentElement!
            const expected = (i % 3 ? "" : "Untitled") + "Refund"
            if (text.textContent !== expected)
              wrong.push(`${i}: ${text.textContent}`)
          }
        }
        return wrong
      })
      assert.deepEqual(wrong, [])
    })

    await t.test("an empty state is found after filtering", async () => {
      await openOrdersWithButtons(page)
      for (const isLayerFirst of [true, false]) {
        const text = await page.evaluate(async (isLayerFirst) => {
          const { layer, track, frame, clear } = window.orders
          clear()
          if (isLayerFirst) layer.reset(0)
          const empty = document.createElement("p")
          empty.textContent = "No orders match"
          track.append(empty)
          await frame()
          if (!isLayerFirst) layer.reset(0)
          await new Promise((resolve) => setTimeout(resolve, 200))
          const { textContent } = empty
          return textContent
        }, isLayerFirst)
        assert.equal(text, "No orders match")
        assert.equal(await countOf(page, "No orders match"), 1)
        await openOrdersWithButtons(page)
      }
    })

    await t.test("cells shown in another form", async () => {
      const cases: [cell: string, html: string, own: string][] = [
        ["1200", "<i>$1,200.00</i>", ""],
        ["1234.5", "<i>1.234,50 €</i>", ""],
        ["2026-03-05", "<i>Mar 5, 2026</i>", ""],
        ["A long note about nothing", "<i>A long note abo…</i>", ""],
        ["0xab12ffffcd34", "<i>0xab12…cd34</i>", ""],
        ["ada lind", "<i>Ada Lind</i>", ""],
        ["Ada Lind", "<i>Ada</i> <b>Lind</b>", ""],
        ["Ada Lind", "<mark>Ad</mark>a Lind", ""],
        ["Ada Lind", "<i>AL</i><b>Ada Lind</b>", "AL"],
        ["東京都", "<i>東京都庁</i>", ""],
        ["true", "<i>Yes</i>", "Yes"],
        ["Edited today", "<button>Edit</button>", "Edit"],
        ["1234.567", "<i>$1,234.57</i>", ""],
        ["1234", "<i>$1,234.00</i><b>2</b>", "2"],
        ["2026-03-05", "<i>Mar 5, 2026</i><b>3</b>", "3"],
        [
          "Open since 2026",
          "<i>Open since ’26</i><button>Open</button>",
          "Open",
        ],
        [
          "Refund by the customer",
          "<i>Refund by th…</i><button>Refund</button>",
          "Refund",
        ],
        ["5", "<b>...</b><i>$5</i>", "..."],
        ["INV-1", "<button>INV-1</button>", ""],
        ["INV-1", "<a href=#>View INV-1</a>", ""],
        ["Paid", "<button>Paid</button><i>Paid</i>", "Paid"],
        ["Open house", "<button>Open</button><i>Open house</i>", "Open"],
        [
          "Shared notes for the whole team",
          "<i>In the archive</i>",
          "In the archive",
        ],
      ]
      await page.goto(`${base}test/unit/fixture.html`)
      await page.waitForFunction(() => window.ready)
      const seen = await page.evaluate(async (cases) => {
        const track = document.getElementById("track")!
        for (const [i, [, html]] of cases.entries()) {
          const row = document.createElement("div")
          row.style.cssText = `position:absolute;top:${i * 17}px;line-height:17px;height:17px;white-space:nowrap`
          row.innerHTML = html
          track.append(row)
        }
        window.lib.createTextLayer({
          container: track,
          scrollElement: document.getElementById("scroller")!,
          count: cases.length,
          rowHeight: 17,
          getText: (i) => cases[i][0],
          visibleText: window.appText(),
        })
        const read = () =>
          Array.from(track.children)
            .slice(0, cases.length)
            .map((row) => row.textContent!.trim())
        const first = await Promise.resolve().then(read)
        await new Promise((resolve) => setTimeout(resolve, 250))
        return [first, read()]
      }, cases)
      const expected = cases.map(([, , own]) => own)
      assert.deepEqual(seen, [expected, expected])
    })

    await t.test("a selection tints the app's text", async () => {
      await open(page)
      const color = await page.evaluate(() => {
        const range = window.grid.layer!.select(2, 1, 0, 3)!
        const el = range.startContainer.parentElement!
        return getComputedStyle(el, "::selection").color
      })
      assert.equal(color, "rgba(0, 0, 0, 0)")
    })

    await t.test("copies rows once, without the app's own text", async (t) => {
      await open(page)
      const box = (await page.locator("#scroller").boundingBox())!
      await page.mouse.click(box.x + 180, box.y + 5 * 31 + 15, {
        clickCount: 3,
      })
      const copy = () =>
        page.evaluate(() => {
          const event = new ClipboardEvent("copy", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          })
          document.dispatchEvent(event)
          return event.clipboardData!.getData("text/plain")
        })
      const row = await page.evaluate(() => window.grid.rows[5].join("\t"))
      assert.equal(await copy(), row)
      if (name === "webkit") return t.skip("WebKit's selection isn't checked")
      assert.equal(await page.evaluate(() => String(getSelection())), row)
    })

    await t.test("a drag selects the app's text by default", async () => {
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
      const drag = async (options: GridOptions) => {
        await open(page, options)
        const box = (await page.locator("#scroller").boundingBox())!
        await page.mouse.move(box.x + 2, box.y + 2 * 31 + 15)
        await page.mouse.down()
        await page.mouse.move(box.x + 590, box.y + 4 * 31 + 15, { steps: 6 })
        await page.mouse.up()
        return copied()
      }
      const rightClick = async () => {
        await page.evaluate(() =>
          window.addEventListener("contextmenu", (event) => {
            const { clientX, clientY } = event
            const under = document.elementFromPoint(clientX, clientY)!
            window.menu = [!!under.closest(".fl-layer")]
          }),
        )
        const box = (await page.locator("#scroller").boundingBox())!
        await page.mouse.click(box.x + 150, box.y + 3 * 31 + 15, {
          button: "right",
        })
        assert.deepEqual(await page.evaluate(() => window.menu), [true])
        assert.equal(await copied(), rows)
      }
      const rows = await drag({})
      assert.equal(
        rows,
        await page.evaluate(() =>
          window.grid.rows
            .slice(2, 5)
            .map((row, i) => row.slice(0, i < 2 ? 6 : 5).join("\t"))
            .join("\n"),
        ),
      )
      await rightClick()
      assert.equal(await drag({ isBeside: true }), rows)
      await rightClick()
      assert.equal((await drag({ isOff: true })).trim(), "")
    })

    await t.test("the layer reads its text back", async () => {
      for (const options of [{}, { varying: true }, { rtl: true }]) {
        await open(page, options)
        const stale = await page.evaluate(async () => {
          const { layer, rows, settle } = window.grid
          rows[3] = ["", "a\tb", "", "c", "", ""]
          layer!.update(3)
          rows.splice(5, 1)
          layer!.remove(5)
          rows.splice(8, 0, ["1", "new", "", "", "x", ""])
          layer!.insert(8)
          await settle()
          const { heldText, latestText } = layer!.rows
          return rows.flatMap((_, i) =>
            heldText(i) === latestText(i) ? [] : [[heldText(i), latestText(i)]],
          )
        })
        assert.deepEqual(stale, [])
      }
    })

    await t.test("a drag stays in the list it starts in", async () => {
      for (const isWindow of [true, false]) {
        await page.goto(`${base}test/unit/fixture.html`)
        await page.waitForFunction(() => window.ready)
        await page.evaluate((isWindow) => {
          const scroller = document.createElement("div")
          scroller.style.cssText = isWindow ? "" : "height:300px;overflow:auto"
          document.body.replaceChildren(scroller)
          for (const name of ["a", "b"]) {
            const list = document.createElement("div")
            list.style.cssText =
              "position:relative;height:90px;font:14px/30px sans-serif"
            for (let i = 0; i < 3; i++)
              list.insertAdjacentHTML(
                "beforeend",
                `<div class=cell style="height:30px">${name}${i}</div>`,
              )
            const beside = document.createElement("div")
            beside.style.cssText =
              "position:absolute;inset:0;pointer-events:none"
            list.append(beside)
            scroller.append(list)
            window.lib.createTextLayer({
              container: beside,
              scrollElement: isWindow ? window : scroller,
              count: 3,
              getText: (i) => `${name}${i}`,
              rowHeight: 30,
              visibleText: window.appText({ cells: ".cell" }),
            })
          }
        }, isWindow)
        for (const [name, i] of [
          ["b", 4],
          ["a", 1],
        ] as const) {
          const cell = page.locator(".cell").nth(i)
          await cell.dblclick({ position: { x: 5, y: 15 } })
          const block = await page.evaluate(() => {
            const node = getSelection()!.anchorNode!
            return (node.parentElement ?? (node as Element)).textContent
          })
          assert.match(block!, new RegExp(name))
        }
      }
    })

    await t.test("a drag in a list inside another list", async () => {
      const all = ["outer0", "inner0", "outer2"]
      const expected = {
        cell: all,
        detail: all,
        "tall detail": all,
        "other table": ["inner0"],
      }
      const found: Record<string, string[]> = {}
      for (const [place, texts] of Object.entries(expected)) {
        found[place] = []
        await page.goto(`${base}test/unit/fixture.html`)
        await page.waitForFunction(() => window.ready)
        await page.evaluate((place) => {
          const scroller = document.createElement("div")
          scroller.style.cssText =
            "height:400px;overflow:auto;font:14px/30px sans-serif"
          document.body.replaceChildren(scroller)
          const addList = (parent: Element, name: string, count: number) => {
            const list = document.createElement("div")
            list.style.cssText = "position:relative"
            list.innerHTML = `<div class=rows></div><div style="position:absolute;inset:0;pointer-events:none"></div>`
            for (let i = 0; i < count; i++)
              list.firstElementChild!.insertAdjacentHTML(
                "beforeend",
                `<div style="height:30px;display:flex"><div class=cell data-name=${name}${i} style="flex:1">${name}${i}</div></div>`,
              )
            parent.append(list)
            return list
          }
          const addLayer = (list: Element, scrollElement: Element) => {
            const rows = Array.from(
              list.firstElementChild!.children,
              (row) =>
                row.querySelector<HTMLElement>(":scope > .cell")?.dataset
                  .name ?? "",
            )
            window.lib.createTextLayer({
              container: list.lastElementChild as HTMLElement,
              scrollElement: scrollElement as HTMLElement,
              count: rows.length,
              getText: (i) => rows[i],
              rowHeight: 30,
              visibleText: window.appText({ cells: ".cell" }),
            })
          }
          const outer = addList(scroller, "outer", 4)
          const row = outer.firstElementChild!.children[1]
          const holder = document.createElement("div")
          holder.style.cssText = "height:30px;flex:1"
          if (/cell|table/.test(place)) holder.className = "cell"
          row.replaceChildren(holder)
          const isTall = place === "tall detail"
          if (isTall) holder.style.overflow = "auto"
          const inner = addList(holder, "inner", isTall ? 9 : 1)
          if (place !== "other table") addLayer(outer, scroller)
          addLayer(inner, isTall ? holder : scroller)
        }, place)
        for (const text of texts) {
          const box = (await page.locator(`[data-name=${text}]`).boundingBox())!
          await page.mouse.dblclick(box.x + 5, box.y + 15)
          const selected = await page.evaluate(() => {
            const event = new ClipboardEvent("copy", {
              bubbles: true,
              cancelable: true,
              clipboardData: new DataTransfer(),
            })
            document.dispatchEvent(event)
            getSelection()!.removeAllRanges()
            return event.clipboardData!.getData("text/plain")
          })
          found[place].push(selected)
        }
      }
      assert.deepEqual(found, expected)
    })

    await t.test(
      "rowOfSelection after a drag up between sections",
      async () => {
        await open(page, { count: 2000 })
        await page.evaluate(async () => {
          const { scroller, settle } = window.grid
          scroller.scrollTop = 995 * 31
          await settle()
        })
        const box = (await page.locator("#scroller").boundingBox())!
        await page.mouse.move(box.x + 180, box.y + 7 * 31 + 15)
        await page.mouse.down()
        await page.mouse.move(box.x + 180, box.y + 15, { steps: 5 })
        await page.mouse.up()
        const row = await page.evaluate(() =>
          window.grid.layer!.rowOfSelection(),
        )
        assert.equal(row, 995)
      },
    )

    await t.test("a copy without text keeps the clipboard", async () => {
      await open(page)
      const isKept = await page.evaluate(() => {
        const { track } = window.grid
        track.insertAdjacentHTML("beforeend", "<p></p><p></p>")
        const [from, to] = track.querySelectorAll("p")
        getSelection()!.setBaseAndExtent(from, 0, to, 0)
        return !document.dispatchEvent(
          new ClipboardEvent("copy", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          }),
        )
      })
      assert.ok(isKept)
    })

    await t.test("copies from a checkbox, with plain spaces", async () => {
      await open(page)
      const text = await page.evaluate(() => {
        const { layer, rows, track } = window.grid
        rows[2][1] = "Ada\xa0Lind"
        layer!.update(2)
        layer!.select(2, 1, 0, 8)
        track.insertAdjacentHTML("beforeend", "<input type=checkbox>")
        const event = new ClipboardEvent("copy", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        })
        track.lastElementChild!.dispatchEvent(event)
        return event.clipboardData!.getData("text/plain")
      })
      assert.equal(text, "Ada Lind")
    })

    await t.test(
      "destroying the layer gives the app its text back",
      async () => {
        await open(page)
        const left = await page.evaluate(() => {
          const { layer, track, rows } = window.grid
          layer!.destroy()
          return {
            copies: track.querySelectorAll("fl-text").length,
            isBack: track
              .querySelector(".row")!
              .textContent!.startsWith(rows[0].join("")),
          }
        })
        assert.deepEqual(left, { copies: 0, isBack: true })
      },
    )

    await t.test("roles and names stay the same", async () => {
      const read = async (mode: "bare" | "layer") => {
        await open(page, { mode })
        return page.locator("#scroller").ariaSnapshot()
      }
      const bare = await read("bare")
      assert.ok(bare.includes('- gridcell "Ada Lind 1"'), bare)
      assert.equal(await read("layer"), bare)
    })

    await t.test("a screen reader reads the grid as before", async (t) => {
      if (name === "firefox")
        return t.skip("The virtual reader can't parse alternative text in CSS")
      // It leaves generated content out of names unless it's told to read it.
      const reader = fs
        .readFileSync(
          path.join(
            root,
            "node_modules/@guidepup/virtual-screen-reader/lib/esm/index.browser.js",
          ),
          "utf8",
        )
        .replace(/\b\w\.computedStyleSupportsPseudoElements/g, "true")
      const read = async (mode: "bare" | "layer") => {
        await open(page, { mode })
        return page.evaluate(async (reader) => {
          const { virtual }: typeof import("@guidepup/virtual-screen-reader") =
            await import(
              URL.createObjectURL(
                new Blob([reader], { type: "text/javascript" }),
              )
            )
          window.grid.scroller.setAttribute("role", "grid")
          await virtual.start({ container: window.grid.scroller })
          for (let k = 0; k < 24; k++) await virtual.next()
          const log = await virtual.spokenPhraseLog()
          await virtual.stop()
          return log
        }, reader)
      }
      const bare = await read("bare")
      assert.ok(bare.includes("gridcell, Ada Lind 1"), bare.join("\n"))
      assert.deepEqual(await read("layer"), bare)
    })

    if (name === "chromium") {
      const uncutRows = () =>
        page.evaluate(
          () =>
            blocksOf(window.grid.layer!.element).filter(
              (el) => !el.hidden && el.classList.contains("fl-grid"),
            ).length,
        )
      const jump = (top: number) =>
        page.evaluate(async (top) => {
          window.grid.scroller.scrollTop = top
          await window.grid.settle()
        }, top)
      const hasPushes = () =>
        page.evaluate(() =>
          /[\x93-\x9e]\p{Cc}/u.test(window.grid.layer!.element.textContent!),
        )

      const copyAndPaste = async () => {
        await page.keyboard.press("Control+C")
        await page.evaluate(() => {
          const field = document.createElement("textarea")
          field.style.cssText = "position:fixed;top:0"
          document.body.append(field)
          field.focus({ preventScroll: true })
        })
        await page.keyboard.press("Control+V")
        return page.evaluate(() => {
          const field = document.querySelector("textarea")!
          field.remove()
          return field.value
        })
      }

      await t.test("rows stay uncut, with text on the app's text", async () => {
        await open(page)
        assert.ok(await uncutRows())
        assert.ok(await hasPushes())
        await jump(20000)
        assert.ok(await uncutRows())
        await assertAligned(page, "after a jump")
      })

      for (const [label, options, isUncut] of [
        ["right to left", { rtl: true }, false],
        ["rows of many heights", { varying: true }, false],
        ["18 columns", { extraColumns: 12 }, true],
        ["19 columns", { extraColumns: 13 }, false],
        ["text far longer than its cell", { longText: true }, true],
      ] as const)
        await t.test(`rows are cut only when needed, ${label}`, async () => {
          await open(page, options)
          await jump(9000)
          assert.equal((await uncutRows()) > 0, isUncut)
          await assertAligned(page, label)
        })

      await t.test(
        "text follows columns, fonts and pixel density",
        async () => {
          await open(page)
          const restyle = async (label: string, css?: string) => {
            if (css) await page.addStyleTag({ content: css })
            await page.evaluate(() => window.grid.draw())
            await page.evaluate(() => window.grid.settle())
            await assertAligned(page, label)
            await jump(6000)
            await assertAligned(page, `${label}, after a jump`)
            await jump(0)
          }
          await restyle("wider", ".cell:nth-child(2) { width: 230.5px }")
          await restyle("narrower", ".cell:nth-child(2) { width: 120px }")
          await restyle("bigger font", "#scroller { font-size: 16.5px }")
          await restyle(
            "late font",
            `@font-face { font-family: Late; src: local("DejaVu Serif"), local("Liberation Serif") }
          #scroller { font-family: Late, sans-serif }`,
          )
          const cdp = await page.context().newCDPSession(page)
          for (const deviceScaleFactor of [1.5, 1.1, 2]) {
            await cdp.send("Emulation.setDeviceMetricsOverride", {
              width: 1280,
              height: 720,
              deviceScaleFactor,
              mobile: false,
            })
            await restyle(`density ${deviceScaleFactor}`)
          }
          await cdp.send("Emulation.clearDeviceMetricsOverride")
        },
      )

      await t.test("shortened text stays put after a font loads", async () => {
        await open(page)
        const load = async (change: () => unknown) => {
          await page.evaluate(change)
          await page.evaluate(() => window.grid.settle())
        }
        await load(() => {
          const { rows, layer, draw } = window.grid
          rows.forEach((row, i) => {
            if (i % 2) row[1] = `Dr ${row[1]}`
          })
          layer!.reset()
          draw()
        })
        assert.ok(await uncutRows())
        await assertAligned(page, "shortened")
        await load(async () => {
          const font = new FontFace("Unrelated", 'local("DejaVu Sans Mono")')
          document.fonts.add(font)
          await font.load().catch(() => {})
          document.fonts.dispatchEvent(new Event("loadingdone"))
        })
        await assertAligned(page, "after a font loads")
        await load(() => window.grid.layer!.reset())
        await assertAligned(page, "after a reset")
      })

      await t.test("a pinned column follows a long way sideways", async () => {
        await open(page)
        await page.addStyleTag({
          content: `#track { width: 9000px } .row { width: 100% }
          .cell:nth-child(2) { position: sticky; inset-inline-start: 110px; background: #eef }`,
        })
        for (const left of [3000, 7600, 0]) {
          await page.evaluate(async (left) => {
            window.grid.scroller.scrollLeft = left
            await window.grid.settle()
          }, left)
          await assertAligned(page, `at ${left}px`)
        }
      })

      await t.test("a list that drops below the column limit", async () => {
        await open(page, { extraColumns: 14 })
        assert.equal(await uncutRows(), 0)
        for (const count of [10, 15]) {
          await page.evaluate(async (count) => {
            const { rows, layer, draw, settle } = window.grid
            rows.forEach((row, i) => {
              row.length = Math.min(row.length, count)
              while (row.length < count) row.push(`c${row.length - 6}r${i}`)
            })
            layer!.reset()
            draw()
            await settle()
          }, count)
          assert.ok(await uncutRows(), `${count} columns`)
          await assertAligned(page, `${count} columns`)
          await jump(9000)
          await assertAligned(page, `${count} columns, after a jump`)
        }
      })

      await t.test("wrapped text starts where the app draws it", async () => {
        await open(page)
        await page.addStyleTag({
          content:
            ".cell:nth-child(6) { width: 180px; white-space: normal; line-height: 15px }",
        })
        await page.evaluate(() => window.grid.draw())
        await jump(9000)
        assert.ok(await uncutRows())
        const gaps = await page.evaluate(() => window.grid.gaps())
        const wrapped = gaps.filter(({ value }) => value.startsWith("A long"))
        assert.ok(wrapped.length)
        assert.ok(wrapped.every(({ right }) => right > 20))
        assert.deepEqual(
          gaps.filter(
            ({ left, right }) => Math.min(Math.abs(left), Math.abs(right)) > 1,
          ),
          [],
        )
      })

      await t.test("a list that starts hidden", async () => {
        await open(page)
        await page.evaluate(async () => {
          const { layer, scroller, track, rows, draw, settle } = window.grid
          layer!.destroy()
          scroller.style.display = "none"
          window.grid.layer = window.lib.createTextLayer({
            container: track,
            scrollElement: scroller,
            count: rows.length,
            getText: (i) => rows[i],
            rowHeight: 31,
            visibleText: window.appText(),
          })
          await settle()
          scroller.style.display = ""
          draw()
          await settle()
        })
        assert.ok(await uncutRows())
        await assertAligned(page, "shown")
      })

      const crowd = () =>
        page.evaluate(() => {
          const text = document.createTextNode("match")
          const ranges = Array.from({ length: 100_000 }, () => {
            const range = document.createRange()
            range.setEnd(text, 5)
            return range
          })
          Object.assign(window, { ranges })
        })

      await t.test("selecting while Find holds many matches", async () => {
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
        const run = async (isCrowded: boolean) => {
          await open(page)
          if (isCrowded) await crowd()
          const box = (await page.locator("#scroller").boundingBox())!
          await page.mouse.move(box.x + 145, box.y + 2 * 31 + 15)
          await page.mouse.down()
          await page.mouse.move(box.x + 330, box.y + 5 * 31 + 15, { steps: 6 })
          await page.mouse.up()
          const texts = [await copied()]
          for (const key of "Down Down Right Right Left Up Up End Home".split(
            " ",
          )) {
            const name = /End|Home/.test(key) ? key : `Arrow${key}`
            await page.keyboard.press(`Shift+${name}`)
            texts.push(await copied())
          }
          const uncut = await uncutRows()
          const tint = await page.evaluate(() => {
            const block = document.querySelector(
              ".fl-grid:not([hidden]) flrows",
            )
            return (
              block && getComputedStyle(block, "::selection").backgroundColor
            )
          })
          await page.keyboard.press("Control+A")
          texts.push(await copyAndPaste())
          return { texts, uncut, tint }
        }
        const cut = await run(false)
        const crowded = await run(true)
        assert.ok(crowded.uncut)
        assert.equal(crowded.tint, "rgba(0, 0, 0, 0)")
        assert.deepEqual(crowded.texts, cut.texts)
        assert.match(
          cut.texts[0],
          /Lind 2\t2262\.57\txxx2\tPaid\t.*\n21\tAda Lind 3\t.*\n28\tAda Lind 4\t.*\n35\tAda/,
        )
        assert.ok(new Set(cut.texts).size > 8)
        for (const text of crowded.texts)
          assert.doesNotMatch(text, /[^\P{Cc}\t\r\n]/u)
      })

      await t.test("spacing characters stay in the layer", async () => {
        await open(page, { count: 60 })
        assert.ok(await hasPushes())
        const box = (await page.locator("#scroller").boundingBox())!
        await page.mouse.move(box.x + 125, box.y + 2 * 31 + 15)
        await page.mouse.down()
        await page.mouse.move(box.x + 500, box.y + 4 * 31 + 15, { steps: 5 })
        await page.mouse.up()
        const dragged = await copyAndPaste()
        assert.match(dragged, /^[^\t]*2\t2262\.57\txxx2\tPaid\t/)
        assert.doesNotMatch(dragged, /[^\P{Cc}\t\r\n]/u)
        await page.keyboard.press("Control+A")
        const all = await copyAndPaste()
        assert.doesNotMatch(all, /[^\P{Cc}\t\r\n]/u)
        const rows = await page.evaluate(() =>
          window.grid.rows.map((row) => row.join("\t")),
        )
        const lines = new Set(all.split("\n"))
        assert.deepEqual(
          rows.filter((row) => !lines.has(row)),
          [],
        )
      })

      await t.test("Shift+Right skips cells a row no longer has", async () => {
        await open(page)
        await crowd()
        const last = await page.evaluate(async () => {
          const { layer, rows } = window.grid
          rows[2].length = 3
          layer!.update(2)
          await window.grid.settle()
          layer!.select(2, 2, 0, rows[2][2].length)
          return rows[2][2]
        })
        await page.keyboard.press("Shift+ArrowRight")
        assert.ok(await uncutRows())
        const row = await page.evaluate(() => {
          const { focusNode, focusOffset } = getSelection()!
          return window.grid.layer!.rowOf(focusNode!, focusOffset)
        })
        assert.equal(row, 3, last)
      })

      await t.test("Chromium's accessibility tree stays the same", async () => {
        const tree = async (mode: "bare" | "layer") => {
          await open(page, { mode })
          const cdp = await page.context().newCDPSession(page)
          const { nodes } = await cdp.send("Accessibility.getFullAXTree")
          return nodes
            .filter((node) => !node.ignored)
            .map((node) => `${node.role?.value} ${node.name?.value ?? ""}`)
            .filter((line) => !/^(none|generic|InlineTextBox)/.test(line))
        }
        const bare = await tree("bare")
        assert.ok(bare.includes("gridcell Ada Lind 1"))
        assert.deepEqual(await tree("layer"), bare)
      })
    }
  })
}
