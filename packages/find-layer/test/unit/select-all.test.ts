// Ctrl/Cmd+A and copy on a page with a list, against the same page with every
// row drawn.
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import type { Page } from "playwright"
import { engines, knownIssue } from "./engines.ts"
import { addLayerReaders } from "./layer-dom.ts"
import { serve } from "../../bench/lib.ts"
import type { TextLayer } from "../../src/core/text-layer.ts"

declare global {
  interface Window {
    layers: TextLayer[]
    isWaiting?: boolean
  }
}

interface Setup {
  kind: "one" | "cells" | "varying" | "single"
  isDrawn?: boolean
  hasText?: boolean
  field?: keyof typeof fields
  lists?: number
  scroll?: number
  isShadow?: boolean
  emptyEvery?: number
  isPlain?: boolean
}

const COUNT = 2000
const fields = {
  input: "<input value=field>",
  textarea: "<textarea>field</textarea>",
  editor: "<div contenteditable>field</div>",
  "shadow input":
    "<div><template shadowrootmode=open><input value=field></template></div>",
}
const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
let fixture: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

async function open(page: Page, setup: Setup) {
  await page.goto(`${base}test/unit/${fixture}`)
  await page.waitForFunction(() => window.ready)
  await page.evaluate(
    ({ setup, count, field }) => {
      const {
        kind,
        isDrawn,
        hasText,
        lists = 1,
        scroll = 0,
        isShadow,
        emptyEvery,
        isPlain,
      } = setup
      const first = document.getElementById("scroller")!
      const layers: TextLayer[] = []
      for (let n = 0; n < lists; n++) {
        const scroller = n ? (first.cloneNode(true) as HTMLElement) : first
        if (n) document.body.append(scroller)
        let track = scroller.firstElementChild as HTMLElement
        if (n) track.replaceChildren()
        const textOf = (i: number) =>
          kind === "cells"
            ? [`ID-${n}-${i}`, `Acme ${i}`, "note"]
            : emptyEvery && i % emptyEvery === emptyEvery - 1
              ? ""
              : `Row ${n}-${i}`
        if (isShadow) {
          const host = track
          host.style.height = `${count * 20}px`
          track = document.createElement("div")
          track.style.cssText = "position:relative;height:100%"
          host.attachShadow({ mode: "open" }).append(track)
        }
        if (isDrawn) {
          track.style.whiteSpace = "pre"
          for (let i = 0; i < count; i++) {
            const row = document.createElement("div")
            row.append([textOf(i)].flat().join("\t"))
            track.append(row)
          }
          continue
        }
        if (!isShadow) track.style.height = `${count * 20}px`
        const isVarying = kind === "varying" || kind === "single"
        layers.push(
          window.lib.createTextLayer({
            container: track,
            scrollElement: scroller,
            count,
            getText: textOf,
            columns: kind === "cells" ? [0, 120, 240] : undefined,
            ...(isVarying
              ? { getRowStart: (i) => i * 20, getRowSize: () => 20 }
              : { rowHeight: 20 }),
            groupSize: kind === "single" ? 1 : undefined,
            selectable: isPlain ? undefined : window.mouseSelection,
          }),
        )
        scroller.scrollTop = scroll * count * 20
      }
      if (hasText) {
        first.insertAdjacentHTML(
          "beforebegin",
          "<h1>Head <i>x</i></h1><p>a</p>",
        )
        document.body.insertAdjacentHTML("beforeend", "<p>foot</p>")
      }
      if (field)
        document.body.prepend(...Document.parseHTMLUnsafe(field).body.children)
      window.layers = layers
    },
    { setup, count: COUNT, field: setup.field && fields[setup.field] },
  )
  await page.waitForTimeout(100)
}

async function copy(page: Page) {
  await page.keyboard.press("ControlOrMeta+C")
  const data = page.evaluate(
    () =>
      new Promise<{ text: string; html: string }>((resolve) => {
        const field = document.createElement("textarea")
        field.style.cssText = "position:fixed;top:0"
        document.body.append(field)
        field.focus({ preventScroll: true })
        field.addEventListener("paste", (event) => {
          resolve({
            text: event.clipboardData!.getData("text/plain"),
            html: event.clipboardData!.getData("text/html"),
          })
          field.remove()
          delete window.isWaiting
        })
        window.isWaiting = true
      }),
  )
  await page.waitForFunction(() => window.isWaiting)
  await page.keyboard.press("ControlOrMeta+V")
  return data
}

