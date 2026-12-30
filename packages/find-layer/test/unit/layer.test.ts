// The text layer in real Chromium and Firefox, headless. The browser's find
// match is a live range, so most checks hold a Range across a change and
// assert it still covers the same word.
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { engines, knownIssue } from "./engines.ts"
import { addLayerReaders } from "./layer-dom.ts"
import type { Page } from "playwright"
import type { TextLayer, TextLayerOptions } from "find-layer"
import { serve } from "../../bench/lib.ts"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

// Builds a 2,000-row, three-column layer in the page and returns helpers on window.t.
async function open(
  page: Page,
  suffix = "",
  extra: Partial<
    Pick<
      TextLayerOptions,
      | "count"
      | "groupSize"
      | "columns"
      | "cellPadding"
      | "split"
      | "merge"
      | "searchable"
    >
  > & { variable?: boolean; isCut?: boolean } = {},
) {
  await page.goto(`${base}test/unit/fixture.html${suffix}`)
  await page.waitForFunction(() => window.ready)
  await page.evaluate(
    ({ variable, isCut, ...extra }) => {
      const rows = Array.from({ length: 2000 }, (_, i) => [
        `ID-${i}`,
        `name${i % 7}`,
        `note ${i} word${i}`,
      ])
      const options: TextLayerOptions = {
        container: document.getElementById("track")!,
        scrollElement: document.getElementById("scroller")!,
        count: rows.length,
        getText: (i) => rows[i],
        ...(variable
          ? { getRowStart: (i) => i * 20, getRowSize: () => 20 }
          : { rowHeight: 20 }),
        columns: [0, 120, 240],
        groupSize: 50,
        // Chromium only leaves drawn rows uncut in a layer hidden from screen readers.
        ariaHidden: !isCut,
        ...extra,
      }
      const layer = window.lib.createTextLayer(options)
      document.getElementById("track")!.style.height = rows.length * 20 + "px"
      const scroller = document.getElementById("scroller")!
      const frame = () =>
        new Promise<number>((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        )
      // A range over `word` in row i, found in the layer's text the way find would.
      function rangeOn(word: string) {
        for (const n of textNodesOf(window.t.layer.element)) {
          const re = new RegExp(`(?<![\\w-])${word}(?![\\w-])`)
          const m = re.exec(n.data)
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
    { isCut: !!process.env.CUT, ...extra },
  )
}

async function measureMerging<T>(page: Page, engine: string, measure: () => T) {
  async function run(isSlow: boolean) {
    await open(page)
    // Firefox times ten removals at once.
    const cost = isSlow ? 1 : engine === "firefox" ? 0.04 : 0.5
    await page.evaluate((cost) => {
      // A coarse clock can make a cheap removal look slower than 0.5 ms.
      let time = 0
      performance.now = () => time
      const remove = Text.prototype.remove
      Text.prototype.remove = function () {
        if (this.isConnected) time += cost
        remove.call(this)
      }
    }, cost)
    return page.evaluate(measure)
  }
  return { fast: await run(false), slow: await run(true) }
}

for (const [name, type] of engines) {
  test(name, async (context) => {
    const browser = await type.launch()
    const page = await browser.newPage({
      viewport: { width: 800, height: 600 },
    })
    await addLayerReaders(page)
    const errors: string[] = []
    page.on("pageerror", (e) => errors.push(e.message))
    context.after(() => browser.close())
    const usesFlow =
      name !== "webkit" ||
      (await page.evaluate(() => CSS.supports("display", "grid-lanes")))

    await context.test("wide rows go in smaller groups", async () => {
      await open(page)
      const groups = await page.evaluate(() => {
        t.layer.destroy()
        let cells = 3
        const options: TextLayerOptions = {
          ...t.options,
          count: 1000,
          groupSize: undefined,
          columns: undefined,
          getText: (i) => Array.from({ length: cells }, (_, c) => `r${i}c${c}`),
        }
        const count = (options: TextLayerOptions) => {
          const layer = window.lib.createTextLayer(options)
          const { groups } = layer.stats()
          layer.destroy()
          return groups
        }
        const out: number[] = []
        for (cells of [3, 20, 50, 200, 400]) out.push(count(options))
        out.push(count({ ...options, groupSize: 100 }))
        cells = 3
        const layer = window.lib.createTextLayer(options)
        cells = 200
        layer.reset()
        out.push(layer.stats().groups)
        const word = layer.select(999, 199, 0, 8)?.toString()
        layer.destroy()
        return { out, word }
      })
      assert.deepEqual(groups, {
        out: [10, name === "chromium" ? 67 : 10, 25, 100, 100, 10, 100],
        word: "r999c199",
      })
    })

    await context.test("one append can add many groups", async () => {
      await open(page)
      // Only Chromium rejects 150,000 arguments to splice.
      const next = name === "chromium" ? 150002 : 2002
      const result = await page.evaluate((next) => {
        t.layer.destroy()
        const layer = window.lib.createTextLayer({
          ...t.options,
          count: 2,
          groupSize: 1,
          getText: (i) => `row ${i}`,
        })
        layer.setCount(next)
        const count = layer.count
        const last = layer.select(count - 1, 0, 0, 10)?.toString()
        layer.destroy()
        return { count, last }
      }, next)
      assert.deepEqual(result, { count: next, last: `row ${next - 1}` })
    })

    await context.test(
      "WebKit keeps absolute offsets when page zoom can go undetected",
      { skip: name !== "webkit" },
      async () => {
        await open(page)
        const result = await page.evaluate(() => {
          t.layer.destroy()
          const supports = CSS.supports.bind(CSS)
          CSS.supports = (property: string, value?: string) =>
            value === undefined
              ? supports(property)
              : !(property === "display" && value === "grid-lanes") &&
                supports(property, value)
          const layer = window.lib.createTextLayer(t.options)
          const last = blocksOf(layer.element).at(-1)!
          const position = getComputedStyle(last).position
          layer.destroy()
          return [position, last.style.top]
        })
        assert.deepEqual(result, ["absolute", "39000px"])
      },
    )

    await context.test(
      "WebKit's find scrolls to a match in a list that turns text selection off",
      { skip: name !== "webkit" },
      async () => {
        await open(page)
        const result = await page.evaluate(async () => {
          t.layer.destroy()
          t.scroller.style.webkitUserSelect = "none"
          const layer = window.lib.createTextLayer(t.options)
          await t.frame()
          const isFound = window.find("word1520")
          let top = -1
          for (
            let i = 0;
            i < 60 && (!top || top !== t.scroller.scrollTop);
            i++
          ) {
            top = t.scroller.scrollTop
            await t.frame()
          }
          const out = {
            isFound,
            selected: String(getSelection()),
            row: layer.rowOfSelection(),
            isInView: top <= 30400 && top + t.scroller.clientHeight >= 30420,
          }
          layer.destroy()
          return out
        })
        assert.deepEqual(result, {
          isFound: true,
          selected: "word1520",
          row: 1520,
          isInView: true,
        })
      },
    )

    for (const kind of ["plain", "scaled", "slotted", "fixed", "dialog"])
      await context.test(
        `WebKit's find scrolls the page around a list to its match, ${kind}`,
        { skip: name !== "webkit" },
        async () => {
          await open(page)
          const result = await page.evaluate(async (kind) => {
            t.layer.destroy()
            const pane = document.createElement("div")
            pane.style.cssText = "height:600px;overflow:auto;margin:2000px 0"
            if (kind === "dialog")
              pane.style.cssText += ";position:fixed;inset:0;margin:0"
            if (kind === "scaled") pane.style.transform = "scale(0.5)"
            const space = document.createElement("div")
            space.style.height = "1000px"
            pane.append(space)
            const box = document.createElement("div")
            if (kind === "fixed") box.style.cssText = "position:fixed;top:0"
            t.scroller.replaceWith(pane)
            if (kind === "slotted") {
              const shell = document.createElement("div")
              pane.replaceWith(shell)
              shell.attachShadow({ mode: "open" }).append(pane)
              pane.append(document.createElement("slot"))
              shell.append(box)
            } else pane.append(box)
            box.append(t.scroller)
            pane.scrollTop = 100
            const layer = window.lib.createTextLayer(t.options)
            await t.frame()
            const isFound = window.find("word1520")
            for (let i = 0; i < 10; i++) await t.frame()
            const match = getSelection()!.getRangeAt(0).getBoundingClientRect()
            const view = pane.getBoundingClientRect()
            layer.destroy()
            return {
              isFound,
              isInPane: match.top >= view.top && match.bottom <= view.bottom,
              isInWindow: match.top >= 0 && match.bottom <= innerHeight,
              scrolled: [pane.scrollTop !== 100, scrollY > 0],
            }
          }, kind)
          const isMoved = kind !== "fixed"
          assert.deepEqual(result, {
            isFound: true,
            isInPane: isMoved,
            isInWindow: true,
            scrolled: [isMoved, isMoved && kind !== "dialog"],
          })
        },
      )

    await context.test(
      "fixed-height groups keep their offsets until the host unmounts",
      async () => {
        await open(page, "", { groupSize: 1 })
        const result = await page.evaluate(() => {
          const { layer, scroller } = t
          const last = blocksOf(layer.element).at(-1)!
          const position = getComputedStyle(last).position
          const top =
            last.getBoundingClientRect().top -
            layer.element.getBoundingClientRect().top
          scroller.remove()
          layer.destroy()
          return { position, top, removed: !layer.element.parentNode }
        })
        assert.deepEqual(result, {
          position: usesFlow ? "relative" : "absolute",
          top: 1999 * 20,
          removed: true,
        })
      },
    )

    // WebKit walks these runs for every group it detaches, and Chromium for every
    // group it moves. Most frameworks remove the list before they destroy the
    // layer.
    for (const kind of ["varying", "fractional", "zoomed", "zoomed back"])
      await context.test(
        `runs of absolute groups stay short (${kind})`,
        { skip: name === "firefox" },
        async () => {
          await open(page)
          const result = await page.evaluate(async (kind) => {
            t.layer.destroy()
            const height = kind === "fractional" ? 20.4 : 20
            const sizes = Array.from({ length: 6000 }, (_, i) =>
              kind === "varying" ? 18.37 + ((i * 7) % 13) : height,
            )
            let starts: number[] = []
            const measure = () => {
              let start = 0
              starts = sizes.map((size) => (start += size) - size)
            }
            measure()
            const groupSize =
              kind === "varying" || navigator.vendor === "Google Inc." ? 1 : 2
            const layer = window.lib.createTextLayer({
              ...t.options,
              count: sizes.length,
              groupSize,
              getText: (i) => [`row ${i}`, "note"],
              ...(kind === "varying"
                ? {
                    rowHeight: undefined,
                    getRowStart: (i) => starts[i],
                    getRowSize: (i) => sizes[i],
                  }
                : { rowHeight: height }),
            })
            const root = document.documentElement
            if (kind.startsWith("zoomed")) root.style.zoom = "1.1"
            await t.frame()
            layer.sync()
            if (kind === "zoomed back") root.style.zoom = ""
            await t.frame()
            layer.sync()
            const zoom = kind === "zoomed" ? 1.1 : 1
            const read = () => {
              const { top } = layer.element.getBoundingClientRect()
              let row = 0
              let drift = 0
              let run = 0
              let longest = 0
              let breaks = 0
              const blocks = layer.element.querySelector("flbreak")
                ? layer.element.children
                : blocksOf(layer.element)
              for (const el of blocks) {
                if (el.classList.contains("fl-ruler")) continue
                if (getComputedStyle(el).position !== "absolute") {
                  run = 0
                  breaks++
                  continue
                }
                longest = Math.max(longest, ++run)
                const box = el.getBoundingClientRect()
                drift = Math.max(
                  drift,
                  Math.abs(box.top - top - starts[row] * zoom),
                )
                row += textOf(el).split("\n").length
              }
              return { row, drift, longest, breaks }
            }
            const last = layer.select(5999, 0, 0, 8)!
            const mounted = read()
            // A log that keeps its length keeps its breaks, too.
            for (let i = 0; i < 1000; i++) {
              sizes.push(height, height)
              sizes.splice(0, 2)
              measure()
              layer.setCount(6002)
              layer.remove(0, 2)
            }
            const scrolled = read()
            const text = last.toString()
            sizes.splice(1, 3998)
            measure()
            layer.remove(1, 3998)
            const removed = read()
            root.style.zoom = ""
            t.scroller.remove()
            layer.destroy()
            return { mounted, scrolled, removed, text, groupSize }
          }, kind)
          for (const [state, rows] of [
            [result.mounted, 6000],
            [result.scrolled, 6000],
            [result.removed, 2002],
          ] as const) {
            assert.equal(state.row, rows)
            assert.ok(state.drift < 0.1, `${state.drift}px off`)
            assert.ok(state.longest <= 100, `${state.longest} in a row`)
            assert.ok(
              state.breaks <= rows / result.groupSize / 100 + 1,
              `${state.breaks} breaks`,
            )
          }
          assert.equal(result.text, "row 5999")
        },
      )

    await context.test(
      "a track past the native Find limit warns once per layer",
      async () => {
        await open(page)
        const warnings = await page.evaluate(() => {
          const messages: string[] = []
          const warn = console.warn
          const ratio = Object.getOwnPropertyDescriptor(
            window,
            "devicePixelRatio",
          )
          console.warn = (text) => messages.push(text)
          try {
            let height = 2 ** 24
            const makeLayer = (count: number) =>
              window.lib.createTextLayer({
                ...t.options,
                count,
                getRowSize: () => height,
                getRowStart: (i) => i * height,
              })
            const layer = makeLayer(1)
            const safe = messages.length
            layer.setCount(2)
            layer.measure()
            layer.reset()
            layer.destroy()
            const growth = messages.length
            const initial = window.lib.createTextLayer({
              ...t.options,
              count: 2,
              rowHeight: height,
            })
            initial.destroy()
            const fixed = messages.length
            const resized = makeLayer(1)
            height++
            resized.measure()
            resized.destroy()
            const measured = messages.length
            height = 2 ** 23 + 1
            const zoomed = makeLayer(1)
            const normal = messages.length
            Object.defineProperty(window, "devicePixelRatio", {
              configurable: true,
              value: 2,
            })
            window.dispatchEvent(new Event("resize"))
            zoomed.destroy()
            return { safe, growth, fixed, measured, normal, messages }
          } finally {
            if (ratio) Object.defineProperty(window, "devicePixelRatio", ratio)
            else Reflect.deleteProperty(window, "devicePixelRatio")
            console.warn = warn
          }
        })
        assert.equal(warnings.safe, 0)
        assert.equal(warnings.growth, 1)
        assert.equal(warnings.fixed, 2)
        assert.equal(warnings.measured, 3)
        assert.equal(warnings.normal, 3)
        assert.equal(warnings.messages.length, 4)
        assert.match(warnings.messages[0], /33554432px.*wrong row/)
        assert.match(warnings.messages[1], /33554432px/)
        assert.match(warnings.messages[2], /16777217px/)
      },
    )

    await context.test(
      "the Find limit includes a leading header and CSS zoom when scrolled",
      async () => {
        await open(page)
        const result = await page.evaluate(() => {
          const { options, scroller } = t
          const warn = console.warn
          let warnings = 0
          console.warn = () => warnings++
          try {
            options.container.style.marginTop = "100px"
            const layer = window.lib.createTextLayer({
              ...options,
              count: 1,
              rowHeight: 2 ** 24,
            })
            layer.destroy()
            const header = warnings
            options.container.style.marginTop = ""
            scroller.style.zoom = "2"
            const list = window.lib.createTextLayer({
              ...options,
              count: 8,
              rowHeight: 1000000,
            })
            scroller.scrollTop = 7000000
            list.sync()
            const scrolled = warnings
            list.setCount(9)
            list.sync()
            list.destroy()
            return { header, scrolled, warnings, zoom: scroller.currentCSSZoom }
          } finally {
            console.warn = warn
          }
        })
        assert.equal(result.header, 1)
        assert.equal(result.scrolled, 1)
        if (result.zoom === 2) assert.equal(result.warnings, 2)
      },
    )

    // iOS enlarges text in wide blocks without a fixed height, as rows inside a
    // shared parent are until shown. Only Chromium parses the property here.
    await context.test(
      "rows inside a shared parent opt out of text autosizing",
      { skip: name !== "chromium" },
      async () => {
        await open(page)
        const out = await page.evaluate(() => {
          t.layer.destroy()
          t.layer = window.lib.createTextLayer({
            container: t.options.container,
            scrollElement: t.scroller,
            count: 500,
            getText: (i) => `row${i}end`,
            groupSize: 1,
            getRowStart: (i) => i * 20,
            getRowSize: () => 20,
          })
          const group = t.rangeOn("row400end").startContainer.parentElement!
          const adjust = () =>
            getComputedStyle(group).getPropertyValue("text-size-adjust")
          const hidden = adjust()
          group.parentElement!.removeAttribute("hidden")
          const parentShown = adjust()
          t.layer.select(400, 0, 0, 3)
          t.scroller.scrollTop = 400 * 20
          t.layer.sync()
          return {
            shared: group.parentElement !== t.layer.element,
            hidden,
            parentShown,
            shown: group.hidden ? "hidden" : adjust(),
          }
        })
        assert.deepEqual(out, {
          shared: true,
          hidden: "100%",
          parentShown: "100%",
          shown: "auto",
        })
      },
    )

    await context.test(
      "single-row groups measure offscreen rows when shown or found",
      async () => {
        await open(page)
        await page.addStyleTag({
          content: ".fl-layer .fl-group { white-space: normal }",
        })
        const result = await page.evaluate(() => {
          t.layer.destroy()
          let height = 20
          let reads = 0
          const reveals: number[] = []
          const start = (i: number) => i * height + Math.floor(i / 2)
          const layer = window.lib.createTextLayer({
            container: t.options.container,
            scrollElement: t.scroller,
            count: 2000,
            getText: (i) => `word${i}`,
            groupSize: 1,
            getRowStart: start,
            getRowSize(i) {
              reads++
              return start(i + 1) - start(i)
            },
            onReveal: (detail) => reveals.push(detail.groupStart),
          })
          t.layer = layer
          const build = reads
          const match = t.rangeOn("word1521")
          const node = match.startContainer
          const group = node.parentElement!
          const style = getComputedStyle(group)
          const offscreen = [style.position, style.whiteSpace]
          t.scroller.scrollTop = start(1521)
          layer.sync()
          const visible = [style.position, style.whiteSpace]
          t.scroller.scrollTop = 0
          layer.sync()
          height = 32
          reads = 0
          layer.measure()
          const resize = reads
          group.dispatchEvent(new Event("beforematch", { bubbles: true }))
          const top = group.style.top
          const strut = group.querySelector<HTMLElement>(".fl-st")?.style.height
          const selected = layer.select(801, 0, 0, 7)!
          return {
            build,
            resize,
            offscreen,
            visible,
            reveals,
            top,
            strut,
            match: match.toString(),
            sameNode: node === match.startContainer,
            selected: selected.toString(),
            selectedTop: selected.startContainer.parentElement!.style.top,
            hidden:
              !!selected.startContainer.parentElement!.closest("[hidden]"),
          }
        })
        assert.ok(result.build < 100, JSON.stringify(result))
        assert.ok(result.resize < 100, JSON.stringify(result))
        assert.deepEqual(result.offscreen, ["static", "nowrap"])
        assert.deepEqual(result.visible, ["absolute", "normal"])
        assert.deepEqual(result.reveals, [1521])
        assert.equal(result.top, "49432px")
        assert.equal(result.strut, "33px")
        assert.equal(result.match, "word1521")
        assert.equal(result.sameNode, true)
        assert.equal(result.selected, "word801")
        assert.equal(result.selectedTop, "26032px")
        assert.equal(result.hidden, false)
      },
    )

    await context.test(
      "individual rows stay in order through boundary edits and reset",
      async () => {
        await open(page)
        const result = await page.evaluate(() => {
          t.layer.destroy()
          const rows = Array.from({ length: 350 }, (_, i) => `word${i}`)
          const layer = window.lib.createTextLayer({
            container: t.options.container,
            scrollElement: t.scroller,
            count: rows.length,
            getText: (i) => rows[i],
            groupSize: 1,
            getRowStart: (i) => i * 30,
            getRowSize: () => 30,
          })
          t.layer = layer
          const match = t.rangeOn("word310")
          const node = match.startContainer
          for (const i of [100, 42, 0, 353]) {
            rows.splice(i, 0, "new", "rows", "here")
            layer.insert(i, 3)
          }
          rows.splice(37, 217)
          layer.remove(37, 217)
          rows.push("tail")
          layer.setCount(rows.length)
          const row = layer.rowOf(node)
          t.scroller.scrollTop = row! * 30
          layer.sync()
          const inOrder = textOf(layer.element) === rows.join("")
          const sameNode = node === match.startContainer
          const top = node.parentElement!.style.top
          const visible = !node.parentElement!.closest("[hidden]")
          layer.reset(3)
          return {
            inOrder,
            sameNode,
            row,
            expected: rows.indexOf("word310"),
            top,
            visible,
            reset: textOf(layer.element) === rows.slice(0, 3).join(""),
          }
        })
        assert.equal(result.inOrder, true)
        assert.equal(result.sameNode, true)
        assert.equal(result.row, result.expected)
        assert.equal(result.top, result.expected * 30 + "px")
        assert.equal(result.visible, true)
        assert.equal(result.reset, true)
      },
    )

    await context.test(
      "inserts inside one parent keep the original ranges and hide the new rows together",
      async () => {
        await open(page)
        const out = await page.evaluate(() => {
          t.layer.destroy()
          const rows = Array.from({ length: 400 }, (_, i) => `row-${i}`)
          const layer = window.lib.createTextLayer({
            container: t.options.container,
            scrollElement: t.scroller,
            count: rows.length,
            getText: (i) => rows[i],
            groupSize: 1,
            getRowStart: (i) => i * 20,
            getRowSize: () => 20,
          })
          t.layer = layer
          const range = t.rangeOn("row-173")
          const node = range.startContainer
          for (let i = 0; i < 202; i++) {
            rows.splice(150, 0, "inserted" + i)
            layer.insert(150)
          }
          const inOrder = textOf(layer.element) === rows.join("")
          const selected = layer.select(152, 0, 0, 11)!
          const group = selected.startContainer.parentElement!
          const parent = group.parentElement!
          const visible = !group.closest("[hidden]")
          const text = selected.toString()
          const shifted = layer.rowOf(node)
          const groupSize = parent.childElementCount
          t.scroller.scrollTop = 152 * 20
          layer.sync()
          getSelection()!.removeAllRanges()
          t.scroller.scrollTop = 0
          layer.sync()
          const hidden = parent.hidden && parent.parentElement!.hidden
          rows.splice(150, 202)
          layer.remove(150, 202)
          return {
            inOrder,
            text,
            visible,
            shifted,
            groupSize,
            hidden: !!hidden,
            removed: !parent.isConnected,
            original:
              range.startContainer === node && range.toString() === "row-173",
            restored:
              layer.rowOf(node) === 173 &&
              textOf(layer.element) === rows.join(""),
          }
        })
        assert.deepEqual(out, {
          inOrder: true,
          text: "inserted199",
          visible: true,
          shifted: 375,
          groupSize: 100,
          hidden: true,
          removed: true,
          original: true,
          restored: true,
        })
      },
    )

    await context.test(
      "Find centers a row revealed from inside a shared parent",
      { skip: name !== "webkit" },
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          t.layer.destroy()
          const count = 1000
          const starts = [0]
          for (let i = 0; i < count; i++)
            starts.push(starts[i] + 20 + (i % 3) * 20)
          t.options.container.style.height = starts[count] + "px"
          t.layer = window.lib.createTextLayer({
            container: t.options.container,
            scrollElement: t.scroller,
            count,
            getText: (i) => `row${i}end`,
            groupSize: 1,
            getRowStart: (i) => starts[i],
            getRowSize: (i) => starts[i + 1] - starts[i],
          })
          const landings = []
          for (const row of [499, 650, 500, 301]) {
            const range = t.rangeOn(`row${row}end`)
            const group = range.startContainer.parentElement!
            const parent = group.parentElement!
            const shared = parent.hidden && parent !== t.layer.element
            getSelection()!.removeAllRanges()
            getSelection()!.addRange(range)
            // WebKit reveals the selected match from the innermost element out.
            for (const el of [group, parent]) {
              el.dispatchEvent(new Event("beforematch", { bubbles: true }))
              el.removeAttribute("hidden")
            }
            await new Promise((r) =>
              requestAnimationFrame(() => requestAnimationFrame(r)),
            )
            const middle = (starts[row] + starts[row + 1]) / 2
            const word = getSelection()!.getRangeAt(0).getBoundingClientRect()
            const top =
              t.options.container.getBoundingClientRect().top + starts[row]
            landings.push({
              shared,
              text: getSelection()!.toString(),
              offCenter: Math.round(
                t.scroller.scrollTop + t.scroller.clientHeight / 2 - middle,
              ),
              onRow:
                word.top >= top - 1 &&
                word.bottom <= top + starts[row + 1] - starts[row] + 1,
            })
          }
          return landings
        })
        assert.deepEqual(
          out,
          [499, 650, 500, 301].map((row) => ({
            shared: true,
            text: `row${row}end`,
            offCenter: 0,
            onRow: true,
          })),
        )
      },
    )

    await context.test(
      "lazy merging bounds single-column rows of different heights",
      async () => {
        const { fast, slow } = await measureMerging(page, name, () => {
          t.layer.destroy()
          const count = 10000
          const starts = [0]
          const sizes = [20, 24, 28]
          const size = (i: number) => sizes[i % sizes.length]
          for (let i = 0; i < count; i++) starts.push(starts[i] + size(i))
          t.options.container.style.height = starts[count] + "px"
          const idle: IdleRequestCallback[] = []
          window.requestIdleCallback = (fn) => idle.push(fn)
          t.layer = window.lib.createTextLayer({
            container: t.options.container,
            scrollElement: t.scroller,
            count,
            getText: (i) => `word${i}`,
            getRowStart: (i) => starts[i],
            getRowSize: size,
            groupSize: 100,
            maxSplitRows: 100,
          })
          const range = t.rangeOn("word42")
          for (let i = 0; i < count; i += 100) {
            t.scroller.scrollTop = starts[i] + 100
            t.layer.sync()
          }
          for (const run of idle)
            run({ timeRemaining: () => 50, didTimeout: false })
          return {
            ...t.layer.stats(),
            hidden: blocksOf(t.layer.element).filter(
              (el) => el.hidden && el.querySelector(".fl-st"),
            ).length,
            text: range.toString(),
          }
        })
        assert.equal(fast.hidden, 0, JSON.stringify(fast))
        assert.equal(fast.splitRows, 100)
        assert.equal(fast.nodes, name === "webkit" ? 10200 : 399)
        assert.equal(fast.text, "word42")
        assert.equal(slow.splitRows, 10000)
      },
    )

    for (const [start, size] of [
      [0, 20],
      [undefined, undefined],
    ])
      await context.test(
        `rows show while new ones start at ${start} in the list`,
        async () => {
          await open(page)
          const out = await page.evaluate(
            async ([start, size]) => {
              t.layer.destroy()
              const track = t.options.container
              track.style.height = "2060px"
              const layer = window.lib.createTextLayer({
                ...t.options,
                count: 100,
                rowHeight: 20,
                getRowStart: (i) => (i < 100 ? i * 20 : start!),
                getRowSize: (i) => (i < 100 ? 20 : size!),
              })
              t.layer = layer
              layer.insert(100, 3)
              const top = track.getBoundingClientRect().top
              const tops: number[] = []
              for (const row of [40, 102]) {
                t.scroller.scrollTop = row * 20 - 40
                await t.frame()
                const box = layer.select(row, 0, 0, 2)!.getBoundingClientRect()
                const moved = track.getBoundingClientRect().top - top
                tops.push(Math.floor((box.top - top - moved) / 20))
              }
              return { height: layer.element.offsetHeight, tops }
            },
            [start, size],
          )
          assert.deepEqual(out, { height: 2060, tops: [40, 102] })
        },
      )

    await context.test(
      "a list whose rows all start at 0 reads each start a few times",
      async () => {
        await open(page)
        const out = await page.evaluate(() => {
          t.layer.destroy()
          let reads = 0
          t.layer = window.lib.createTextLayer({
            ...t.options,
            count: 2000,
            groupSize: 1,
            columns: [0, 100],
            getText: (i) => [`row ${i}`, "b"],
            getRowStart: () => (reads++, 0),
            getRowSize: () => 20,
          })
          const built = reads
          t.layer.measure()
          return {
            height: t.layer.element.offsetHeight,
            isLinear: built < 2000 * 50 && reads < 2000 * 100,
          }
        })
        assert.deepEqual(out, { height: 40000, isLinear: true })
      },
    )

    await context.test(
      "rows with struts and column spacers count once across edits",
      async () => {
        await open(page, "", { variable: true, count: 45, merge: "never" })
        const totals = await page.evaluate(() => {
          const counts = [t.layer.stats().splitRows]
          t.layer.sync()
          t.layer.insert(2)
          counts.push(t.layer.stats().splitRows)
          t.layer.remove(3, 2)
          counts.push(t.layer.stats().splitRows)
          return counts
        })
        assert.deepEqual(totals, [45, 46, 44])
      },
    )

    await context.test(
      "updating the last row after removing its neighbor",
      async () => {
        await open(page, "", { variable: true, count: 2 })
        const result = await page.evaluate(() => {
          t.rows.splice(1, 1)
          t.layer.remove(1)
          t.rows[0] = ["x", "y", "z"]
          t.layer.update(0)
          t.options.getRowSize = () => 32
          t.layer.measure()
          return {
            text: textOf(t.layer.element),
            heights: Array.from(
              blocksOf(t.layer.element)[0].querySelectorAll<HTMLElement>(
                ".fl-st",
              ),
              (el) => el.style.height,
            ),
            extra: !!t.layer.select(0, 3, 0, 1),
          }
        })
        assert.deepEqual(result, {
          text: "x\ty\tz",
          heights: ["32px"],
          extra: false,
        })
      },
    )

    await context.test(
      "an empty first row stays editable on its own",
      async () => {
        for (const variable of [false, true]) {
          await open(page, "", { variable, count: 2 })
          const text = await page.evaluate(() => {
            t.rows[0] = [""]
            t.layer.reset()
            t.rows.splice(1, 1)
            t.layer.remove(1)
            t.rows[0] = ["filled"]
            t.layer.update(0)
            return textOf(t.layer.element)
          })
          assert.equal(text.trimEnd(), "filled")
        }
      },
    )

    await context.test(
      "a hidden variable-height group can merge after an insertion",
      async () => {
        const { fast, slow } = await measureMerging(page, name, () => {
          const { layer, options, scroller } = t
          layer.destroy()
          const idle: IdleRequestCallback[] = []
          window.requestIdleCallback = (fn) => idle.push(fn)
          const list = window.lib.createTextLayer({
            ...options,
            count: 150,
            getText: String,
            getRowStart: (i) => i * 20,
            getRowSize: () => 20,
            maxSplitRows: 70,
          })
          scroller.scrollTop = 2200
          list.sync()
          list.insert(10)
          for (const run of idle)
            run({ timeRemaining: () => 50, didTimeout: false })
          const first = blocksOf(list.element)[0]
          return [first.childNodes.length, list.stats().splitRows]
        })
        assert.deepEqual(fast, [name === "webkit" ? 51 : 1, 50])
        assert.deepEqual(slow, [102, 101])
      },
    )

    await context.test(
      "merging waits while many live ranges make it slow",
      async () => {
        await open(page, "", { isCut: true })
        const merged = await page.evaluate((count) => {
          const { layer, options, scroller } = t
          const ranges: Range[] = []
          const match = (text: Text) => {
            for (let i = 0; i < count; i++) {
              const range = document.createRange()
              range.setStart(text, 0)
              ranges.push(range)
            }
          }
          layer.destroy()
          const idle: IdleRequestCallback[] = []
          window.requestIdleCallback = (fn) => idle.push(fn)
          const splitAfterIdle = (hasMatches = false) => {
            idle.length = 0
            scroller.scrollTop = 0
            const list = window.lib.createTextLayer({
              ...options,
              maxSplitRows: 50,
            })
            scroller.scrollTop = 2200
            list.sync()
            scroller.scrollTop = 4400
            list.sync()
            if (hasMatches) match(textNodesOf(list.element)[0])
            const before = list.stats().splitRows
            for (const run of idle.splice(0))
              run({ timeRemaining: () => 50, didTimeout: false })
            const after = list.stats().splitRows
            list.destroy()
            return after < before
          }
          // Only the run with live ranges needs the real removal time.
          const now = performance.now
          performance.now = () => 0
          const quiet = splitAfterIdle()
          performance.now = now
          const inList = splitAfterIdle(true)
          ranges.length = 0
          match(document.body.appendChild(document.createTextNode("match")))
          return {
            quiet,
            inList,
            onPage: splitAfterIdle(),
            held: ranges.length,
          }
        }, 200000)
        assert.deepEqual(merged, {
          quiet: true,
          inList: false,
          onPage: false,
          held: 200000,
        })
      },
    )

    if (name === "chromium") {
      await context.test(
        "idle splitting resumes on the surviving rows after a prefix removal",
        async () => {
          await open(page, "", {
            count: 100,
            groupSize: 100,
            isCut: true,
          })
          const split = await page.evaluate(() => {
            const { options, rows } = t
            t.layer.destroy()
            const idle: IdleRequestCallback[] = []
            window.requestIdleCallback = (fn) => idle.push(fn)
            const layer = window.lib.createTextLayer(options)
            let steps = 10
            idle.shift()!({
              timeRemaining: () => (--steps > 0 ? 50 : 0),
              didTimeout: false,
            })
            rows.splice(0, 50)
            layer.remove(0, 50)
            for (const run of idle)
              run({ timeRemaining: () => 50, didTimeout: false })
            return layer.stats().splitRows
          })
          assert.equal(split, 50)
        },
      )
    }

    for (const [variable, split, isCut] of [
      [false, "view", false],
      [false, "view", true],
      [false, "all", true],
      [true, "view", true],
      [true, "all", true],
    ] as const) {
      await context.test(
        `random edits preserve rows, split counts and a live range (variable=${variable}, split=${split}, isCut=${isCut})`,
        async () => {
          await open(page, "", {
            variable,
            split,
            isCut,
            count: 300,
            groupSize: 10,
          })
          await page.evaluate(() => {
            const { layer, rows, scroller } = t
            rows.length = layer.count
            const anchor = rows[150]
            const match = t.rangeOn("word150")
            const seed = 17
            let state = seed
            function random(n: number) {
              state = (Math.imul(state, 1664525) + 1013904223) >>> 0
              return Math.floor((state / 2 ** 32) * n)
            }
            let id = rows.length
            function row() {
              const key = id++
              return Array.from(
                { length: 1 + random(random(20) ? 3 : 5) },
                (_, c) =>
                  `r${key}c${c}` +
                  (random(60) ? "" : ["\x85", "y".repeat(1200)][random(2)]),
              )
            }
            for (let step = 0; step < 400; step++) {
              const i = random(rows.length)
              const n = 1 + random(4)
              const op = random(5)
              try {
                if (op === 0) {
                  rows.splice(i, 0, ...Array.from({ length: n }, row))
                  layer.insert(i, n)
                } else if (op === 1 && !rows.slice(i, i + n).includes(anchor)) {
                  rows.splice(i, n)
                  layer.remove(i, n)
                } else if (op === 2 && rows[i] !== anchor) {
                  rows[i] = row()
                  layer.update(i)
                } else if (op === 3) {
                  scroller.scrollTop = i * 20
                  layer.sync()
                } else {
                  const c = random(rows[i].length)
                  const value = rows[i][c]
                  if (layer.select(i, c, 0, value.length)?.toString() !== value)
                    throw new Error(`wrong cell ${c}`)
                }
                const groups = blocksOf(layer.element)
                let index = 0
                let splitRows = 0
                for (const group of groups) {
                  let row = 0
                  let lastSplit = -1
                  let struts = 0
                  const body = group.querySelector("flrows") ?? group
                  for (const node of body.childNodes) {
                    if (group.classList.contains("fl-grid")) break
                    if (node.nodeType === Node.TEXT_NODE) {
                      row += node.textContent!.split("\n").length - 1
                      continue
                    }
                    if ((node as Element).classList.contains("fl-st")) {
                      if (
                        struts++ !== row ||
                        (node.nextSibling &&
                          !node.nextSibling.textContent?.startsWith("\n"))
                      )
                        throw new Error(`misplaced strut at ${index + row}`)
                    }
                    if (row !== lastSplit) {
                      lastSplit = row
                      splitRows++
                    }
                  }
                  if (struts && struts !== row + 1)
                    throw new Error(`${struts} struts for ${row + 1} rows`)
                  // Rows of a grid block are filled up with empty cells.
                  for (const line of textOf(group).split("\n")) {
                    if (line.trimEnd() !== rows[index]?.join("\t"))
                      throw new Error(
                        `row ${index}: ${line} instead of ${rows[index]}`,
                      )
                    index++
                  }
                }
                if (index !== rows.length || match.toString() !== "word150")
                  throw new Error(`${index} rows, match "${match}"`)
                const total = layer.stats().splitRows
                if (total !== splitRows)
                  throw new Error(`${total} split rows, counted ${splitRows}`)
              } catch (error) {
                throw new Error(
                  `seed ${seed}, step ${step}, op ${op}, row ${i}: ${error}`,
                  { cause: error },
                )
              }
            }
          })
        },
      )
    }

    await context.test(
      "dropping cells removes their tabs without moving nearby matches",
      async () => {
        await open(page, "", { isCut: true })
        const out = await page.evaluate(() => {
          const kept = t.rangeOn("ID-2")
          const neighbor = t.rangeOn("word3")
          const split = t.layer.stats().splitRows
          for (const i of [2, 802]) {
            t.rows[i] = [`ID-${i}`]
            t.layer.update(i)
          }
          const after = t.layer.stats().splitRows
          const updated = textOf(t.layer.element)
          const matches = [kept.toString(), neighbor.toString()]
          const cell = t.layer.select(2, 1, 0, 1)
          t.layer.reset()
          return {
            matches,
            removed: !cell,
            delta: split - after,
            same: updated === textOf(t.layer.element),
          }
        })
        assert.deepEqual(out, {
          matches: ["ID-2", "word3"],
          removed: true,
          delta: 1,
          same: true,
        })
      },
    )

    await context.test(
      "a hidden row can regain its column spacers",
      async () => {
        await open(page, "?apple", { merge: "never" })
        const left = await page.evaluate(() => {
          t.rows[2] = ["ID-2"]
          t.layer.update(2)
          t.scroller.scrollTop = 2000
          t.layer.sync()
          t.rows[2].push("restored")
          t.layer.update(2)
          t.scroller.scrollTop = 0
          t.layer.sync()
          const base = t.layer.element.getBoundingClientRect().left
          return Math.round(
            t.rangeOn("restored").getBoundingClientRect().left - base,
          )
        })
        assert.equal(left, 120)
      },
    )

    await context.test(
      "an edit doesn't read its block's text once per row above it",
      { skip: name === "webkit" && "WebKit keeps a text node for each row" },
      async () => {
        await open(page)
        const reads = await page.evaluate(() => {
          const data = Object.getOwnPropertyDescriptor(
            CharacterData.prototype,
            "data",
          )!
          let reads = 0
          Object.defineProperty(CharacterData.prototype, "data", {
            ...data,
            get() {
              reads++
              return data.get!.call(this)
            },
          })
          t.rows[1949][1] = "edited"
          t.layer.update(1949)
          Object.defineProperty(CharacterData.prototype, "data", data)
          return reads
        })
        assert.ok(reads < 20, `${reads} reads`)
      },
    )

    await context.test("searchable can omit the only column", async () => {
      await open(page)
      const result = await page.evaluate(() => {
        t.layer.destroy()
        return [false, true].map((array) => {
          const layer = window.lib.createTextLayer({
            ...t.options,
            count: 2,
            getText: (i) => (array ? [`secret ${i}`] : `secret ${i}`),
            searchable: [false],
          })
          layer.update(0)
          layer.insert(2)
          const text = textOf(layer.element)
          const selected = !!layer.select(1, 0, 0, 6)
          layer.destroy()
          return { text, selected }
        })
      })
      for (const row of result)
        assert.deepEqual(row, { text: "\n\n", selected: false })
    })

    await context.test(
      "loading rows into an empty layer reads each row once",
      async () => {
        await open(page)
        const reads = await page.evaluate(() => {
          let reads = 0
          t.options.getText = (i) => (reads++, t.rows[i])
          t.layer.destroy()
          t.layer = window.lib.createTextLayer({ ...t.options, count: 0 })
          reads = 0
          t.layer.insert(0, t.rows.length)
          return reads
        })
        assert.equal(reads, 2000)
      },
    )

    await context.test(
      "a match's range survives scrolling far away and back",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          const r = t.rangeOn("word1500")
          for (const f of [0.1, 0.9, 0.5, 0.75, 0.2, 0.99, 0]) {
            t.scroller.scrollTop = t.scroller.scrollHeight * f
            await t.frame()
          }
          t.scroller.scrollTop = 1500 * 20
          await t.frame()
          return {
            text: r.toString(),
            collapsed: r.collapsed,
            row: t.layer.rowOf(r.startContainer, r.startOffset),
            stats: t.layer.stats(),
          }
        })
        assert.equal(out.text, "word1500")
        assert.equal(out.collapsed, false)
        assert.equal(out.row, 1500)
        assert.equal(out.stats.splitRows > 0, name !== "chromium")
      },
    )

    await context.test(
      "a match's range survives its group being merged back",
      async () => {
        await page.goto("about:blank")
        await open(page)
        const out = await page.evaluate(async () => {
          t.layer.destroy()
          const layer = window.lib.createTextLayer({
            container: document.getElementById("track")!,
            scrollElement: t.scroller,
            count: t.rows.length,
            getText: (i) => t.rows[i],
            rowHeight: 20,
            columns: [0, 120, 240],
            groupSize: 50,
            maxSplitRows: 10,
            merge: "eager",
          })
          t.layer = layer
          t.scroller.scrollTop = 100 * 20
          await t.frame()
          const r = t.rangeOn("word105")
          const splitGroup = r.startContainer.parentElement!
          const nodesBefore = splitGroup.childNodes.length
          t.scroller.scrollTop = 1800 * 20
          await t.frame()
          return {
            text: r.toString(),
            row: layer.rowOf(r.startContainer, r.startOffset),
            nodesBefore,
            nodesAfter: splitGroup.childNodes.length,
          }
        })
        assert.equal(out.text, "word105")
        assert.equal(out.row, 105)
        assert.ok(out.nodesBefore > 1)
        assert.equal(out.nodesAfter, name === "webkit" ? 101 : 1)
      },
    )

    await context.test("cells line up with their columns", async () => {
      await open(page)
      const lefts = await page.evaluate(async () => {
        t.scroller.scrollTop = 300 * 20
        await t.frame()
        const base = t.layer.element.getBoundingClientRect().left
        const out = []
        for (const row of [300, 301, 305]) {
          for (const cell of [0, 1, 2]) {
            const r = t.layer.select(row, cell, 0, 2)!
            out.push(Math.round(r.getBoundingClientRect().left - base))
          }
        }
        return out
      })
      for (let i = 0; i < lefts.length; i += 3)
        assert.deepEqual(lefts.slice(i, i + 3), [0, 120, 240])
    })

    for (const dir of ["ltr", "rtl"])
      for (const style of [
        "padding: 0",
        "padding-inline-start: 24px",
        "padding-inline-end: 24px",
        "border-inline-start: 3px solid",
        "border: 3px solid; padding-inline: 24px 10px",
      ])
        await context.test(
          `cells line up in ${dir} blocks with ${style}`,
          async () => {
            await open(page)
            await page.addStyleTag({ content: `.fl-group { ${style} }` })
            const starts = await page.evaluate(async (dir) => {
              document.getElementById("track")!.dir = dir
              t.layer.reset()
              await t.frame()
              return t.rows[3].map((text, cell) => {
                const box = t.layer
                  .select(3, cell, 0, text.length)!
                  .getBoundingClientRect()
                return dir === "rtl" ? -box.right : box.left
              })
            }, dir)
            assert.deepEqual(
              starts.map((x) => Math.round(x - starts[0])),
              [0, 120, 240],
            )
          },
        )

    await context.test(
      "update replaces only the changed text and keeps a range elsewhere in the row",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          t.scroller.scrollTop = 40 * 20
          await t.frame()
          const r = t.rangeOn("word42")
          t.rows[42] = [t.rows[42][0], "renamed", t.rows[42][2]]
          t.layer.update(42)
          const r2 = t.rangeOn("word43")
          t.rows[43] = [t.rows[43][0], t.rows[43][1], "note 43 word43 more"]
          t.layer.update(43)
          await t.frame()
          return {
            a: r.toString(),
            b: r2.toString(),
            has: textOf(t.layer.element).includes(
              "ID-42\trenamed\tnote 42 word42",
            ),
          }
        })
        assert.deepEqual(out, { a: "word42", b: "word43", has: true })
      },
    )

    if (name === "chromium") {
      await context.test(
        "Blink reveals a drawn block that still has uncut rows",
        async () => {
          for (const variable of [false, true]) {
            await open(page, "?insecure", { variable, isCut: true })
            const out = await page.evaluate(async () => {
              const { layer, scroller, options } = t
              layer.destroy()
              document.head.insertAdjacentHTML(
                "beforeend",
                "<style>[hidden] { display: none !important }</style>",
              )
              const idle: IdleRequestCallback[] = []
              window.requestIdleCallback = (fn) => idle.push(fn)
              const reveals: number[] = []
              t.layer = window.lib.createTextLayer({
                ...options,
                onReveal: (detail) => reveals.push(detail.groupStart),
              })
              const groups = blocksOf(t.layer.element)
              scroller.scrollTop = 500 * 20
              await t.frame()
              const rects = (g: HTMLElement) => {
                const range = document.createRange()
                range.selectNodeContents(g)
                return range.getClientRects().length
              }
              const read = (g: HTMLElement) => ({
                hidden: g.getAttribute("hidden"),
                drawn: rects(g) > 0,
                cells: g.querySelectorAll(".fl-sp").length,
              })
              const before = read(groups[10])
              groups[10].dispatchEvent(
                new Event("beforematch", { bubbles: true }),
              )
              const revealed = read(groups[10])
              scroller.scrollTop = 800 * 20
              await t.frame()
              const next = read(groups[16])
              while (idle.length)
                idle.shift()!({ didTimeout: false, timeRemaining: () => 50 })
              return {
                before,
                revealed,
                next,
                settled: read(groups[16]),
                reveals,
              }
            })
            assert.equal(out.before.hidden, "until-found")
            assert.equal(out.before.drawn, true)
            assert.ok(out.before.cells < 100)
            assert.equal(out.revealed.cells, 100)
            assert.deepEqual(out.reveals, [])
            assert.equal(out.next.hidden, "until-found")
            assert.deepEqual(out.settled, {
              hidden: null,
              drawn: true,
              cells: 100,
            })
          }
        },
      )

      await context.test(
        "Blink reveals a grown block that is kept drawn out of view",
        async () => {
          await open(page, "?insecure", { isCut: true })
          const out = await page.evaluate(async () => {
            const { layer, rows, scroller, options } = t
            const groups = blocksOf(layer.element)
            const idle: IdleRequestCallback[] = []
            const native = window.requestIdleCallback
            const grow = (index: number) => {
              rows.splice(index, 0, ["new", "person", "note"])
              options.container.style.height = rows.length * 20 + "px"
              layer.insert(index)
              layer.sync()
            }
            while (layer.stats().splitRows < 50) await t.frame()
            layer.select(3, 2, 0, 4)
            scroller.scrollTop = 1000 * 20
            await t.frame()
            while (groups[20].hasAttribute("hidden")) await t.frame()
            window.requestIdleCallback = (fn) => idle.push(fn)
            grow(30)
            const selected = groups[0].getAttribute("hidden")
            window.requestIdleCallback = native
            while (idle.length)
              idle.shift()!({ didTimeout: false, timeRemaining: () => 50 })
            scroller.scrollTop = 1010 * 20
            await t.frame()
            while (groups[20].hasAttribute("hidden")) await t.frame()
            window.requestIdleCallback = () => 0
            groups[20].tabIndex = -1
            groups[20].focus({ preventScroll: true })
            const focused = document.activeElement === groups[20]
            grow(1020)
            return {
              selected,
              focused,
              focusKept: document.activeElement === groups[20],
            }
          })
          assert.deepEqual(out, {
            selected: "until-found",
            focused: true,
            focusKept: true,
          })
        },
      )

      await context.test(
        "Blink lays out hidden blocks in idle time once find opens",
        async () => {
          await open(page, "?insecure")
          const out = await page.evaluate(() => {
            const { layer, rows } = t
            const read = new Set<Node>()
            const { getBoundingClientRect } = Range.prototype
            Range.prototype.getBoundingClientRect = function () {
              if (this.collapsed) read.add(this.startContainer)
              return getBoundingClientRect.call(this)
            }
            let tasks = new Map<number, IdleRequestCallback>()
            let id = 0
            window.requestIdleCallback = (task) => {
              tasks.set(++id, task)
              return id
            }
            window.cancelIdleCallback = (id) => void tasks.delete(id)
            const idle = (left: number) => {
              const ready = tasks
              tasks = new Map()
              for (const task of ready.values())
                task({ didTimeout: false, timeRemaining: () => left })
            }
            const missed = () => {
              for (let i = 0; tasks.size && i < 1000; i++) idle(50)
              return blocksOf(layer.element).filter((el) => !read.has(el))
                .length
            }
            const press = () => {
              read.clear()
              document.dispatchEvent(
                new KeyboardEvent("keydown", {
                  key: "f",
                  ctrlKey: true,
                  bubbles: true,
                  cancelable: true,
                }),
              )
            }
            press()
            const onPress = read.size
            const all = missed()

            press()
            press()
            idle(0)
            const busy = read.size
            layer.remove(0, 1)
            rows.splice(0, 1)
            rows.push(...rows.slice(0, 300))
            layer.insert(1999, 300)
            const edited = missed()

            window.addEventListener("keydown", (e) => e.preventDefault(), {
              once: true,
            })
            press()
            missed()
            const prevented = read.size

            press()
            layer.destroy()
            missed()
            return { onPress, all, busy, edited, prevented, after: read.size }
          })
          assert.deepEqual(out, {
            onPress: 0,
            all: 0,
            busy: 0,
            edited: 0,
            prevented: 0,
            after: 0,
          })
        },
      )

      await context.test(
        "Blink keeps a hidden match through a large insert until another reveal",
        async () => {
          for (const revealed of [true, false]) {
            await open(page, "?insecure", {
              merge: "eager",
              isCut: true,
            })
            const out = await page.evaluate(async (revealed) => {
              const { layer, rows, scroller } = t
              const groups = () => blocksOf(layer.element)
              const target = groups()[10]
              if (revealed) {
                target.dispatchEvent(
                  new Event("beforematch", { bubbles: true }),
                )
                target.removeAttribute("hidden")
              }
              scroller.scrollTop = 500 * 20
              layer.sync()
              if (!revealed)
                document.dispatchEvent(
                  new KeyboardEvent("keydown", { key: "f", ctrlKey: true }),
                )
              const range = t.rangeOn("word510")
              const node = range.startContainer
              rows.splice(
                520,
                0,
                ...Array.from({ length: 2000 }, () => [
                  "new",
                  "person",
                  "note",
                ]),
              )
              t.options.container.style.height = rows.length * 20 + "px"
              layer.insert(520, 2000)
              scroller.scrollTop = 0
              layer.sync()
              const text = range.toString()
              const row = layer.rowOf(range.startContainer, range.startOffset)
              const hidden = target.hasAttribute("hidden")
              const sameNode = range.startContainer === node
              await t.frame()
              const next = groups()[25]
              next.dispatchEvent(new Event("beforematch", { bubbles: true }))
              next.removeAttribute("hidden")
              layer.sync()
              const largest = Math.max(
                ...Array.from(
                  groups(),
                  (g) => g.textContent.split("\n").length,
                ),
              )
              return { text, row, hidden, largest, sameNode }
            }, revealed)
            assert.deepEqual(out, {
              text: "word510",
              row: 510,
              hidden: true,
              sameNode: true,
              largest: 50,
            })
          }
        },
      )

      await context.test(
        "a new query can step into already cut rows after an insert",
        async () => {
          await open(page, "", { isCut: true })
          await page.evaluate(() => {
            const { layer, rows } = t
            rows.splice(
              10,
              0,
              ...Array.from({ length: 200 }, () => ["ID", "user", "needle"]),
            )
            layer.insert(10, 200)
          })
          await page.waitForFunction(
            () =>
              blocksOf(t.layer.element)[0].querySelectorAll(".fl-sp").length ===
              500,
            undefined,
            { timeout: 5000 },
          )
        },
      )

      await context.test(
        "a large insert in a shown block stays bounded without Find",
        async () => {
          await open(page)
          const result = await page.evaluate(async () => {
            const { layer, rows, scroller } = t
            rows.splice(
              5,
              0,
              ...Array.from({ length: 10000 }, () => [
                "new",
                "customer",
                "note",
              ]),
            )
            t.options.container.style.height = rows.length * 20 + "px"
            layer.insert(5, 10000)
            scroller.scrollTop = 11000 * 20
            layer.sync()
            await t.frame()
            return layer.stats()
          })
          assert.ok(result.nodes < 1500, JSON.stringify(result))
          assert.equal(result.groups, 240)
        },
      )
    }

    for (const [variable, isCut] of [
      [false, false],
      [false, true],
      [true, true],
    ])
      await context.test(
        `rows added before others are removed keep their cells (variable=${variable}, isCut=${isCut})`,
        async () => {
          await open(page, "", { variable, isCut })
          const result = await page.evaluate(() => {
            const { layer, rows } = t
            rows[1918] = ["ID-1918", "name", ""]
            rows[1919] = ["ID-1919"]
            layer.update(1918)
            layer.update(1919)
            const cellsOf = () =>
              [1917, 1918, 1919].map((i) =>
                [0, 1, 2].map((c) => layer.select(i, c, 0, 99)?.toString()),
              )
            const before = cellsOf()
            layer.select(0, 0, 0, 1)
            layer.sync()
            const match = t.rangeOn("word1010")
            const added = Array.from({ length: 60 }, (_, i) => ["new", `${i}`])
            rows.splice(1920, 80, ...added, ...rows.slice(1920, 1930))
            layer.insert(1920, 60)
            layer.remove(1990, 70)
            const sizes = blocksOf(layer.element).map(
              (block) => textOf(block).split("\n").length,
            )
            return {
              before,
              after: cellsOf(),
              count: layer.count,
              largest: Math.max(...sizes),
              total: sizes.reduce((sum, size) => sum + size, 0),
              wrong: rows.findIndex(
                (cells, i) =>
                  layer.rows.heldText(i) !== cells.join("\t").trimEnd(),
              ),
              match: match.toString(),
            }
          })
          const cells = [
            ["ID-1917", "name6", "note 1917 word1917"],
            ["ID-1918", "name", ""],
            ["ID-1919", undefined, undefined],
          ]
          assert.deepEqual(result, {
            before: cells,
            after: cells,
            count: 1990,
            largest: 50,
            total: 1990,
            wrong: -1,
            match: "word1010",
          })
        },
      )

    await context.test(
      "insert and remove keep rows in order and a range in place",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          t.scroller.scrollTop = 1000 * 20
          await t.frame()
          const r = t.rangeOn("word1010")
          t.rows.splice(0, 0, ["NEW-0", "x", "inserted top"])
          t.layer.insert(0, 1)
          t.rows.splice(
            500,
            0,
            ["NEW-1", "y", "inserted mid"],
            ["NEW-2", "z", "inserted mid 2"],
          )
          t.layer.insert(500, 2)
          t.rows.splice(20, 3)
          t.layer.remove(20, 3)
          t.rows.push(["NEW-3", "w", "appended"])
          t.layer.setCount(t.rows.length)
          await t.frame()
          const text = textOf(t.layer.element)
          let at = 0
          let order: boolean | number = true
          for (let i = 0; i < t.rows.length; i++) {
            const k = text.indexOf(t.rows[i].join("\t"), at)
            if (k < 0) {
              order = i
              break
            }
            at = k
          }
          return {
            text: r.toString(),
            row: t.layer.rowOf(r.startContainer, r.startOffset),
            order,
            count: t.layer.count,
          }
        })
        assert.equal(out.order, true)
        assert.equal(out.text, "word1010")
        assert.equal(out.row, 1010 + 1 + 2 - 3)
        assert.equal(out.count, 2001)
      },
    )

    await context.test(
      "a text fragment stays in view after its hidden group is revealed",
      async () => {
        await page.goto("about:blank")
        await page.goto(`${base}test/unit/fragment.html#:~:text=zebracrossing`)
        await page.waitForFunction(
          () => document.getElementById("scroller")!.scrollTop > 0,
        )
        const visible = await page.evaluate(async () => {
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          )
          const scroller = document.getElementById("scroller")!
          return (
            137 * 20 >= scroller.scrollTop &&
            138 * 20 <= scroller.scrollTop + scroller.clientHeight
          )
        })
        assert.equal(visible, true)
      },
    )

    await context.test(
      "a selected find match still scrolls into view when the browser only reveals it",
      async () => {
        await open(page)
        const visible = await page.evaluate(async () => {
          const range = t.rangeOn("word1234")
          const group = range.startContainer.parentElement!
          getSelection()!.addRange(range)
          group.dispatchEvent(new Event("beforematch", { bubbles: true }))
          group.removeAttribute("hidden")
          await t.frame()
          const match = range.getBoundingClientRect()
          const view = t.scroller.getBoundingClientRect()
          return (
            match.height > 0 &&
            match.top >= view.top &&
            match.bottom <= view.bottom
          )
        })
        assert.equal(visible, true)
      },
    )

    await context.test(
      "a match stays in view in a row taller than the list",
      { skip: name === "webkit" },
      async () => {
        await open(page)
        const offsets = await page.evaluate(async () => {
          t.layer.destroy()
          const style = document.createElement("style")
          style.textContent =
            ".fl-group { white-space: pre-wrap; line-height: 20px !important }"
          document.head.append(style)
          const size = 900
          const text = "filler ".repeat(400)
          document.getElementById("track")!.style.height = `${100 * size}px`
          t.layer = window.lib.createTextLayer({
            ...t.options,
            count: 100,
            groupSize: 1,
            columns: undefined,
            rowHeight: undefined,
            getRowStart: (i) => i * size,
            getRowSize: () => size,
            getText: (i) => `start${i} ${text} end${i}`,
          })
          const offsets = []
          for (const word of ["start40", "end60"]) {
            const range = t.rangeOn(word)
            const group =
              range.startContainer.parentElement!.closest("[hidden]")!
            const selection = getSelection()!
            selection.removeAllRanges()
            selection.addRange(range)
            group.dispatchEvent(new Event("beforematch", { bubbles: true }))
            group.removeAttribute("hidden")
            const view = t.scroller.getBoundingClientRect()
            const middle = () => {
              const box = selection.getRangeAt(0).getBoundingClientRect()
              return Math.abs(
                (box.top + box.bottom) / 2 - view.top - view.height / 2,
              )
            }
            t.scroller.scrollTop +=
              selection.getRangeAt(0).getBoundingClientRect().top -
              view.top -
              view.height / 2
            await t.frame()
            await t.frame()
            offsets.push(middle())
          }
          style.remove()
          return offsets
        })
        for (const offset of offsets) assert.ok(offset < 100, `${offset}`)
      },
    )

    await context.test(
      "WebKit path keeps the original match and places its cell before the browser scrolls",
      async () => {
        await open(page, "?apple", { merge: "eager" })
        const result = await page.evaluate(async () => {
          const range = t.rangeOn("word1234")
          const node = range.startContainer
          const group = node.parentElement!
          const sel = getSelection()!
          sel.setBaseAndExtent(node, range.endOffset, node, range.startOffset)
          const { data } = node as Text
          const view = t.scroller.getBoundingClientRect()
          const leftOf = () =>
            Math.round(
              t.rangeOn("note\\s1234").getBoundingClientRect().left - view.left,
            )
          group.dispatchEvent(new Event("beforematch", { bubbles: true }))
          const intact =
            node === range.startContainer &&
            (node as Text).data === data &&
            group.hasAttribute("hidden")
          const lefts = [leftOf()]
          group.removeAttribute("hidden")
          await t.frame()
          await t.frame()
          const rect = range.getBoundingClientRect()
          lefts.push(leftOf())
          const selected = sel.anchorNode
          t.scroller.scrollTop = 0
          await t.frame()
          return {
            intact,
            lefts,
            visible: rect.top >= view.top && rect.bottom <= view.bottom,
            kept:
              sel.anchorNode === selected &&
              !group.hasAttribute("hidden") &&
              t.scroller.scrollTop === 0,
            text: sel.toString(),
            backwards: sel.anchorOffset > sel.focusOffset,
          }
        })
        assert.deepEqual(result, {
          intact: true,
          lefts: [240, 240],
          visible: true,
          kept: true,
          text: "word1234",
          backwards: true,
        })
      },
    )

    await context.test(
      "WebKit path cuts a found block in a very large list before Safari highlights the match",
      async () => {
        await open(page, "?apple")
        const result = await page.evaluate(async () => {
          t.layer.destroy()
          t.layer = window.lib.createTextLayer({
            ...t.options,
            count: 50_000,
            getText: (i) => ["a", "b", i % 1000 === 50 ? "found" + i : "c"],
          })
          const reveal = async (word: string, isLinked: boolean) => {
            const range = t.rangeOn(word)
            const block = range.startContainer.parentElement!
            if (isLinked) location.hash = block.id = word
            const selection = getSelection()!
            selection.removeAllRanges()
            selection.addRange(range)
            block.dispatchEvent(new Event("beforematch", { bubbles: true }))
            const node = selection.anchorNode
            const isCut = block.childNodes.length > 1
            block.removeAttribute("hidden")
            await t.frame()
            await t.frame()
            const { left } = range.getBoundingClientRect()
            const base = t.layer.element.getBoundingClientRect().left
            return {
              isCut,
              isSameNode: selection.anchorNode === node,
              left: Math.round(left - base),
            }
          }
          const found = await reveal("found40050", false)
          const { isCut, isSameNode } = await reveal("found20050", true)
          await reveal("found30050", true)
          t.scroller.scrollTop = 0
          await t.frame()
          await new Promise((done) => setTimeout(done, 300))
          await t.frame()
          const again = await reveal("found20050", false)
          t.layer.destroy()
          return { found, linked: { isCut, isSameNode }, again }
        })
        assert.deepEqual(result, {
          found: { isCut: true, isSameNode: true, left: 240 },
          linked: { isCut: false, isSameNode: true },
          again: { isCut: true, isSameNode: true, left: 240 },
        })
      },
    )

    await context.test(
      "WebKit path keeps uneven columns and every match's offsets in found rows",
      async () => {
        for (const variable of [false, true]) {
          await open(page, "?apple", { columns: [0, 140, 380], variable })
          const result = await page.evaluate(async () => {
            const { layer, rows, scroller } = t
            // Like Find on iOS, this keeps a node and offsets the DOM never updates.
            const find = (i: number) => {
              const { startContainer, startOffset, endOffset } = t.rangeOn(
                "word" + i,
              )
              return { node: startContainer as Text, startOffset, endOffset }
            }
            const steps = [1210, 1237, 600, 1210].map(
              (i) => [i, find(i)] as const,
            )
            const base = layer.element.getBoundingClientRect().left
            const out = []
            for (const [i, { node, startOffset, endOffset }] of steps) {
              const group = node.parentElement!
              if (group.hasAttribute("hidden")) {
                group.dispatchEvent(new Event("beforematch", { bubbles: true }))
                group.removeAttribute("hidden")
              }
              scroller.scrollTop = (i - 5) * 20
              await t.frame()
              const cells = [i - 1, i, i + 1].map((row) => {
                const name = document.createRange()
                const text = t.rangeOn("note\\s" + row).startContainer
                name.selectNode(text.previousSibling!.previousSibling!)
                const { left } = t
                  .rangeOn("note\\s" + row)
                  .getBoundingClientRect()
                return [name.toString().trim() === rows[row][1], left - base]
              })
              out.push({
                word: node.data.slice(startOffset, endOffset) === "word" + i,
                cells: cells.every(
                  ([isName, left]) => isName && Math.abs(+left - 380) <= 1,
                ),
              })
            }
            const last = find(1999)
            for (let k = 0; k < 3; k++)
              rows.push([`ID-new${k}`, "added", `note new${k} fresh${k}`])
            layer.setCount(rows.length)
            const added = find(1999)
            return {
              out,
              added: last.node === added.node,
              left: Math.round(
                (() => {
                  layer.select(2001, 1, 0, 5)
                  return getSelection()!.getRangeAt(0).getBoundingClientRect()
                    .left
                })() - base,
              ),
            }
          })
          assert.deepEqual(result, {
            out: Array.from({ length: 4 }, () => ({ word: true, cells: true })),
            added: true,
            left: 140,
          })
        }
      },
    )

    await context.test(
      "WebKit path stops splitting hidden cells once a list grows past the limit",
      async () => {
        await open(page, "?apple")
        const blocks = await page.evaluate(() => {
          t.layer.destroy()
          const layer = window.lib.createTextLayer({
            ...t.options,
            count: 100,
            columns: undefined,
            getText: () => ["a", "b", "c"],
          })
          const nodesIn = (block: Element) => block.childNodes.length
          layer.setCount(33_300)
          const under = nodesIn(blocksOf(layer.element).at(-1)!)
          layer.setCount(50_000)
          const over = nodesIn(blocksOf(layer.element).at(-1)!)
          layer.destroy()
          return { under, over }
        })
        assert.deepEqual(blocks, { under: 101, over: 1 })
      },
    )

    await context.test(
      "WebKit path keeps cells split when a block is rebuilt just under the limit",
      async () => {
        await open(page, "?apple")
        const whole = await page.evaluate(async () => {
          t.layer.destroy()
          const layer = window.lib.createTextLayer({
            ...t.options,
            count: 33_000,
            columns: undefined,
            groupSize: 100,
            getText: () => ["a", "b", "c"],
          })
          for (let i = 0; i < 3; i++) layer.insert(5000 + i * 50, 60)
          layer.measure()
          await t.frame()
          const blocks = blocksOf(layer.element)
          const whole = Array.from(blocks).filter(
            (block) => block.childNodes.length === 1,
          ).length
          layer.destroy()
          return whole
        })
        assert.equal(whole, 0)
      },
    )

    await context.test(
      "WebKit path adds no spacers to hidden rows appended with eager merging",
      async () => {
        await open(page, "?apple")
        const out = await page.evaluate(() => {
          t.layer.destroy()
          const layer = window.lib.createTextLayer({
            ...t.options,
            count: 1000,
            merge: "eager",
            columns: undefined,
            getText: (i) => ["a" + i, "b", "c"],
          })
          for (let i = 0; i < 250; i++) layer.insert(layer.count)
          const last = blocksOf(layer.element).at(-1)!
          const out = {
            spacers: last.querySelectorAll(".fl-sp").length,
            nodes: last.childNodes.length,
            text: last.textContent!.split("\n").at(-1),
          }
          layer.destroy()
          return out
        })
        assert.deepEqual(out, { spacers: 0, nodes: 101, text: "a1249\tb\tc" })
      },
    )

    await context.test(
      "WebKit path keeps one node per block in very large lists",
      async () => {
        await open(page, "?apple")
        const nodes = await page.evaluate(() => {
          t.layer.destroy()
          const row = Array.from({ length: 251 }, () => "x")
          const layer = window.lib.createTextLayer({
            ...t.options,
            columns: undefined,
            getText: () => row,
          })
          const last = blocksOf(layer.element).at(-1)!.childNodes.length
          layer.destroy()
          return last
        })
        assert.equal(nodes, 1)
      },
    )

    await context.test(
      "WebKit path follows a late selection and a selection before reveal",
      async () => {
        await open(page, "?apple")
        const rows = await page.evaluate(async () => {
          const reached = []
          const sel = getSelection()!
          for (const i of [1234, 890, 1234]) {
            const range = t.rangeOn("word" + i)
            const group = range.startContainer.parentElement!
            if (!reached.length) {
              group.dispatchEvent(new Event("beforematch", { bubbles: true }))
              group.removeAttribute("hidden")
              await t.frame()
            }
            sel.removeAllRanges()
            sel.addRange(range)
            document.dispatchEvent(new Event("selectionchange"))
            await t.frame()
            await t.frame()
            const view = t.scroller.getBoundingClientRect()
            const rect = range.getBoundingClientRect()
            if (
              !group.hasAttribute("hidden") &&
              rect.height &&
              rect.top >= view.top &&
              rect.bottom <= view.bottom
            ) {
              reached.push(t.layer.rowOfSelection())
            }
          }
          return reached
        })
        assert.deepEqual(rows, [1234, 890, 1234])
      },
    )

    await context.test(
      "WebKit path keeps a fragment's static offsets and the adapter's row geometry",
      async () => {
        await open(page, "?apple", { merge: "eager", variable: true })
        const result = await page.evaluate(async () => {
          const range = t.rangeOn("word1237")
          const { startContainer, startOffset, endContainer, endOffset } = range
          const target = new StaticRange({
            startContainer,
            startOffset,
            endContainer,
            endOffset,
          })
          const group = startContainer.parentElement!
          group.id = "fragment"
          location.hash = "fragment"
          group.dispatchEvent(new Event("beforematch", { bubbles: true }))
          group.removeAttribute("hidden")
          getSelection()!.collapse(group.firstChild, 0)
          const top = 1230 * 20
          t.scroller.scrollTop = top
          await t.frame()
          const stayed = t.scroller.scrollTop === top
          const rect = range.getBoundingClientRect()
          const view = t.scroller.getBoundingClientRect()
          const row = Math.floor(
            (rect.top + rect.height / 2 - view.top + top) / 20,
          )
          const left = Math.round(
            t.rangeOn("note\\s1237").getBoundingClientRect().left - view.left,
          )
          t.layer.setColumns([0, 150, 300])
          const resized = Math.round(
            t.rangeOn("note\\s1237").getBoundingClientRect().left - view.left,
          )
          t.scroller.scrollTop = 0
          await t.frame()
          return {
            stayed,
            left,
            resized,
            row,
            text: (target.startContainer as Text).data.slice(
              target.startOffset,
              target.endOffset,
            ),
          }
        })
        assert.deepEqual(result, {
          stayed: true,
          left: 240,
          resized: 300,
          row: 1237,
          text: "word1237",
        })
      },
    )

    await context.test(
      "select and focusRow keep the selection, or on the WebKit path select the break before it",
      async () => {
        const handoff = (row: number, cell: number, from: number, to: number) =>
          page.evaluate(
            ([row, cell, from, to]) => {
              t.layer.select(row, cell, from, to)
              const before = {
                text: getSelection()!.toString(),
                row: t.layer.rowOfSelection(),
              }
              t.layer.focusRow(row)
              const sel = getSelection()!
              const range = sel.getRangeAt(0)
              const rect = range.getBoundingClientRect()
              return {
                before,
                after: {
                  text: sel.toString(),
                  collapsed: sel.isCollapsed,
                  row: t.layer.rowOfSelection(),
                  width: rect.width,
                },
              }
            },
            [row, cell, from, to],
          )
        await page.goto("about:blank")
        await open(page)
        const kept = await handoff(1234, 2, 10, 18)
        assert.deepEqual(kept.before, { text: "word1234", row: 1234 })
        assert.deepEqual(
          [kept.after.text, kept.after.collapsed, kept.after.row],
          [name === "webkit" ? "\t" : "word1234", false, 1234],
        )
        await page.goto("about:blank")
        await open(page, "?apple")
        assert.deepEqual((await handoff(1234, 2, 10, 18)).after, {
          text: "\t",
          collapsed: false,
          row: 1234,
          width: 0,
        })
        const first = (await handoff(1234, 0, 0, 4)).after
        assert.equal(first.text, "\n")
        assert.equal(first.collapsed, false)
        assert.deepEqual((await handoff(0, 0, 0, 4)).after, {
          text: "",
          collapsed: true,
          row: 0,
          width: 0,
        })
      },
    )

    await context.test(
      "groups use until-found where supported, and plain hidden where not",
      async () => {
        await open(page)
        const yes = await page.evaluate(() => ({
          reaches: t.layer.reachesHiddenRows,
          attr: blocksOf(t.layer.element).at(-1)!.getAttribute("hidden"),
        }))
        assert.deepEqual(yes, { reaches: true, attr: "until-found" })
        await page.goto("about:blank")
        await open(page, "#no-until-found")
        const no = await page.evaluate(() => ({
          reaches: t.layer.reachesHiddenRows,
          attr: blocksOf(t.layer.element).at(-1)!.getAttribute("hidden"),
        }))
        assert.deepEqual(no, { reaches: false, attr: "" })
      },
    )

    await context.test(
      "without beforematch only fixed rows with one searchable cell stay rendered",
      async () => {
        await open(page, "#no-until-found", {
          count: 0,
          searchable: [false, true, false],
        })
        const out = await page.evaluate(() => {
          const { layer, scroller } = t
          const empty = layer.reachesHiddenRows
          layer.setCount(t.rows.length)
          const group = blocksOf(layer.element).at(-1)!
          const text = group.firstChild
          const style = getComputedStyle(group)
          const before = [
            layer.reachesHiddenRows,
            group.getAttribute("aria-hidden"),
            style.contentVisibility,
            style.display,
          ]
          scroller.scrollTop = scroller.scrollHeight
          layer.sync()
          return {
            empty,
            before,
            after: [group.hasAttribute("aria-hidden"), style.contentVisibility],
            same: group.firstChild === text,
            row: layer.rowOf(text!),
          }
        })
        assert.equal(out.empty, false)
        if (name === "webkit") {
          assert.deepEqual(out.before, [false, null, "visible", "none"])
          return
        }
        assert.deepEqual(out, {
          empty: false,
          before: [true, "true", "auto", "block"],
          after: [false, "visible"],
          same: true,
          row: 1950,
        })
        await page.goto("about:blank")
        await open(page, "#no-until-found", {
          searchable: [true, false, false],
          variable: true,
        })
        assert.equal(
          await page.evaluate(() => t.layer.reachesHiddenRows),
          false,
        )
      },
    )

    await context.test(
      "split all: cells line up, and scrolling changes no text",
      async () => {
        await page.goto("about:blank")
        await open(page, "", { split: "all" })
        const out = await page.evaluate(async () => {
          let changes = 0
          const observer = new MutationObserver((list) => {
            for (const m of list) if (m.type !== "attributes") changes++
          })
          observer.observe(t.layer.element, {
            subtree: true,
            childList: true,
            characterData: true,
            attributes: true,
          })
          const r = t.rangeOn("word1500")
          for (const f of [0.1, 0.9, 0.5, 0.75]) {
            t.scroller.scrollTop = t.scroller.scrollHeight * f
            await t.frame()
          }
          t.scroller.scrollTop = 700 * 20
          await t.frame()
          await new Promise<void>((r) =>
            typeof requestIdleCallback === "function"
              ? requestIdleCallback(() => r())
              : setTimeout(r, 0),
          )
          await t.frame()
          observer.disconnect()
          const base = t.layer.element.getBoundingClientRect().left
          const lefts = ["ID-701", "note\\s701"].map((w) =>
            Math.round(t.rangeOn(w).getBoundingClientRect().left - base),
          )
          return { changes, lefts, text: r.toString() }
        })
        assert.equal(out.changes, 0)
        assert.deepEqual(out.lefts, [0, 240])
        assert.equal(out.text, "word1500")
      },
    )

    await context.test("split all: edits and inserts are cut too", async () => {
      await page.goto("about:blank")
      await open(page, "", { split: "all" })
      const out = await page.evaluate(async () => {
        t.rows.splice(305, 0, ["NEW-1", "fresh", "inserted row"])
        t.layer.insert(305, 1)
        t.scroller.scrollTop = 300 * 20
        await t.frame()
        const base = t.layer.element.getBoundingClientRect().left
        return ["NEW-1", "fresh", "inserted\\srow"].map((w) =>
          Math.round(t.rangeOn(w).getBoundingClientRect().left - base),
        )
      })
      assert.deepEqual(out, [0, 120, 240])
    })

    await context.test(
      "columns line up when rows arrive after an empty start",
      async () => {
        for (const columns of [[0, 120, 240], "120px 120px 1fr"]) {
          await page.goto("about:blank")
          await open(page, "", { count: 0, columns })
          const lefts = await page.evaluate(async () => {
            t.layer.destroy()
            const rows = t.rows.splice(0)
            const layer = window.lib.createTextLayer({ ...t.options, count: 0 })
            t.layer = layer
            await t.frame()
            t.rows.push(...rows)
            layer.setCount(t.rows.length)
            await t.frame()
            const base = layer.element.getBoundingClientRect().left
            return ["ID-3", "name3", "note\\s3"].map((w) =>
              Math.round(t.rangeOn(w).getBoundingClientRect().left - base),
            )
          })
          assert.deepEqual(lefts, [0, 120, 240], String(columns))
        }
      },
    )

    await context.test(
      "searchable leaves cells out and keeps the rest in their columns",
      async () => {
        for (const columns of [[0, 120, 240], "120px 120px 1fr"]) {
          await page.goto("about:blank")
          await open(page, "", { columns, searchable: [false, true, true] })
          const out = await page.evaluate(async () => {
            await t.frame()
            const base = document
              .getElementById("track")!
              .getBoundingClientRect().left
            const left = (w: string) =>
              Math.round(t.rangeOn(w).getBoundingClientRect().left - base)
            const text = textOf(t.layer.element)
            const sel = t.layer.select(3, 2, 0, 4)?.toString()
            t.rows[3] = ["ID-3", "renamed", "note 3 word3"]
            t.layer.update(3)
            return {
              hasIds: text.includes("ID-3"),
              name: left("name4"),
              note: left("note\\s4"),
              sel,
              renamed: left("renamed"),
              afterEdit: left("note\\s3"),
              noId: t.layer.select(3, 0, 0, 2) === undefined,
            }
          })
          assert.deepEqual(
            out,
            {
              hasIds: false,
              name: 120,
              note: 240,
              sel: "note",
              renamed: 120,
              afterEdit: 240,
              noId: true,
            },
            String(columns),
          )
        }
      },
    )

    await context.test(
      "cell padding moves text into padded cells",
      async () => {
        const cases = [
          { cellPadding: 12, lefts: [12, 132, 252] },
          { cellPadding: [8, 16, 24], lefts: [8, 136, 264] },
          { cellPadding: 12, lefts: [12, 132, 252], variable: true },
          {
            cellPadding: [8, 16, 24],
            lefts: [136, 264],
            searchable: [false, true, true],
          },
        ]
        for (const columns of [[0, 120, 240], "120px 120px 1fr"]) {
          for (const { lefts, ...options } of cases) {
            await page.goto("about:blank")
            await open(page, "", { columns, ...options })
            const out = await page.evaluate(async (hasId) => {
              await t.frame()
              const base = t.options.container.getBoundingClientRect().left
              const left = (w: string) =>
                Math.round(t.rangeOn(w).getBoundingClientRect().left - base)
              const words = ["name4", "note\\s4"]
              if (hasId) words.unshift("ID-4")
              const before = words.map(left)
              t.layer.setColumns([0, 150, 300])
              const { scrollWidth, clientWidth } = t.scroller
              return {
                before,
                after: words.map(left),
                overflow: scrollWidth - clientWidth,
              }
            }, lefts.length === 3)
            const moved = [0, 30, 60].slice(-lefts.length)
            assert.deepEqual(
              out,
              {
                before: lefts,
                after: lefts.map((left, i) => left + moved[i]),
                overflow: 0,
              },
              JSON.stringify({ columns, ...options }),
            )
          }
        }
      },
    )

    await context.test(
      "right-to-left lists keep the text in its column when leading columns are left out",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          t.layer.destroy()
          const { container } = t.options
          container.dir = "rtl"
          t.layer = window.lib.createTextLayer({
            ...t.options,
            columns: "120px 120px 120px",
            searchable: [false, true, false],
          })
          await t.frame()
          const { right } = container.getBoundingClientRect()
          return right - t.rangeOn("name4").getBoundingClientRect().right
        })
        assert.equal(Math.round(out), 120)
      },
    )

    await context.test(
      "a right-to-left mark leaves the next cell's minus sign in front",
      async () => {
        await open(page, "", { count: 1, isCut: true })
        const [minus, digit] = await page.evaluate(async () => {
          t.rows[0] = ["\u200f", "-5", "note"]
          t.layer.reset()
          await t.frame()
          return [0, 1].map(
            (at) =>
              t.layer.select(0, 1, at, at + 1)!.getBoundingClientRect().left,
          )
        })
        assert.ok(minus < digit, `${minus}, ${digit}`)
      },
    )

    await context.test(
      "text that isn't a string throws an error that says so",
      async () => {
        await open(page)
        const messages = await page.evaluate(() =>
          [7, null, ["a", 7], ["a", null]].map((text) => {
            try {
              window.lib.createTextLayer({
                ...t.options,
                getText: () => text as unknown as string,
              })
            } catch (error) {
              return (error as Error).message
            }
          }),
        )
        for (const [i, value] of ["7", "null", "7", "null"].entries())
          assert.match(
            messages[i] ?? "",
            new RegExp(`getText returned .*${value}.* has to`),
          )
      },
    )

    await context.test("row sizes without row starts warn", async () => {
      const page = await browser.newPage()
      const warnings: string[] = []
      page.on("console", (message) => warnings.push(message.text()))
      await page.addInitScript("globalThis.process = { env: {} }")
      await open(page)
      await page.evaluate(() => {
        window.lib.createTextLayer({ ...t.options, getRowSize: () => 20 })
      })
      assert.equal(
        warnings.filter((text) => text.includes("needs getRowStart")).length,
        1,
      )
      await page.close()
    })

    await context.test(
      "Arabic and Hebrew cells stay in the columns a plain grid gives them",
      async () => {
        const template = "120px 240px 200px"
        for (const dir of ["ltr", "rtl"]) {
          for (const columns of [template, [0, 120, 360]]) {
            await page.goto("about:blank")
            await open(page)
            const misplaced = await page.evaluate(
              async ({ dir, columns, template }) => {
                const rows = [
                  ["one", "two", "three"],
                  ["محمد", "علي", "يوسف"],
                  ["R", "محمد علي", "דניאל"],
                  ["R", "علي", "note"],
                  ["שלום", "abc", "دبي"],
                ]
                t.layer.destroy()
                const { container } = t.options
                container.dir = dir
                container.style.width = "600px"
                t.layer = window.lib.createTextLayer({
                  ...t.options,
                  count: rows.length,
                  getText: (i) => rows[i],
                  columns,
                })
                await t.frame()
                rows[0] = ["محمد", "علي", "three"]
                t.layer.update(0)
                rows[1] = ["one", "two", "three"]
                t.layer.update(1)
                container.dir = dir === "ltr" ? "rtl" : "ltr"
                t.layer.measure()
                container.dir = dir
                t.layer.setColumns(columns)
                const grid = document.createElement("div")
                grid.style.cssText = `display:grid;grid-template-columns:${template};white-space:pre`
                for (const text of rows.flat())
                  grid.append(
                    Object.assign(document.createElement("span"), {
                      textContent: text,
                    }),
                  )
                container.append(grid)
                const range = document.createRange()
                const out: string[] = []
                rows.forEach((row, i) =>
                  row.forEach((text, c) => {
                    t.layer.select(i, c, 0, text.length)
                    const drawn = getSelection()!
                      .getRangeAt(0)
                      .getBoundingClientRect()
                    range.selectNodeContents(grid.children[i * row.length + c])
                    const want = range.getBoundingClientRect()
                    if (
                      Math.abs(drawn.left - want.left) > 1.5 ||
                      Math.abs(drawn.right - want.right) > 1.5
                    )
                      out.push(text)
                  }),
                )
                return out
              },
              { dir, columns, template },
            )
            assert.deepEqual(misplaced, [], `${dir} ${String(columns)}`)
          }
        }
      },
    )

    await context.test(
      "text changed to Arabic or Hebrew reads the same as new text",
      async () => {
        for (const dir of ["ltr", "rtl"]) {
          await page.goto("about:blank")
          await open(page)
          const misplaced = await page.evaluate(async (dir) => {
            t.layer.destroy()
            t.options.container.dir = dir
            const rows = ["abcd", "efgh", "ijkl", "mnop"]
            const make = () =>
              window.lib.createTextLayer({
                ...t.options,
                columns: undefined,
                count: rows.length,
                getText: (i) => rows[i],
              })
            const lefts = (layer: TextLayer) =>
              rows.map((text, i) =>
                Array.from(text, (_, k) => {
                  layer.select(i, 0, k, k + 1)
                  return Math.round(
                    getSelection()!.getRangeAt(0).getBoundingClientRect().left,
                  )
                }).join(),
              )
            const layer = make()
            await t.frame()
            const next = ["محمد", "يوسف", "דניאל", "دبي"]
            rows.splice(0, 2, next[0], next[1])
            layer.update(0)
            layer.update(1)
            await t.frame()
            rows.splice(2, 2, next[2], next[3])
            layer.update(2)
            layer.update(3)
            await t.frame()
            const edited = lefts(layer)
            layer.destroy()
            const fresh = make()
            await t.frame()
            const want = lefts(fresh)
            fresh.destroy()
            return next.filter((_, i) => edited[i] !== want[i])
          }, dir)
          assert.deepEqual(misplaced, [], dir)
        }
      },
    )

    await context.test(
      "a window resize moves fluid columns without a page error",
      async () => {
        await page.goto("about:blank")
        await open(page)
        const out = await page.evaluate(async () => {
          t.layer.destroy()
          const errors: string[] = []
          addEventListener("error", (event) => errors.push(event.message))
          const { container } = t.options
          container.style.width = "600px"
          document.body.append(container)
          t.scroller.remove()
          t.layer = window.lib.createTextLayer({
            ...t.options,
            scrollElement: window,
            columns: "1fr 1fr 1fr",
            cellPadding: 12,
            searchable: [false, true, true],
          })
          await t.frame()
          const lefts = () =>
            ["name4", "note\\s4"].map((word) =>
              Math.round(t.rangeOn(word).getBoundingClientRect().left),
            )
          const before = lefts()
          container.style.width = "450px"
          await t.frame()
          const after = lefts()
          container.style.width = "150px"
          await t.frame()
          const narrow = lefts()
          container.style.width = "600px"
          await t.frame()
          return { before, after, narrow, wide: lefts(), errors }
        })
        assert.deepEqual(out, {
          before: [212, 412],
          after: [162, 312],
          narrow: [62, 112],
          wide: [212, 412],
          errors: [],
        })
      },
    )

    await context.test(
      "a list refresh can change earlier heights and append at once",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          t.layer.destroy()
          const root = "/dist/adapters"
          const {
            createReactWindowTextLayer,
          }: typeof import("find-layer/react-window") = await import(
            root + "/react-window.js"
          )
          const {
            createTanstackTextLayer,
          }: typeof import("find-layer/tanstack-virtual") = await import(
            root + "/tanstack-virtual.js"
          )
          const { createVirtuaTextLayer }: typeof import("find-layer/virtua") =
            await import(root + "/virtua.js")
          const options = {
            container: t.options.container,
            scrollElement: t.scroller,
            count: 300,
            getText: String,
          }
          let height = 20
          const size = (i: number) => (i === 0 ? height : 20)
          const start = (i: number) => (i ? (i - 1) * 20 + height : 0)
          const virtualizer = {
            ...options,
            options,
            get measurementsCache() {
              return items
            },
            getTotalSize: () => start(options.count),
            getItemOffset: start,
            getItemSize: size,
            scrollToIndex() {},
          }
          const measurements = () =>
            Array.from({ length: options.count }, (_, i) => ({
              start: start(i),
              size: size(i),
            }))
          let items = measurements()
          const handles = [
            createReactWindowTextLayer(
              { element: t.scroller as HTMLDivElement, scrollToRow() {} },
              { ...options, rowHeight: size },
            ),
            createTanstackTextLayer(virtualizer, options),
            createVirtuaTextLayer(virtualizer, options),
          ]
          height = 120
          options.count++
          items = measurements()
          for (const handle of handles) handle.refresh(options.count)
          await t.frame()
          return handles.map((handle) => {
            const layer = handle.layer.element
            const result = [
              blocksOf(layer)[0].querySelector<HTMLElement>(".fl-st")?.style
                .height,
              blocksOf(layer)[1].style.top,
            ]
            handle.destroy()
            return result
          })
        })
        for (const result of out) assert.deepEqual(result, ["120px", "2100px"])
      },
    )

    await context.test("tanstack rows change without a refresh", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        t.layer.destroy()
        const url = "/dist/adapters/tanstack-virtual.js"
        const {
          createTanstackTextLayer,
        }: typeof import("find-layer/tanstack-virtual") = await import(url)
        const errors: string[] = []
        let isReady = true
        addEventListener("error", (event) => {
          if (isReady) errors.push(event.message)
          else event.preventDefault()
        })
        const { container } = t.options
        let ids = Array.from({ length: 200 }, (_, i) => i)
        let height = 20
        const items = () =>
          ids.map((_, i) => ({ start: i * height, size: height }))
        const virtualizer = {
          options: { count: ids.length },
          scrollElement: t.scroller,
          measurementsCache: items(),
          getTotalSize: () => ids.length * height,
          scrollToIndex() {},
        }
        function change(next: number[]) {
          ids = next
          virtualizer.options.count = ids.length
          virtualizer.measurementsCache = items()
          container.style.height = virtualizer.getTotalSize() + "px"
        }
        // Rows inside a wrapper are as deep as the layer's own children.
        const wrapper = document.createElement("div")
        const row = document.createElement("div")
        row.style.height = "10px"
        container.append(wrapper)
        const rowObserver = new ResizeObserver(() => {
          height++
          change(ids)
        })
        const { layer, destroy } = createTanstackTextLayer(virtualizer, {
          container,
          getText(i) {
            if (!isReady) throw new Error("The rows aren't ready")
            return `line ${ids[i]}`
          },
        })
        await t.frame()

        const kept: (string | boolean)[] = []
        for (const isLate of [false, true]) {
          const range = layer.select(ids.indexOf(198), 0, 0, 8)!
          const node = range.startContainer
          await new Promise((resolve) => setTimeout(resolve))
          change([...ids.slice(30), ids.at(-1)! + 1])
          await Promise.resolve()
          if (isLate) await new Promise(requestAnimationFrame)
          layer.remove(0, 30)
          await t.frame()
          const selection = getSelection()!
          kept.push(String(selection), selection.anchorNode === node)
        }

        await new Promise(requestAnimationFrame)
        wrapper.append(row)
        rowObserver.observe(row)
        change([...ids, 202])
        await new Promise((resolve) => setTimeout(resolve))
        const counts = [layer.count]
        await t.frame()
        rowObserver.disconnect()

        isReady = false
        change([...ids, 203])
        await t.frame()
        isReady = true
        change([...ids, 204])
        await t.frame()
        counts.push(layer.count)
        destroy()
        return { kept, counts, errors }
      })
      assert.deepEqual(out, {
        kept: ["line 198", true, "line 198", true],
        counts: [143, 145],
        errors: [],
      })
    })

    await context.test(
      "react-window rows wider than the list aren't clipped",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          t.layer.destroy()
          const url = "/dist/adapters/react-window.js"
          const {
            createReactWindowTextLayer,
          }: typeof import("find-layer/react-window") = await import(url)
          const list = t.scroller as HTMLDivElement
          const { layer, refresh, destroy } = createReactWindowTextLayer(
            { element: list, scrollToRow() {} },
            {
              count: 1,
              rowHeight: 20,
              getText: (i) => [`near${i}`, `far${i}`],
              columns: "1300px 150px",
            },
          )
          const row = document.createElement("div")
          row.style.cssText = "position:absolute;top:0;height:20px;width:1450px"
          list.append(row)
          refresh(300)
          const farCell = () =>
            textNodesOf(layer.element).find((node) =>
              node.data.includes("far0"),
            )
          const blockWidth = () =>
            farCell()?.parentElement!.closest<HTMLElement>(".fl-group")!
              .offsetWidth
          const fitted = blockWidth()
          function farText() {
            const cell = farCell()
            if (!cell) return
            const range = document.createRange()
            range.setStart(cell, cell.data.indexOf("far0"))
            range.setEnd(cell, cell.data.indexOf("far0") + 4)
            return range.getBoundingClientRect()
          }
          let text = farText()
          for (let i = 0; i < 10 && !text?.width; i++) {
            await t.frame()
            text = farText()
          }
          const box = layer.element.getBoundingClientRect()
          const wide = [
            fitted,
            text && Math.round(text.left - box.left),
            text && text.right <= box.left + blockWidth()!,
          ]
          row.style.width = "100px"
          layer.setColumns("50px 50px")
          const narrow = [
            blockWidth()! - list.clientWidth,
            list.scrollWidth - list.clientWidth,
          ]
          row.style.width = "1450px"
          refresh()
          const measured = blockWidth()
          await t.frame()
          row.style.width = "200%"
          list.style.width = "300px"
          const isFitted = () => blockWidth() === 2 * list.clientWidth
          for (let i = 0; i < 10 && !isFitted(); i++) await t.frame()
          const resized = isFitted()
          list.style.width = ""
          destroy()
          row.remove()
          return { wide, narrow, measured, resized }
        })
        assert.deepEqual(out, {
          wide: [1450, 1300, true],
          narrow: [0, 0],
          measured: 1450,
          resized: true,
        })
      },
    )

    await context.test(
      "a row that brings back the list's old height in the same frame is measured",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          t.layer.destroy()
          const url = "/dist/adapters/tanstack-virtual.js"
          const {
            createTanstackTextLayer,
          }: typeof import("find-layer/tanstack-virtual") = await import(url)
          const { container } = t.options
          let last = 40
          const virtualizer = {
            options: { count: 100 },
            scrollElement: t.scroller,
            get measurementsCache() {
              return Array.from({ length: 100 }, (_, i) => ({
                start: i * 20,
                size: i === 99 ? last : 20,
              }))
            },
            getTotalSize: () => 99 * 20 + last,
            scrollToIndex() {},
          }
          function resize(size: number) {
            last = size
            container.style.height = virtualizer.getTotalSize() + "px"
          }
          resize(40)
          const { layer, destroy } = createTanstackTextLayer(virtualizer, {
            container,
            getText: String,
          })
          for (let i = 0; i < 3; i++) await t.frame()
          resize(20)
          layer.measure()
          resize(40)
          for (let i = 0; i < 3; i++) await t.frame()
          const height = layer.element.offsetHeight
          destroy()
          return height
        })
        assert.equal(out, 2020)
      },
    )

    await context.test(
      "a removal across split groups keeps the other rows counted",
      async () => {
        for (const variable of [false, true]) {
          await open(page, "", { variable, split: "all", count: 250 })
          const out = await page.evaluate(() => {
            const range = t.rangeOn("word180")
            t.rows.splice(65, 110)
            t.layer.remove(65, 110)
            return {
              rows: t.layer.stats().splitRows,
              row: t.layer.rowOf(range.startContainer, range.startOffset),
              text: range.toString(),
            }
          })
          assert.deepEqual(out, { rows: 140, row: 70, text: "word180" })
        }
      },
    )

    await context.test(
      "edits keep later blocks in place without rewriting their styles",
      async () => {
        await open(page)
        const out = await page.evaluate(() => {
          const { layer, rows } = t
          const match = t.rangeOn("ID-1800")
          const node = match.startContainer
          const group = node.parentElement!.closest(".fl-group")!
          const styles = new MutationObserver(() => {})
          styles.observe(group, {
            attributes: true,
            attributeFilter: ["style"],
          })
          const checks: number[] = []
          function check() {
            const start =
              group.getBoundingClientRect().top -
              layer.element.getBoundingClientRect().top
            const row = layer.rowOf(node, match.startOffset)!
            checks.push(start - row * 20)
          }
          for (let i = 0; i < 20; i++) {
            rows.splice(1, 0, ["new", "row", "text"])
            t.options.container.style.height = rows.length * 20 + "px"
            layer.insert(1)
          }
          check()
          rows.splice(65, 114)
          t.options.container.style.height = rows.length * 20 + "px"
          layer.remove(65, 114)
          check()
          const writes = styles.takeRecords().length
          styles.disconnect()
          const row = layer.rowOf(node, match.startOffset)
          group.dispatchEvent(new Event("beforematch", { bubbles: true }))
          group.removeAttribute("hidden")
          const top =
            group.getBoundingClientRect().top -
            layer.element.getBoundingClientRect().top
          return {
            checks,
            writes,
            row,
            top,
            text: match.toString(),
            same: match.startContainer === node,
          }
        })
        assert.deepEqual(out.checks, [0, 0])
        assert.equal(out.row, 1706)
        assert.equal(out.top, 1706 * 20)
        assert.equal(out.text, "ID-1800")
        assert.equal(out.same, true)
        if (usesFlow) assert.equal(out.writes, 0)
      },
    )

    await context.test(
      "a hidden reset keeps scrolled rows in place",
      async () => {
        await open(page)
        await page.addStyleTag({
          content: "[hidden] { display: none !important }",
        })
        const out = await page.evaluate(() => {
          t.scroller.scrollTop = 1000 * 20
          t.layer.sync()
          const group = t.rangeOn("ID-1000").startContainer.parentElement!
          const top = () =>
            group.getBoundingClientRect().top -
            t.layer.element.getBoundingClientRect().top
          const before = top()
          t.rows.splice(1, 0, ["new", "row", "text"])
          t.layer.insert(1)
          return [before, top(), getComputedStyle(group).contentVisibility]
        })
        assert.deepEqual(out, [20000, 20020, "visible"])
      },
    )

    await context.test(
      "fractional heights and zoom do not accumulate rounding across blocks",
      async () => {
        await open(page)
        const result = await page.evaluate(() => {
          t.layer.destroy()
          const { container } = t.options
          const reference = document.createElement("div")
          reference.style.position = "absolute"
          container.append(reference)
          const errors = []
          for (const height of [15.1, 22]) {
            const layer = window.lib.createTextLayer({
              container,
              scrollElement: t.scroller,
              count: 10000,
              groupSize: 3,
              rowHeight: height,
              getText: (i) => "word" + i,
            })
            const last = blocksOf(layer.element).at(-1)!
            reference.style.top = 9999 * height + "px"
            for (const zoom of ["1", "1.1"]) {
              t.scroller.style.zoom = zoom
              layer.sync()
              errors.push(
                last.getBoundingClientRect().top -
                  reference.getBoundingClientRect().top,
              )
            }
            t.scroller.style.zoom = ""
            layer.destroy()
          }
          return errors
        })
        for (const error of result)
          assert.ok(Math.abs(error) < 0.5, String(result))
      },
    )

    await context.test(
      "removing a row with an empty first cell leaves the next row in its column",
      async () => {
        await open(page)
        const [left, nextLeft] = await page.evaluate(async () => {
          t.rows[0][0] = ""
          t.layer.reset()
          await t.frame()
          t.rows.shift()
          t.layer.remove(0)
          await t.frame()
          const range = t.rangeOn("ID-1")
          return [
            range.getBoundingClientRect().left,
            t.rangeOn("ID-2").getBoundingClientRect().left,
          ]
        })
        assert.equal(left, nextLeft)
      },
    )

    for (const variable of [false, true])
      await context.test(
        `filling an empty first cell keeps the row in its columns${variable ? " at varying heights" : ""}`,
        async () => {
          await open(page, "", { variable, isCut: true })
          const { lefts, found } = await page.evaluate(async () => {
            const { layer, rows, scroller } = t
            const starts = [0, 100]
            for (const i of starts) rows[i] = ["", `x${i}`, `y${i}`]
            layer.reset()
            const lefts: number[][] = []
            const read = async (i: number, words: string[]) => {
              scroller.scrollTop = i * 20
              await t.frame()
              const { left } = scroller.getBoundingClientRect()
              lefts.push(
                words.map((word) =>
                  Math.round(
                    t.rangeOn(word).getBoundingClientRect().left - left,
                  ),
                ),
              )
            }
            for (const i of starts) {
              await read(i, [`x${i}`, `y${i}`])
              const match = t.rangeOn(`x${i}`)
              rows[i] = [`first${i}`, `x${i}`, `y${i}`]
              layer.update(i)
              if (match.toString() !== `x${i}`) throw new Error("Lost match")
              await read(i, rows[i])
              await read(1500, rows[1500].slice(0, 1))
              await read(i, rows[i])
              rows.splice(i, 0, ["", "added", "row"])
              layer.insert(i)
              await read(i, ["added", "row"])
              rows.splice(i, 1)
              layer.remove(i)
              await read(i, rows[i])
            }
            return {
              lefts,
              found: starts.map((i) => {
                const { startContainer, startOffset } = t.rangeOn(`first${i}`)
                return layer.rowOf(startContainer, startOffset)
              }),
            }
          })
          const one = [
            [120, 240],
            [0, 120, 240],
            [0],
            [0, 120, 240],
            [120, 240],
            [0, 120, 240],
          ]
          assert.deepEqual(lefts, [...one, ...one])
          assert.deepEqual(found, [0, 100])
        },
      )

    await context.test(
      "right-to-left cells stay in their column when the first cell is empty",
      async () => {
        await open(page, "", { count: 2, isCut: true })
        const lefts = await page.evaluate(async () => {
          const { layer, rows } = t
          rows[0] = ["", "שלום"]
          rows[1] = ["one", "עולם"]
          layer.reset()
          await t.frame()
          return ["שלום", "עולם"].map(
            (word) => t.rangeOn(word).getBoundingClientRect().left,
          )
        })
        for (const left of lefts)
          assert.ok(Math.abs(left - 120) < 1.5, lefts.join())
      },
    )

    for (const [lineHeight, size] of [
      ["20px", 20],
      ["20px", 22],
      ["20px", 24],
      ["normal", 18],
    ] as const)
      await context.test(
        `${size}px rows of uneven height keep their text at a line height of ${lineHeight}`,
        async () => {
          await open(page, "", {
            variable: true,
            count: 200,
            groupSize: 100,
          })
          const offsets = await page.evaluate(
            async ({ lineHeight, size }) => {
              const { layer, options, scroller } = t
              const sizeOf = (i: number) => (i % 10 ? size : size * 2)
              const starts = [0]
              for (let i = 0; i < 200; i++) starts.push(starts[i] + sizeOf(i))
              const track = document.getElementById("track")!
              track.style.font = `14px/${lineHeight} sans-serif`
              track.style.height = starts[200] + "px"
              options.getRowStart = (i) => starts[i]
              options.getRowSize = sizeOf
              layer.measure()
              const offsets = []
              for (const i of [0, 1, 49, 98, 99]) {
                scroller.scrollTop = starts[i] - 100
                await t.frame()
                const text = t.rangeOn(`ID-${i}`).getBoundingClientRect()
                const top = track.getBoundingClientRect().top + starts[i]
                offsets.push(text.top + text.height / 2 - top - sizeOf(i) / 2)
              }
              return offsets
            },
            { lineHeight, size },
          )
          for (const offset of offsets)
            assert.ok(Math.abs(offset) < 2.5, offsets.join())
        },
      )

    await context.test(
      "text that wraps in a one-row block keeps its line height",
      async () => {
        await open(page, "", { variable: true, count: 20, groupSize: 1 })
        const [first, second] = await page.evaluate(async () => {
          const { layer, rows } = t
          layer.element.style.width = "100px"
          for (const el of layer.element.querySelectorAll<HTMLElement>(
            ".fl-group:not(.fl-ruler)",
          ))
            el.style.whiteSpace = "normal"
          rows[0] = ["alpha bravo charlie delta"]
          layer.update(0)
          await t.frame()
          return ["alpha", "charlie"].map(
            (word) => t.rangeOn(word).getBoundingClientRect().top,
          )
        })
        assert.ok(second - first > 10, `${first}, ${second}`)
      },
    )

    await context.test(
      "a one-row block keeps the line height the app set after a reset",
      async () => {
        await open(page, "", { variable: true, count: 20, groupSize: 1 })
        const lineHeight = await page.evaluate(() => {
          const { layer } = t
          layer.element.style.lineHeight = "24px"
          layer.reset()
          return layer.element.style.lineHeight
        })
        assert.equal(lineHeight, "24px")
      },
    )

    await context.test(
      "resizing the tail leaves earlier groups in place",
      async () => {
        await open(page, "", { variable: true })
        const out = await page.evaluate(() => {
          const reads: number[] = []
          t.options.getRowSize = (i) => {
            reads.push(i)
            return 20
          }
          t.rows.push(["last"])
          t.layer.setCount(t.rows.length)
          const append = Math.min(...reads)
          reads.length = 0
          t.rows.splice(1920, 65)
          t.layer.remove(1920, 65)
          const remove = Math.min(...reads)
          reads.length = 0
          t.rows.splice(1919, 0, ["new"])
          t.layer.insert(1919)
          const insert = Math.min(...reads)
          const groups = blocksOf(t.layer.element)
          return {
            append,
            remove,
            insert,
            tail: Array.from(groups)
              .slice(-3)
              .map((g) => [g.style.top, g.style.height]),
          }
        })
        assert.ok(out.append >= 1950, JSON.stringify(out))
        assert.ok(out.remove >= 1900, JSON.stringify(out))
        assert.ok(out.insert >= 1900, JSON.stringify(out))
        assert.deepEqual(out.tail, [
          ["38000px", "420px"],
          ["38420px", "300px"],
          ["38720px", "20px"],
        ])
      },
    )

    await context.test(
      "appends and large inserts keep blocks near groupSize",
      async () => {
        await page.goto("about:blank")
        await open(page)
        const out = await page.evaluate(async () => {
          const sizes = () =>
            Array.from(
              blocksOf(t.layer.element),
              (g) => g.textContent.split("\n").length,
            )
          t.scroller.scrollTop = 1000 * 20
          await t.frame()
          const r = t.rangeOn("word1010")
          t.rows.splice(10)
          t.layer.setCount(10)
          const r5 = t.rangeOn("word5")
          for (let i = 10; i < 20000; i++)
            t.rows.push([`ID-${i}`, `name${i % 7}`, `note ${i} word${i}`])
          t.layer.setCount(t.rows.length)
          const afterAppend = Math.max(...sizes())
          for (let k = 0; k < 7; k++) {
            t.rows.push(
              ...Array.from({ length: 30 }, (_, i) => [
                `PAGE-${k}-${i}`,
                "p",
                "paged",
              ]),
            )
            t.layer.setCount(t.rows.length)
          }
          const afterPages = Math.max(...sizes())
          const mid = Array.from({ length: 5000 }, (_, i) => [
            `MID-${i}`,
            "m",
            "middle",
          ])
          t.rows.splice(460, 0, ...mid)
          t.layer.insert(460, 5000)
          t.scroller.scrollTop = 0
          await t.frame()
          t.scroller.scrollTop = 15000 * 20
          await t.frame()
          const afterInsert = Math.max(...sizes())
          const text = textOf(t.layer.element)
          let at = 0
          let order: boolean | number = true
          for (let i = 0; i < t.rows.length; i++) {
            const k = text.indexOf(t.rows[i].join("\t"), at)
            if (k < 0) {
              order = i
              break
            }
            at = k
          }
          return {
            afterAppend,
            afterPages,
            afterInsert,
            order,
            kept: r5.toString(),
            row: t.layer.rowOf(r5.startContainer, r5.startOffset),
            count: t.layer.count,
            dropped: r.toString(),
          }
        })
        assert.equal(out.order, true)
        assert.equal(out.count, 25210)
        assert.equal(out.kept, "word5")
        assert.equal(out.row, 5)
        assert.ok(
          out.afterAppend <= 50,
          `append made a block of ${out.afterAppend} rows`,
        )
        assert.ok(
          out.afterPages <= 50,
          `paged appends made a block of ${out.afterPages} rows`,
        )
        assert.ok(
          out.afterInsert <= 100,
          `a middle insert left a block of ${out.afterInsert} rows`,
        )
      },
    )

    await context.test(
      "Blink finishes cutting shown blocks without userAgentData",
      async () => {
        await page.goto("about:blank")
        await open(page, "?insecure", { isCut: true })
        if (name === "firefox") {
          const out = await page.evaluate(async () => {
            const before = t.layer.stats().splitRows
            for (let i = 0; i < 3; i++)
              await new Promise<void>((r) => requestIdleCallback(() => r()))
            return {
              ua: "userAgentData" in navigator,
              before,
              after: t.layer.stats().splitRows,
            }
          })
          assert.equal(out.ua, false)
          assert.ok(out.before < 50, JSON.stringify(out))
          assert.equal(out.after, out.before, JSON.stringify(out))
        } else {
          await page.waitForFunction(
            () => t.layer.stats().splitRows === 50,
            undefined,
            { timeout: 5000 },
          )
          const ua = await page.evaluate(() => "userAgentData" in navigator)
          assert.equal(ua, false)
        }
      },
    )

    await context.test(
      "beforematch reports the revealed row and group to onReveal",
      async () => {
        await open(page)
        const reveals = await page.evaluate(() => {
          t.layer.destroy()
          const calls: {
            row: number | undefined
            groupStart: number
            groupCount: number
          }[] = []
          const layer = window.lib.createTextLayer({
            ...t.options,
            onReveal: (detail) => calls.push(detail),
          })
          t.layer = layer
          const groupA = blocksOf(layer.element)[10]
          groupA.dispatchEvent(new Event("beforematch", { bubbles: true }))
          groupA.removeAttribute("hidden")
          const range = t.rangeOn("word1234")
          const groupB = range.startContainer.parentElement!
          getSelection()!.removeAllRanges()
          getSelection()!.addRange(range)
          groupB.dispatchEvent(new Event("beforematch", { bubbles: true }))
          groupB.removeAttribute("hidden")
          return calls
        })
        assert.deepEqual(reveals, [
          { row: undefined, groupStart: 500, groupCount: 50 },
          { row: 1234, groupStart: 1200, groupCount: 50 },
        ])
      },
    )

    await context.test(
      "lazy merging keeps a hidden group that holds the selection",
      async () => {
        await open(page, "", { isCut: true })
        const out = await page.evaluate(() => {
          t.layer.destroy()
          const idle: IdleRequestCallback[] = []
          window.requestIdleCallback = (fn) => idle.push(fn)
          // Merging waits when removals look slow, and a coarse clock can say so.
          performance.now = () => 0
          const layer = window.lib.createTextLayer({
            ...t.options,
            count: 600,
            groupSize: 50,
            maxSplitRows: 50,
            merge: "lazy",
          })
          t.layer = layer
          const range = t.rangeOn("word10")
          const selectedGroup =
            range.startContainer.parentElement!.closest(".fl-group")!
          t.scroller.scrollTop = 200 * 20
          layer.sync()
          const middleGroup = blocksOf(layer.element)[4]
          getSelection()!.removeAllRanges()
          getSelection()!.addRange(range)
          t.scroller.scrollTop = 500 * 20
          layer.sync()
          for (const run of idle)
            run({ timeRemaining: () => 50, didTimeout: false })
          return {
            selectedHidden: selectedGroup.hasAttribute("hidden"),
            selectedSpacers: selectedGroup.querySelectorAll(".fl-sp").length,
            middleSpacers: middleGroup.querySelectorAll(".fl-sp").length,
            text: range.toString(),
          }
        })
        assert.equal(out.selectedHidden, true, JSON.stringify(out))
        assert.ok(out.selectedSpacers > 0, JSON.stringify(out))
        assert.equal(out.middleSpacers, 0, JSON.stringify(out))
        assert.equal(out.text, "word10")
      },
    )

    await context.test(
      "inserting before row 0 keeps a live range starting at offset 0",
      async () => {
        await open(page)
        const text = await page.evaluate(() => {
          const range = t.rangeOn("ID-0")
          t.rows.unshift(["NEW-0", "fresh", "top"])
          t.layer.insert(0, 1)
          return range.toString()
        })
        assert.equal(text, "ID-0")
      },
    )

    await context.test(
      "setColumns and container resizes move already split cells",
      async () => {
        await open(page, "", { columns: "100px 1fr 1fr" })
        await page.evaluate(() => {
          t.scroller.style.width = "400px"
        })
        await page.waitForFunction(
          () => {
            const base = t.layer.element.getBoundingClientRect().left
            const expected = Math.round(
              100 + (t.layer.element.clientWidth - 100) / 2,
            )
            const actual = Math.round(
              t.rangeOn("note\\s2").getBoundingClientRect().left - base,
            )
            return (
              t.layer.element.clientWidth <= 400 &&
              Math.abs(actual - expected) <= 1
            )
          },
          undefined,
          { timeout: 3000 },
        )
        const updated = await page.evaluate(() => {
          t.layer.setColumns([0, 150, 310])
          const base = t.layer.element.getBoundingClientRect().left
          return ["name2", "note\\s2"].map((w) =>
            Math.round(t.rangeOn(w).getBoundingClientRect().left - base),
          )
        })
        assert.deepEqual(updated, [150, 310])
      },
    )

    await context.test(
      "columns stay in line when the font changes without a resize",
      async () => {
        await page.setViewportSize({ width: 500, height: 600 })
        await open(page, "", { columns: "120px 120px 1fr" })
        await page.addStyleTag({
          content: `
            #scroller { width: 400px; font: 12px Arial, sans-serif }
            @media (min-width: 600px) { #scroller { font-size: 16px } }
            #scroller.large { font-size: 20px }
            #scroller.bold { font-weight: bold }
            #scroller span { position: relative; width: 50px; font-size: 9px }
            #scroller.serif { font-family: serif }
          `,
        })
        const offsets = () =>
          page.evaluate(async () => {
            await t.frame()
            const base = t.layer.element.getBoundingClientRect().left
            // Rows 2 and 1009 are on screen in turn, so one group is hidden.
            const read = (words: string[]) =>
              words.map((w) =>
                Math.round(t.rangeOn(w).getBoundingClientRect().left - base),
              )
            const top = read(["name2", "note\\s2"])
            t.scroller.scrollTop = 1000 * 20
            t.layer.sync()
            const far = read(["note\\s1009"])
            t.scroller.scrollTop = 0
            t.layer.sync()
            return [...top, ...far]
          })
        const lined = [120, 240, 240]
        assert.deepEqual(await offsets(), lined)
        await page.setViewportSize({ width: 800, height: 600 })
        assert.deepEqual(await offsets(), lined, "media query")
        for (const name of ["large", "bold", "serif"]) {
          await page.evaluate((name) => t.scroller.classList.add(name), name)
          assert.deepEqual(await offsets(), lined, name)
        }
        const measured = await page.evaluate(() => {
          t.scroller.className = "bold"
          t.layer.measure()
          const base = t.layer.element.getBoundingClientRect().left
          return Math.round(
            t.rangeOn("note\\s2").getBoundingClientRect().left - base,
          )
        })
        assert.equal(measured, 240, "measure()")
        await page.evaluate(async () => {
          t.scroller.style.display = "none"
          t.scroller.className = "large"
          await t.frame()
          t.layer.measure()
          t.scroller.style.display = ""
        })
        assert.deepEqual(await offsets(), lined, "shown again")
      },
    )

    await context.test(
      "window scrolling reveals rows at the window scroll offset",
      async () => {
        await open(page)
        const out = await page.evaluate(() => {
          t.layer.destroy()
          t.scroller.remove()
          const header = document.createElement("div")
          header.style.height = "200px"
          const track = document.createElement("div")
          track.style.cssText = "position:relative;height:8000px"
          document.body.append(header, track)
          const layer = window.lib.createTextLayer({
            container: track,
            scrollElement: window,
            count: 400,
            getText: (i) => t.rows[i],
            rowHeight: 20,
            groupSize: 50,
          })
          window.scrollTo(0, 200 + 210 * 20)
          layer.sync()
          const groups = blocksOf(layer.element)
          return Array.from(groups, (el, k) => {
            const style = getComputedStyle(el)
            return style.contentVisibility === "hidden" ||
              style.display === "none"
              ? -1
              : k
          }).filter((k) => k >= 0)
        })
        assert.deepEqual(out, [4])
      },
    )

    await context.test(
      "embedded tabs and newlines in cell text are sanitized",
      async () => {
        await open(page, "", { count: 3 })
        const out = await page.evaluate(() => {
          t.rows[0] = ["a\tb", "c\nd", "e\rf"]
          t.rows[1] = ["row1", "mid", "tail"]
          t.layer.reset(2)
          const selected = t.layer.select(0, 2, 0, 3)?.toString()
          const range = t.rangeOn("tail")
          return {
            selected,
            row: t.layer.rowOf(range.startContainer, range.startOffset),
            text: textOf(t.layer.element),
          }
        })
        assert.deepEqual(out, {
          selected: "e f",
          row: 1,
          text: "a b\tc d\te f\nrow1\tmid\ttail",
        })
      },
    )

    await context.test(
      "TanStack scrollMargin and Virtua startMargin offset group tops",
      async () => {
        await open(page)
        const tops = await page.evaluate(async () => {
          t.layer.destroy()
          const root = "/dist/adapters"
          const {
            createTanstackTextLayer,
          }: typeof import("find-layer/tanstack-virtual") = await import(
            root + "/tanstack-virtual.js"
          )
          const { createVirtuaTextLayer }: typeof import("find-layer/virtua") =
            await import(root + "/virtua.js")
          const margin = 150
          const count = 200
          const items = Array.from({ length: count }, (_, i) => ({
            start: margin + i * 20,
            size: 20,
          }))
          const tanstack = createTanstackTextLayer(
            {
              options: { count, scrollMargin: margin },
              scrollElement: t.scroller,
              measurementsCache: items,
              getTotalSize: () => count * 20,
              scrollToIndex() {},
            },
            {
              container: t.options.container,
              getText: String,
              groupSize: 50,
            },
          )
          const virtua = createVirtuaTextLayer(
            {
              getItemOffset: (i) => margin + i * 20,
              getItemSize: () => 20,
              scrollToIndex() {},
            },
            {
              container: t.options.container,
              scrollElement: t.scroller,
              count,
              getText: String,
              groupSize: 50,
              startMargin: margin,
            },
          )
          const out = {
            tanstack: Array.from(
              blocksOf(tanstack.layer.element),
              (g) => g.style.top,
            ).slice(0, 2),
            virtua: Array.from(
              blocksOf(virtua.layer.element),
              (g) => g.style.top,
            ).slice(0, 2),
          }
          tanstack.destroy()
          virtua.destroy()
          return out
        })
        assert.deepEqual(tops, {
          tanstack: ["0px", "1000px"],
          virtua: ["0px", "1000px"],
        })
      },
    )

    await context.test(
      "Safari diagnostics preserve options and distinguish native scrolling on each list",
      async () => {
        await page.addInitScript(() =>
          Object.defineProperty(navigator, "vendor", {
            value: "Apple Computer, Inc.",
          }),
        )
        for (const list of ["own", "tanstack", "virtua", "react-window"]) {
          await page.goto(
            `${base}test/page/index.html?n=10000&safari=1&selfscroll=0&list=${list}`,
          )
          await page.waitForFunction(() => window.__test)
          await page.locator('a[href*="scenario=order"]').click()
          await page.waitForFunction(() => window.__test?.scenario === "order")
          const result = await page.evaluate(async () => {
            const t = window.__test
            const group = blocksOf(t.layer.element)[30]
            const node = Array.from(group.childNodes).find((n) =>
              n.textContent!.includes("mangotrio"),
            ) as Text
            const start = node.data.indexOf("mangotrio")
            getSelection()!.setBaseAndExtent(node, start, node, start + 9)
            group.dispatchEvent(new Event("beforematch", { bubbles: true }))
            group.removeAttribute("hidden")
            document.dispatchEvent(new Event("selectionchange"))
            await new Promise<number>((r) =>
              requestAnimationFrame(() => requestAnimationFrame(r)),
            )
            t.finish()
            const kinds = t.results().order.events!.map((e) => e.kind)
            return {
              kinds,
              top: t.scroller.scrollTop,
              enabled: t.SELF_SCROLL,
              list: t.LIST,
            }
          })
          assert.equal(result.list, list)
          assert.equal(result.enabled, false)
          assert.equal(result.top, 0)
          for (const kind of [
            "beforematch",
            "selectionchange",
            "onReveal",
            "revealed",
            "frame",
            "self-scroll-skipped",
          ]) {
            assert.ok(result.kinds.includes(kind), `${list} missing ${kind}`)
          }
          assert.equal(
            result.kinds.filter((k) => k === "self-scroll-skipped").length,
            1,
          )
          await page.locator("#toggle-scroll").click()
          await page.waitForFunction(() => window.__test?.SELF_SCROLL)
          assert.equal(
            await page.evaluate(() => window.__test.results().order),
            undefined,
          )
          assert.match(
            await page.evaluate(() => window.__test.report()),
            /self-scroll-skipped/,
          )
        }
      },
    )

    await context.test(
      "a layer mounted during a WebKit resize keeps observing its scroller",
      async () => {
        await page.goto(base + "test/unit/fixture.html?apple")
        await page.waitForFunction(() => window.ready)
        const result = await page.evaluate(async () => {
          const errors: string[] = []
          window.addEventListener("error", (e) => errors.push(e.message))
          const scroller = document.getElementById("scroller")!
          const layer = await new Promise<TextLayer>((resolve) => {
            new ResizeObserver((_, observer) => {
              observer.disconnect()
              resolve(
                window.lib.createTextLayer({
                  container: scroller,
                  scrollElement: scroller,
                  count: 100,
                  groupSize: 10,
                  rowHeight: 24,
                  getText: String,
                }),
              )
            }).observe(scroller)
          })
          const frame = () =>
            new Promise<number>((r) => requestAnimationFrame(r))
          await frame()
          await frame()
          scroller.style.height = "720px"
          await frame()
          await frame()
          return { shown: layer.stats().shownGroups, errors }
        })
        assert.deepEqual(result, { shown: 4, errors: [] })
      },
    )

    await context.test(
      "rows in view stay cut and in their columns inside a scaled page",
      async () => {
        for (const style of [
          "zoom: 0.8",
          "zoom: 1.5",
          "transform: scale(0.8); transform-origin: 0 0",
          "transform: scale(1.2, 0.7); transform-origin: 0 0",
        ]) {
          await open(page)
          const result = await page.evaluate(async (style) => {
            const { t } = window
            document.body.style.cssText = style
            const track = document.getElementById("track")!
            const box = track.getBoundingClientRect()
            const scale = box.width / track.offsetWidth
            const scaleY = box.height / track.offsetHeight
            const missing: number[] = []
            const misplaced: number[] = []
            for (const first of [1000, 1900]) {
              t.scroller.scrollTop = first * 20
              await t.frame()
              const origin = track.getBoundingClientRect()
              for (let row = first; row < first + 15; row++) {
                const word = t.rangeOn(`word${row}`).getBoundingClientRect()
                const id = t.rangeOn(`ID-${row}`).getBoundingClientRect()
                if (!word.width) missing.push(row)
                const lead =
                  `note ${row} `.length * (id.width / `ID-${row}`.length)
                const x = origin.left + 240 * scale + lead
                const y = origin.top + (row + 0.5) * 20 * scaleY
                if (
                  Math.abs(word.left - x) > 2 ||
                  Math.abs((word.top + word.bottom) / 2 - y) > 2
                )
                  misplaced.push(row)
              }
            }
            document.body.removeAttribute("style")
            return { missing, misplaced }
          }, style)
          assert.deepEqual(result, { missing: [], misplaced: [] }, style)
        }
      },
    )

    await context.test("a rotated list draws only a few rows", async () => {
      for (const transform of ["rotate(90deg)", "rotate(45deg)"]) {
        await open(page)
        const shown = await page.evaluate(async (transform) => {
          document.body.style.transform = transform
          t.layer.sync()
          const { shownGroups } = t.layer.stats()
          document.body.removeAttribute("style")
          return shownGroups
        }, transform)
        assert.ok(shown < 5, `${transform}: ${shown} blocks`)
      }
    })

    for (const kind of ["columns", "wrapped text"])
      await context.test(
        `a far match in ${kind} is shown inside a scaled page`,
        async () => {
          for (const [ancestor, scroller, track] of [
            ["zoom: 0.8", "border: 1px solid", ""],
            ["transform: scale(0.8)", "height: 300.5px", ""],
            ["transform: scale(0.8)", "border: 1px solid", "wrapper"],
            ["transform: scale(1.2, 0.7)", "border: 1px solid", ""],
            ...(kind === "columns"
              ? [["transform: scale(1, 0.4)", "border: 1px solid", ""]]
              : []),
          ]) {
            await open(page)
            const top = await page.evaluate(
              async ({ kind, page, scroller, track }) => {
                t.layer.destroy()
                document.body.style.cssText = page
                t.scroller.style.cssText = scroller
                const { container } = t.options
                container.style.height = "1000000px"
                if (track) {
                  const wrapper = document.createElement("div")
                  wrapper.style.height = "1000000px"
                  container.replaceWith(wrapper)
                  wrapper.append(container)
                  container.style.height = "0"
                }
                const make =
                  kind === "columns"
                    ? window.lib.createTextLayer
                    : (
                        await import(
                          "/test/page/lib/find-layer-wrap.js" as string
                        )
                      ).wrapText
                const layer: TextLayer = make({
                  container,
                  scrollElement: t.scroller,
                  count: 50000,
                  getText: (i: number) => `row${i}`,
                  getRowStart: (i: number) => i * 20,
                  getRowSize: () => 20,
                })
                t.layer = layer
                const range = t.rangeOn("row40000")
                getSelection()!.removeAllRanges()
                getSelection()!.addRange(range)
                const hidden =
                  range.startContainer.parentElement!.closest("[hidden]")!
                hidden.dispatchEvent(
                  new Event("beforematch", { bubbles: true }),
                )
                hidden.removeAttribute("hidden")
                await new Promise((r) => setTimeout(r, 200))
                const box = t.rangeOn("row40000").getBoundingClientRect()
                const view = t.scroller.getBoundingClientRect()
                layer.destroy()
                document.body.removeAttribute("style")
                return (box.top + box.bottom - view.top - view.bottom) / 2
              },
              { kind, page: ancestor, scroller, track },
            )
            assert.ok(
              Math.abs(top) < 25,
              `${ancestor}, ${scroller}: ${top}px off`,
            )
          }
        },
      )

    for (const kind of ["fixed", "fractional", "varying", "one row a block"])
      await context.test(
        `edits made together end up like edits laid out one by one (${kind})`,
        async () => {
          await open(page)
          const result = await page.evaluate(async (kind) => {
            t.layer.destroy()
            const isFixed = kind === "fixed" || kind === "fractional"
            const height = kind === "fractional" ? 20.5 : 20
            const sizeOf = (id: number) => (isFixed ? height : 16 + (id % 9))
            let seed = 7
            const random = (max: number) =>
              (seed = (seed * 16807) % 2147483647) % max
            const scripts = Array.from({ length: 12 }, () =>
              Array.from({ length: 20 }, () => ({
                kind: random(5),
                at: random(1e6),
                n: 1 + random(random(4) ? 3 : 60),
                near: random(2) === 1,
              })),
            )

            // Scroll anchoring moves the view after every layout, however many edits it covers.
            t.scroller.style.overflowAnchor = "none"
            async function run(isBatched: boolean) {
              let ids = Array.from({ length: 1000 }, (_, i) => i)
              let next = ids.length
              let starts: number[] = []
              const place = () => {
                let start = 0
                starts = ids.map((id) => (start += sizeOf(id)) - sizeOf(id))
                t.options.container.style.height = start + "px"
              }
              place()
              const layer = window.lib.createTextLayer({
                ...t.options,
                count: ids.length,
                getText: (i) =>
                  kind === "one row a block"
                    ? `row ${ids[i]}`
                    : [`row ${ids[i]}`, `name ${ids[i] % 7}`, "note"],
                groupSize: kind === "one row a block" ? 1 : 10,
                ...(isFixed
                  ? { rowHeight: height }
                  : {
                      rowHeight: undefined,
                      getRowStart: (i) => starts[i],
                      getRowSize: (i) => sizeOf(ids[i]),
                    }),
              })
              const out = []
              for (const [step, script] of scripts.entries()) {
                t.scroller.scrollTop = step * 1500
                await t.frame()
                // The middle of the view, where the user's selection sits.
                const held = ids[Math.floor(ids.length / 2)]
                const match = layer.select(ids.indexOf(held), 0, 4, 8)!
                const heldText = match.toString()
                for (const { kind, at, n, near } of script) {
                  const base = near ? step * 70 : 0
                  const index = Math.min(base + (at % 900), ids.length - 1)
                  if (kind < 2) {
                    ids.splice(
                      index,
                      0,
                      ...Array.from({ length: n }, () => next++),
                    )
                    place()
                    layer.insert(index, n)
                  } else if (kind === 2) {
                    const row = ids.indexOf(held)
                    const count = index < row ? Math.min(n, row - index) : n
                    const from = index === row ? index + 1 : index
                    if (from >= ids.length) continue
                    ids.splice(from, count)
                    place()
                    layer.remove(from, count)
                  } else if (kind === 3) {
                    if (ids[index] === held) continue
                    ids[index] = next++
                    place()
                    layer.update(index)
                    if (!isFixed) layer.measure()
                  } else {
                    ids = ids.concat(Array.from({ length: n }, () => next++))
                    place()
                    layer.setCount(ids.length)
                  }
                  if (!isBatched) layer.sync()
                }
                layer.stats()
                const { top, left } = layer.element.getBoundingClientRect()
                const blocks = blocksOf(layer.element)
                const view = t.scroller.getBoundingClientRect()
                const drawn = []
                let first = 0
                let misplaced = 0
                for (const block of blocks) {
                  const start = starts[first]
                  first += block.textContent.split("\n").length
                  const end =
                    starts[first] ??
                    parseFloat(t.options.container.style.height)
                  // A nested block is placed when it shows.
                  if (kind === "one row a block" && block.hidden) continue
                  const box = block.getBoundingClientRect()
                  if (
                    Math.abs(box.top - top - start) > 0.1 ||
                    Math.abs(box.bottom - top - end) > 0.1
                  )
                    misplaced++
                }
                const range = document.createRange()
                for (const block of blocks) {
                  const walker = document.createTreeWalker(
                    block,
                    NodeFilter.SHOW_TEXT,
                  )
                  if (
                    getComputedStyle(block).contentVisibility === "hidden" ||
                    !block.checkVisibility()
                  )
                    continue
                  for (let n = walker.nextNode(); n; n = walker.nextNode())
                    for (const word of (n as Text).data.matchAll(/[^\t\n]+/g)) {
                      range.setStart(n, word.index)
                      range.setEnd(n, word.index + word[0].length)
                      const box = range.getBoundingClientRect()
                      if (box.bottom > view.top && box.top < view.bottom)
                        drawn.push([
                          word[0],
                          Math.round((box.left - left) * 10),
                          Math.round((box.top - top) * 10),
                        ])
                    }
                }
                out.push({
                  count: layer.count,
                  drawn,
                  // Rows sharing a block can differ, since a block is only split
                  // once it's out of view, but its place can't.
                  misplaced,
                  height: layer.element.style.height,
                  selected: match.toString() === heldText,
                  row: layer.rowOfSelection() === ids.indexOf(held),
                  right:
                    Array.from(blocks, (b) => b.textContent).join("\n") ===
                    ids
                      .map((id) =>
                        kind === "one row a block"
                          ? `row ${id}`
                          : `row ${id}\tname ${id % 7}\tnote`,
                      )
                      .join("\n"),
                })
              }
              layer.destroy()
              return out
            }
            return { batched: await run(true), single: await run(false) }
          }, kind)
          for (const [step, batched] of result.batched.entries()) {
            const single = result.single[step]
            assert.ok(batched.drawn.length > 10)
            assert.deepEqual(batched.drawn, single.drawn, `step ${step}`)
            assert.deepEqual(batched, single)
            assert.equal(batched.misplaced, 0)
            assert.ok(batched.right && batched.selected && batched.row)
          }
        },
      )

    await context.test(
      "scattered edits made together read the layout once",
      async () => {
        await open(page)
        const reads = await page.evaluate(async () => {
          const { layer, scroller, rows } = t
          let reads = 0
          scroller.getBoundingClientRect = () => {
            reads++
            return HTMLElement.prototype.getBoundingClientRect.call(scroller)
          }
          const take = () => {
            const n = reads
            reads = 0
            return n
          }
          const insert = (i: number) => {
            rows.splice(i, 0, ["new"])
            layer.insert(i)
          }
          insert(1000)
          await Promise.resolve()
          const one = take()
          for (let i = 19; i >= 0; i--) insert(i * 90)
          const early = take()
          await Promise.resolve()
          const together = take()
          for (let i = 19; i >= 0; i--) {
            rows.splice(i * 90, 1)
            layer.remove(i * 90)
          }
          await Promise.resolve()
          const removed = take()
          insert(1000)
          layer.sync()
          await Promise.resolve()
          const synced = take()
          for (let i = 0; i < 20; i++) insert(3)
          await Promise.resolve()
          return { one, early, together, removed, synced, inView: take() }
        })
        assert.ok(reads.one > 0)
        assert.deepEqual(reads, {
          one: reads.one,
          early: 0,
          together: reads.one,
          removed: reads.one,
          synced: reads.one,
          // Once right away, and once for the edits after it.
          inView: reads.one * 2,
        })
      },
    )

    for (const variable of [false, true])
      await context.test(
        `a row added in view is cut before the app scrolls (variable=${variable})`,
        async () => {
          await open(page, "", { variable })
          const cells = await page.evaluate(async () => {
            const { layer, rows, scroller, frame } = t
            // Reading it after an edit would lay out the edit.
            const el = layer.element
            scroller.scrollTop = 1e9
            await frame()
            await frame()
            const added: string[][] = []
            // The first row starts a block, and the second joins it.
            for (const id of ["one", "two"]) {
              rows.push([id, "name", "note"])
              layer.setCount(rows.length)
              const last = Array.from(blocksOf(el)).at(-1)!
              added.push([
                last.textContent ?? "",
                ...Array.from(last.childNodes, (n) => n.textContent ?? "")
                  .filter(Boolean)
                  .slice(-2),
              ])
              await frame()
            }
            return added
          })
          const one = "one\tname\tnote"
          assert.deepEqual(cells, [
            [one, "\tname", "\tnote"],
            [`${one}\ntwo\tname\tnote`, "\tname", "\tnote"],
          ])
        },
      )

    for (const variable of [false, true])
      await context.test(
        `the reader's row stays put through scattered edits (variable=${variable})`,
        knownIssue(
          "webkit",
          name,
          "WebKit loses the app's scroll anchor while a layer is drawn",
        ),
        async () => {
          await open(page, "", { variable })
          const moved = await page.evaluate(async () => {
            t.layer.destroy()
            const { rows, options, scroller, frame } = t
            const track = options.container
            // Rows the app draws in normal flow, which the browser can anchor to.
            const draw = () => {
              const row = document.createElement("div")
              row.style.height = "20px"
              return row
            }
            track.style.height = ""
            const layer = window.lib.createTextLayer(options)
            const drawn = rows.map(draw)
            track.append(...drawn)
            scroller.scrollTop = 20010
            await frame()
            const reader = drawn[1000]
            const top = reader.getBoundingClientRect().top
            const moved: number[] = []
            for (const spots of [
              [990, 700, 400, 30],
              [1008, 1005, 1003, 1002],
              [1900, 1500, 1300, 1100],
              [1500, 1004, 900, 30],
            ]) {
              for (const at of spots) {
                rows.splice(at, 0, ["new", "name", "note"])
                drawn[at].before(draw())
                layer.insert(at)
              }
              await frame()
              moved.push(reader.getBoundingClientRect().top - top)
              for (const at of spots.toReversed()) {
                rows.splice(at, 1)
                drawn[at].previousElementSibling!.remove()
                layer.remove(at)
              }
              await frame()
              moved.push(reader.getBoundingClientRect().top - top)
            }
            layer.destroy()
            return moved
          })
          assert.deepEqual(moved, Array(8).fill(0))
        },
      )

    for (const variable of [false, true])
      await context.test(
        `a virtual list keeps the reader's row in place as well as it does alone (variable=${variable})`,
        knownIssue(
          "webkit",
          name,
          "WebKit loses the app's scroll anchor while a layer is drawn",
        ),
        async () => {
          async function run(hasLayer: boolean) {
            await open(page, "", { variable })
            return page.evaluate(async (hasLayer) => {
              const { rows, options, scroller, frame } = t
              const layer = hasLayer ? t.layer : undefined
              if (!hasLayer) t.layer.destroy()
              const track = options.container
              const space = track.appendChild(document.createElement("div"))
              const drawn = new Map<unknown, HTMLElement>()
              // Rows near the view, in normal flow after a spacer.
              function draw() {
                const from = Math.floor(scroller.scrollTop / 20) - 5
                space.style.height = from * 20 + "px"
                const near = rows.slice(from, from + 60)
                for (const [row, el] of drawn)
                  if (!near.includes(row as string[])) {
                    el.remove()
                    drawn.delete(row)
                  }
                let last: HTMLElement = space
                for (const row of near) {
                  let el = drawn.get(row)
                  if (!el) {
                    el = document.createElement("div")
                    el.style.height = "20px"
                    drawn.set(row, el)
                  }
                  if (last.nextSibling !== el) last.after(el)
                  last = el
                }
              }
              scroller.addEventListener("scroll", draw)
              const moved: number[] = []
              for (const top of [20010, 9010, 30010]) {
                scroller.scrollTop = top
                await new Promise((r) => setTimeout(r, 200))
                const reader = drawn.get(rows[top / 20 + 2.5])!
                const before = reader.getBoundingClientRect().top
                for (const at of [400, 300, 200, 30]) {
                  rows.splice(at, 0, ["new", "name", "note"])
                  layer?.insert(at)
                }
                draw()
                await frame()
                moved.push(reader.getBoundingClientRect().top - before)
              }
              // Edits while the page scrolls, in the handler and in later frames.
              const reader = drawn.get(rows[1504])!
              const insert = () => {
                rows.splice(30, 0, ["new", "name", "note"])
                draw()
                // An app can measure its rows before it updates the layer.
                void space.offsetHeight
                layer?.insert(30)
              }
              let before = 0
              scroller.addEventListener(
                "scroll",
                () => {
                  before = reader.getBoundingClientRect().top
                  insert()
                },
                { once: true },
              )
              scroller.scrollTop += 7
              for (let i = 0; i < 6; i++) {
                await new Promise(requestAnimationFrame)
                insert()
              }
              await frame()
              moved.push(reader.getBoundingClientRect().top - before)
              return moved.map(Math.abs)
            }, hasLayer)
          }
          const alone = await run(false)
          const layered = await run(true)
          assert.deepEqual(alone.slice(-1), [0])
          assert.ok(
            layered.every((px, i) => px <= alone[i]),
            JSON.stringify({ alone, layered }),
          )
        },
      )

    for (const [size, note] of [
      [1, "single rows"],
      [12, "more rows than a block holds"],
    ] as const)
      await context.test(
        `scattered inserts place later blocks once (${note})`,
        async () => {
          await open(page)
          const calls = await page.evaluate(async (size) => {
            t.layer.destroy()
            const { rows } = t
            let calls = 0
            const layer = window.lib.createTextLayer({
              ...t.options,
              groupSize: 5,
              rowHeight: undefined,
              getRowStart: (i) => (calls++, i * 20),
              getRowSize: () => 20,
            })
            async function insert(edits: number) {
              calls = 0
              for (let i = 0; i < edits; i++) {
                const at = i * 90 + 3
                rows.splice(
                  at,
                  0,
                  ...Array.from({ length: size }, () => ["new"]),
                )
                layer.insert(at, size)
              }
              await Promise.resolve()
              return calls
            }
            const one = await insert(1)
            const together = await insert(20)
            const largest = Math.max(
              ...Array.from(
                blocksOf(layer.element),
                (g) => g.textContent.split("\n").length,
              ),
            )
            layer.destroy()
            return { one, together, largest }
          }, size)
          assert.ok(calls.one > 400)
          assert.ok(calls.together < calls.one * 3, JSON.stringify(calls))
          // The block in view takes two inserts, and is only split out of view.
          assert.ok(calls.largest <= 29, String(calls.largest))
        },
      )

    for (const variable of [false, true])
      await context.test(
        `reading right after an edit sees it (variable=${variable})`,
        async () => {
          await open(page, "", { variable })
          const out = await page.evaluate(async () => {
            const { layer, rows, rangeOn, scroller, frame } = t
            const el = layer.element
            scroller.scrollTop = 20000
            await frame()
            const topOf = (range: Range) =>
              Math.round(
                range.getBoundingClientRect().top -
                  el.getBoundingClientRect().top,
              )
            const insert = (i: number, id: string) => {
              rows.splice(i, 0, [id, "name", "note"])
              layer.insert(i)
            }
            const match = rangeOn("word1005")
            const start = topOf(match)
            // Reads through the page, with no call on the layer in between.
            insert(3, "early")
            insert(1002, "near")
            const moved = topOf(match) - start
            const height = el.offsetHeight
            rows.splice(0, 1)
            layer.remove(0)
            const back = topOf(match) - start
            const row = layer.rowOf(match.startContainer, match.startOffset)
            // Reads through the layer.
            insert(1500, "far")
            const far = layer.select(1500, 0, 0, 3)!
            const farText = far.toString()
            const farTop = topOf(far)
            const selected = layer.rowOfSelection()
            insert(1700, "focus")
            layer.focusRow(1700)
            const focused =
              document.activeElement!.textContent!.includes("focus")
            insert(1600, "last")
            const blocks = blocksOf(layer.element)
            const bottom =
              Array.from(blocks).at(-1)!.getBoundingClientRect().bottom -
              el.getBoundingClientRect().top
            insert(5, "stats")
            const { shownGroups } = layer.stats()
            layer.sync()
            return {
              moved,
              height,
              back,
              row,
              farText,
              farTop,
              selected,
              focused,
              bottom,
              count: layer.count,
              sameGroups: shownGroups === layer.stats().shownGroups,
            }
          })
          assert.deepEqual(out, {
            moved: 40,
            height: 2002 * 20,
            back: 20,
            row: 1006,
            farText: "far",
            farTop: out.farTop,
            selected: 1500,
            focused: true,
            bottom: 2004 * 20,
            count: 2005,
            sameGroups: true,
          })
          assert.equal(Math.floor(out.farTop / 20), 1500)
        },
      )

    await context.test(
      "a match revealed right after edits lands on its row",
      async () => {
        await open(page, "", { variable: true })
        const out = await page.evaluate(async () => {
          t.layer.destroy()
          const reveals: (number | undefined)[] = []
          t.options.onReveal = ({ row }) => reveals.push(row)
          const layer = (t.layer = window.lib.createTextLayer(t.options))
          const match = t.rangeOn("word1500")
          const block = match.startContainer.parentElement!
          for (const i of [10, 700, 1400]) {
            t.rows.splice(i, 0, ["new"])
            layer.insert(i)
          }
          getSelection()!.removeAllRanges()
          getSelection()!.addRange(match)
          block.dispatchEvent(new Event("beforematch", { bubbles: true }))
          block.removeAttribute("hidden")
          await t.frame()
          await t.frame()
          const box = match.getBoundingClientRect()
          const view = t.scroller.getBoundingClientRect()
          return {
            reveals,
            word: match.toString(),
            inView: box.top >= view.top && box.bottom <= view.bottom,
          }
        })
        assert.deepEqual(out, {
          reveals: [1503],
          word: "word1500",
          inView: true,
        })
      },
    )

    await context.test(
      "many edits at one row keep blocks small, and destroy drops the rest",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          const { layer, rows, options } = t
          for (let i = 0; i < 1000; i++) {
            rows.splice(1525, 0, ["new " + i])
            layer.insert(1525)
          }
          const largest = Math.max(
            ...Array.from(
              blocksOf(layer.element),
              (g) => g.textContent.split("\n").length,
            ),
          )
          rows.splice(0, 1)
          layer.remove(0)
          layer.destroy()
          options.getText = () => {
            throw new Error("read after destroy")
          }
          await Promise.resolve()
          return { largest, attached: layer.element.isConnected }
        })
        assert.ok(out.largest <= 101, String(out.largest))
        assert.equal(out.attached, false)
      },
    )

    await context.test("no page errors", () => assert.deepEqual(errors, []))
  })
}