async function copyAll(page: Page, setup: Setup) {
  await open(page, setup)
  await page.keyboard.press("ControlOrMeta+A")
  return copy(page)
}

// A long diff of two copies takes minutes to print.
function assertSame(actual: string, expected: string, message: string) {
  if (actual === expected) return
  const a = actual.split("\n")
  const b = expected.split("\n")
  const at = b.findIndex((line, i) => line !== a[i])
  assert.fail(
    `${message}: ${a.length} lines, not ${b.length}; line ${at} is ${JSON.stringify(a[at])}, not ${JSON.stringify(b[at])}`,
  )
}

test("select all and copy", { concurrency: false }, async (context) => {
  // Chromium keeps blocks uncut in lists hidden from screen readers.
  const runs = engines.flatMap(([name, engine]) => [
    { name, engine, label: name, file: "fixture.html" },
    { name, engine, label: `${name} app text`, file: "fixture.html?apptext" },
    ...(name === "chromium"
      ? [{ name, engine, label: "uncut", file: "fixture.html?ariahidden" }]
      : []),
  ])
  for (const { name, engine, label, file } of runs) {
    fixture = file
    const browser = await engine.launch()
    const page = await browser.newPage()
    await addLayerReaders(page)
    for (const kind of ["one", "cells", "varying", "single"] as const)
      for (const hasText of [true, false])
        await context.test(
          `${label}: ${kind}${hasText ? " with text around" : ""}`,
          async () => {
            const setup = { kind, hasText }
            const all = await copyAll(page, { ...setup, isDrawn: true })
            assert.ok(all.text.split("\n").length >= COUNT)
            for (const scroll of [0, 0.5, 1]) {
              const { text } = await copyAll(page, { ...setup, scroll })
              assertSame(text, all.text, `scrolled ${scroll}`)
            }
          },
        )
    for (const kind of ["cells", "varying", "single"] as const)
      for (const isPlain of [false, true])
        await context.test(
          `${label}: ${kind}${isPlain ? " without mouse selection" : ""}, Shift+Down keeps to rows before a scroll event`,
          knownIssue(
            `${name} ${kind === "cells"}`,
            "firefox false",
            "Firefox can't extend a selection into an absolutely positioned block",
          ),
          async () => {
            await open(page, { kind, hasText: true, isPlain, emptyEvery: 10 })
            await page.evaluate(() => {
              window.addEventListener(
                "scroll",
                (event) => event.stopImmediatePropagation(),
                true,
              )
              window.layers[0].select(90, 0, 0, 1)
            })
            for (let i = 0; i < 25; i++)
              await page.keyboard.press("Shift+ArrowDown")
            const row = await page.evaluate(() => {
              const { focusNode, focusOffset } = getSelection()!
              return window.layers[0].rowOf(focusNode!, focusOffset)
            })
            assert.equal(row, 115)
          },
        )
    for (const field of ["input", "textarea"] as const)
      await context.test(`${label}: ${field} first on the page`, async () => {
        const setup = { kind: "one", field } as const
        const all = await copyAll(page, { ...setup, isDrawn: true })
        const { text } = await copyAll(page, { ...setup, scroll: 0.5 })
        assertSame(text, all.text, field)
      })
    for (const field of Object.keys(fields) as (keyof typeof fields)[])
      await context.test(`${label}: ${field} copies its own text`, async () => {
        for (const isShadow of [false, true]) {
          await open(page, { kind: "one", field, isShadow })
          await page.locator("input,textarea,[contenteditable]").focus()
          await page.keyboard.press("ControlOrMeta+A")
          assert.equal((await copy(page)).text, "field", `shadow ${isShadow}`)
        }
      })
    await context.test(
      `${label}: rows copy while a field has focus`,
      async () => {
        await open(page, { kind: "one", field: "input" })
        const focused = await page.evaluate(() => {
          document.querySelector("input")!.select()
          window.layers[0].select(5, 0, 0, 7)
          return document.activeElement!.localName
        })
        assert.equal(focused, "input")
        // Firefox copies the focused field instead.
        const expected = name === "firefox" ? "field" : "Row 0-5"
        assert.equal((await copy(page)).text, expected)
      },
    )
    await context.test(`${label}: several lists`, async () => {
      for (const hasText of [true, false]) {
        const setup = { kind: "one", lists: 2, hasText } as const
        const all = await copyAll(page, { ...setup, isDrawn: true })
        const { text } = await copyAll(page, { ...setup, scroll: 0.5 })
        assertSame(text, all.text, hasText ? "text around" : "only lists")
      }
    })
    await context.test(`${label}: a shadow root`, async () => {
      const setup = { kind: "one", isShadow: true } as const
      const around = { ...setup, hasText: true }
      const all = await copyAll(page, { ...around, isDrawn: true })
      const { text } = await copyAll(page, { ...around, scroll: 0.5 })
      assertSame(text, all.text, "text around")
    })
    // There's no drawn page to compare with, because Chromium copies nothing
    // from one that is all shadow root.
    await context.test(
      `${label}: only a shadow root`,
      knownIssue(
        name,
        "webkit",
        "WebKit can't select a page that is all shadow root",
      ),
      async () => {
        const setup = { kind: "one", isShadow: true, scroll: 0.5 } as const
        const { text } = await copyAll(page, setup)
        const rows = Array.from({ length: COUNT }, (_, i) => `Row 0-${i}`)
        assertSame(text.trim(), rows.join("\n"), "only the list")
      },
    )
    await context.test(`${label}: empty rows`, async () => {
      for (const kind of ["one", "single"] as const) {
        await open(page, { kind, hasText: true, emptyEvery: 100 })
        await page.keyboard.press("ControlOrMeta+A")
        const { text } = await copy(page)
        const lines = text.split(/\r?\n/)
        const from = lines.indexOf("Row 0-0")
        assert.ok(from > 0, kind)
        const rows = Array.from({ length: COUNT }, (_, i) =>
          i % 100 === 99 ? "" : `Row 0-${i}`,
        )
        assertSame(
          lines.slice(from, from + COUNT).join("\n"),
          rows.join("\n"),
          kind,
        )
      }
    })
    await context.test(`${label}: the page keeps its format`, async () => {
      const { html } = await copyAll(page, { kind: "one", hasText: true })
      assert.match(html, /<i[^>]*>x<\/i>/)
      assert.match(html, /Row 0-1000/)
    })
    await context.test(`${label}: one end in the list`, async () => {
      const select = (isDrawn: boolean, edge: "h1" | "p:last-of-type") =>
        page.evaluate(
          ({ isDrawn, edge }) => {
            const outside = document.querySelector(edge)!.firstChild!
            const row = isDrawn
              ? document.querySelectorAll("#track > div")[700].firstChild!
              : (window.layers[0].select(700, 0, 0, 3),
                getSelection()!.anchorNode!)
            const at = isDrawn ? 4 : getSelection()!.anchorOffset + 4
            getSelection()!.setBaseAndExtent(row, at, outside, 2)
          },
          { isDrawn, edge },
        )
      for (const edge of ["h1", "p:last-of-type"] as const) {
        const texts = []
        for (const isDrawn of [true, false]) {
          await open(page, { kind: "one", hasText: true, isDrawn })
          await select(isDrawn, edge)
          texts.push((await copy(page)).text)
        }
        assertSame(texts[1], texts[0], edge)
      }
    })
    // The other engines end a drag from the page before the list, where the rows
    // themselves have no text.
    for (const isShadow of name === "chromium" ? [false, true] : [])
      await context.test(
        `${label}: a drag into the list${isShadow ? " in a shadow root" : ""}`,
        async () => {
          await open(page, { kind: "one", hasText: true, isShadow })
          await page.evaluate(async () => {
            document.getElementById("scroller")!.scrollTop = 1900
            await new Promise((resolve) => setTimeout(resolve, 100))
          })
          const title = (await page.locator("h1").boundingBox())!
          const list = (await page.locator("#scroller").boundingBox())!
          await page.mouse.move(title.x + 1, title.y + title.height / 2)
          await page.mouse.down()
          await page.mouse.move(list.x + 30, list.y + 210, { steps: 8 })
          await page.mouse.up()
          await page.evaluate(async () => {
            document.getElementById("scroller")!.scrollTop = 0
            await new Promise((resolve) => setTimeout(resolve, 100))
          })
          const { text } = await copy(page)
          const lines = text.split(/\r?\n/)
          const rows = lines.slice(lines.indexOf("Row 0-0"))
          assert.ok(rows.length > 100 && rows.length < 115, `${rows.length}`)
          rows.slice(0, -1).forEach((row, i) => assert.equal(row, `Row 0-${i}`))
        },
      )
    await context.test(`${label}: after edits and scrolling`, async () => {
      const setup = { kind: "one", hasText: true } as const
      const all = await copyAll(page, { ...setup, isDrawn: true })
      await open(page, setup)
      await page.evaluate(async () => {
        const [layer] = window.layers
        const scroller = document.getElementById("scroller")!
        scroller.scrollTop = 9000
        await new Promise((resolve) => setTimeout(resolve, 100))
        layer.remove(440, 150)
        layer.insert(440, 150)
        layer.update(445)
        layer.select(1500, 0, 0, 3)
        scroller.scrollTop = 0
        await new Promise((resolve) => setTimeout(resolve, 100))
      })
      await page.keyboard.press("ControlOrMeta+A")
      assertSame((await copy(page)).text, all.text, "edited")
    })
    await context.test(
      `${label}: a copy leaves the list as it was`,
      async () => {
        await open(page, { kind: "cells", hasText: true, scroll: 0.5 })
        const state = () =>
          page.evaluate(
            async (isUncut) => {
              await new Promise((resolve) =>
                requestAnimationFrame(() => setTimeout(resolve)),
              )
              const { element } = window.layers[0]
              return [
                document.getElementById("scroller")!.scrollTop,
                isUncut ? textOf(element) : element.outerHTML,
              ]
            },
            name === "chromium" && label !== name,
          )
        await page.waitForTimeout(500)
        await page.keyboard.press("ControlOrMeta+A")
        const before = await state()
        await page.evaluate(() => {
          const texts = document.createTreeWalker(
            window.layers[0].element,
            NodeFilter.SHOW_TEXT,
          )
          const nodes: Node[] = []
          while (texts.nextNode()) nodes.push(texts.currentNode)
          Object.assign(window, { nodes })
        })
        await page.keyboard.press("ControlOrMeta+C")
        assert.deepEqual(await state(), before)
        assert.ok(
          await page.evaluate(() =>
            (window as unknown as { nodes: Node[] }).nodes.every(
              (node) => node.isConnected,
            ),
          ),
        )
      },
    )
    await context.test(`${label}: the app's copy handler wins`, async () => {
      for (const target of ["body", "window"]) {
        await open(page, { kind: "one", hasText: true })
        await page.evaluate((target) => {
          const at = target === "body" ? document.body : window
          at.addEventListener("copy", (event) => {
            const { clipboardData } = event as ClipboardEvent
            clipboardData!.setData("text/plain", "from the app")
            event.preventDefault()
          })
        }, target)
        await page.keyboard.press("ControlOrMeta+A")
        assert.equal((await copy(page)).text, "from the app")
      }
    })
    await browser.close()
  }
})

test("Safari's rich text gets each hidden row once", async () => {
  const selected = engines.filter(([name]) => name !== "firefox")
  for (const [name, engine] of selected) {
    fixture = "fixture.html?apple"
    const browser = await engine.launch()
    const page = await browser.newPage()
    for (const kind of ["cells", "varying"] as const) {
      await open(page, { kind, hasText: true })
      await page.keyboard.press("ControlOrMeta+A")
      const drawnHidden = page.evaluate(
        () =>
          new Promise<number[]>((resolve) => {
            window.addEventListener("copy", () => {
              const count = () =>
                Array.from(
                  window.layers[0].element.querySelectorAll("[hidden]"),
                ).filter(
                  (el) =>
                    !(el as HTMLElement).style.contentVisibility &&
                    getComputedStyle(el).display !== "none",
                ).length
              const during = count()
              requestAnimationFrame(() => resolve([during, count()]))
            })
            window.isWaiting = true
          }),
      )
      await page.waitForFunction(() => window.isWaiting)
      await page.keyboard.press("ControlOrMeta+C")
      const [during, after] = await drawnHidden
      assert.equal(during, 0, `${name} ${kind}`)
      assert.ok(after > 0, `${name} ${kind}`)
    }
    await browser.close()
  }
})

test("Ctrl+A is as fast in Chromium with one row a block", async (t) => {
  for (const [name, engine] of engines) {
    if (name !== "chromium") continue
    const browser = await engine.launch()
    t.after(() => browser.close())
    const page = await browser.newPage()
    const time = async (groupSize: number) => {
      await page.goto(`${base}test/unit/fixture.html`)
      await page.waitForFunction(() => window.ready)
      await page.evaluate((groupSize) => {
        const count = 10_000
        const track = document.getElementById("track")!
        track.style.height = `${count * 20}px`
        window.lib.createTextLayer({
          container: track,
          scrollElement: document.getElementById("scroller")!,
          count,
          getText: (i) => `Row ${i}`,
          getRowStart: (i) => i * 20,
          getRowSize: () => 20,
          groupSize,
        })
      }, groupSize)
      await page.waitForTimeout(100)
      const start = performance.now()
      await page.keyboard.press("ControlOrMeta+A")
      await page.evaluate(() => new Promise(requestAnimationFrame))
      return performance.now() - start
    }
    const [two, one] = [await time(2), await time(1)]
    assert.ok(one < two * 5 + 100, `${one} ms, not ${two} ms`)
  }
})

test("a new row leaves the other rows' styles alone", async (t) => {
  for (const [name, engine] of engines) {
    if (name !== "chromium") continue
    const browser = await engine.launch()
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.goto(`${base}test/unit/fixture.html`)
    await page.waitForFunction(() => window.ready)
    await page.evaluate(() => {
      const layer = window.lib.createTextLayer({
        container: document.getElementById("track")!,
        scrollElement: document.getElementById("scroller")!,
        count: 1000,
        columns: [0, 100],
        getText: (i) => [`Row ${i}`, "b"],
        getRowStart: (i) => i * 20,
        getRowSize: () => 20,
        groupSize: 1,
      })
      Object.assign(window, { layer })
    })
    await page.waitForTimeout(500)
    await browser.startTracing(page, { categories: ["devtools.timeline"] })
    await page.evaluate(() => {
      const { layer } = window as unknown as { layer: TextLayer }
      layer.insert(1000)
      layer.sync()
    })
    const { traceEvents } = JSON.parse(String(await browser.stopTracing()))
    const restyled = (
      traceEvents as { name: string; args: { elementCount?: number } }[]
    )
      .filter((event) => event.name === "UpdateLayoutTree")
      .map((event) => event.args.elementCount ?? 0)
    assert.ok(restyled.length)
    assert.ok(Math.max(...restyled) < 100, `${restyled} elements`)
  }
})

test("breaks between rows change no text or positions", async (t) => {
  for (const [name, engine] of engines) {
    if (name !== "chromium") continue
    const browser = await engine.launch()
    t.after(() => browser.close())
    const page = await browser.newPage()
    await page.goto(`${base}test/unit/fixture.html`)
    await page.waitForFunction(() => window.ready)
    await page.addStyleTag({
      content: "#track *{user-select:text!important;padding:4px!important}",
    })
    const result = await page.evaluate(async () => {
      const scroller = document.getElementById("scroller")!
      const track = document.getElementById("track")!
      track.style.height = "20000px"
      const options = {
        container: track,
        scrollElement: scroller,
        count: 1000,
        columns: [0, 100],
        getText: (i: number) => [`${i}`, "b"],
        groupSize: 1,
      }
      const blocksOf = (layer: TextLayer) =>
        layer.element.querySelectorAll<HTMLElement>(".fl-group:not(.fl-ruler)")
      const inFlow = window.lib.createTextLayer({ ...options, rowHeight: 20 })
      const inFlowRows = blocksOf(inFlow)
      const distance = inFlowRows[900].offsetTop - inFlowRows[0].offsetTop
      inFlow.destroy()
      const layer = window.lib.createTextLayer({
        ...options,
        getRowStart: (i) => i * 20,
        getRowSize: () => 20,
      })
      scroller.scrollTop = 96 * 20
      await new Promise((resolve) => setTimeout(resolve, 300))
      const rows = blocksOf(layer)
      getSelection()!.setBaseAndExtent(rows[98], 0, rows[101], 0)
      const between = document.createRange()
      between.setStartBefore(rows[98])
      between.setEndBefore(rows[101])
      return {
        distance,
        text: getSelection()!.toString(),
        hasBreak: !!between.cloneContents().querySelector("flbreak"),
        breakHeight: layer.element
          .querySelector("flbreak")!
          .getBoundingClientRect().height,
      }
    })
    assert.deepEqual(result, {
      distance: 18000,
      text: "98\tb99\tb100\tb",
      hasBreak: true,
      breakHeight: 0,
    })
  }
})

test("Find reaches rows in a hidden parent", async (t) => {
  fixture = "fixture.html"
  for (const [name, engine] of engines) {
    const browser = await engine.launch()
    t.after(() => browser.close())
    const page = await browser.newPage()
    await open(page, { kind: "single" })
    const found = await page.evaluate(() =>
      [150, 777, 1999].map((row) => {
        getSelection()!.removeAllRanges()
        return window.find(`Row 0-${row}`) as boolean
      }),
    )
    assert.deepEqual(found, [true, true, true], name)
  }
})
