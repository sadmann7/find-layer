import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { engines } from "./engines.ts"
import { serve } from "../../bench/lib.ts"
import type { Page } from "playwright"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

// Each cell is dragged across, and should copy its own text.
const layouts = {
  "scrolled sideways": ["inner0c3", "outer2"],
  "beside an outer cell": ["outer1", "inner0", "outer2"],
  "under a sticky cell": ["outer1", "inner0c3"],
  "under a sticky header": ["header", "inner4"],
  "scrolled by a web component": ["outer0", "outer2"],
  "beside an outer cell pinned elsewhere": ["pinned1", "inner0", "outer2"],
  "with its own pinned cell": ["own pin", "inner0", "outer2"],
  "loading in a detail row": ["outer0", "outer2"],
  "loading beside an outer cell": ["outer1", "outer2"],
  "loading below a list with pinned cells": ["pinned0", "outer0", "outer3"],
}
type Layout =
  | keyof typeof layouts
  | "in a detail row"
  | "beside an empty outer cell"
  | "beside an outer cell with the same text"
type First = "outer" | "inner"

async function open(page: Page, layout: Layout, first: First) {
  await page.goto(`${base}test/unit/fixture.html`)
  await page.waitForFunction(() => window.ready)
  await page.evaluate(
    ([layout, first]) => {
      const has = (part: string) => layout.includes(part)
      const isTall = has("header")
      const isWide = has("sideways") || has("sticky cell")
      const isBelow = has("below")
      const isSlotted = has("web component")
      const hasPins = has("elsewhere") || has("below")
      const make = (style: string, parent?: Element, name?: string) => {
        const el = document.createElement("div")
        el.style.cssText = style
        if (name !== undefined) {
          el.className = "cell"
          el.dataset.name = el.textContent = name
        }
        parent?.append(el)
        return el
      }
      const scroller = make(
        "position:relative;width:600px;height:200px;overflow:auto;font:14px/30px sans-serif",
      )
      document.body.replaceChildren(scroller)

      function addList(parent: Element, name: string, rows: number, cols = 1) {
        const list = make("", make("position:relative", parent))
        for (let i = 0; i < rows; i++) {
          const row = make(`display:flex;min-height:30px`, list)
          if (cols > 1) row.style.width = "1200px"
          for (let c = 0; c < cols; c++)
            make("flex:1;height:30px", row, `${name}${i}${c ? `c${c}` : ""}`)
        }
        return list
      }
      const textOf = (list: Element) =>
        Array.from(list.children, (row) => {
          const cells = row.querySelectorAll<HTMLElement>(":scope > .cell")
          return cells.length
            ? Array.from(cells, (cell) => cell.textContent!)
            : [""]
        })
      function addLayer(
        list: Element,
        scrollElement: HTMLElement,
        text: string[][],
        tops?: number[],
      ) {
        window.lib.createTextLayer({
          container: make(
            "position:absolute;inset:0;pointer-events:none",
            list.parentElement!,
          ),
          scrollElement,
          count: text.length,
          getText: (i) => text[i],
          ...(tops
            ? {
                getRowStart: (i) => tops[i],
                getRowSize: (i) => tops[i + 1] - tops[i],
              }
            : { rowHeight: 30 }),
          visibleText: window.appText({ cells: ".cell" }),
        })
      }

      const pane = hasPins ? make("margin-left:100px", scroller) : scroller
      const outer = addList(pane, "outer", isBelow ? 4 : 12)
      let parent: Element = scroller
      let innerScroller: HTMLElement = scroller
      if (!isBelow) {
        const row = outer.children[1]
        const own = row.firstElementChild as HTMLElement
        if (!has("outer cell") && !has("sticky cell")) own.remove()
        if (has("elsewhere")) own.remove()
        if (has("same text")) own.textContent = "inner0"
        if (has("empty")) own.textContent = ""
        if (has("sticky cell")) {
          own.style.cssText =
            "flex:none;width:100px;height:30px;position:sticky;left:0;z-index:1;background:#fff"
          outer.parentElement!.style.width = "1300px"
        }
        parent = make("flex:1;min-width:0;position:relative", row)
        if (has("sideways")) {
          innerScroller = parent as HTMLElement
          innerScroller.style.cssText =
            "flex:none;width:400px;height:30px;overflow:auto"
        }
        if (isSlotted) {
          const shadow = parent.attachShadow({ mode: "open" })
          shadow.innerHTML =
            '<div style="height:30px;overflow:auto"><slot></slot></div>'
          innerScroller = shadow.firstElementChild as HTMLElement
          parent = make("", parent)
        }
      }
      const isLoading = has("loading")
      const inner = addList(
        parent,
        "inner",
        isLoading ? 0 : isTall || isSlotted ? 9 : 1,
        isWide ? 4 : 1,
      )
      if (isLoading) inner.style.height = "30px"
      const outerText = textOf(outer)
      const innerText = isLoading ? [["inner0"]] : textOf(inner)
      if (hasPins)
        for (let i = 0; i < 4; i++) {
          const top = `position:absolute;left:0;top:${i * 30}px`
          make(`${top};width:100px;height:30px`, scroller, `pinned${i}`)
          outerText[i].unshift(`pinned${i}`)
        }
      if (has("own pinned")) {
        inner.parentElement!.style.marginLeft = "100px"
        const pin = "position:absolute;left:0;top:0;width:100px;height:30px"
        make(pin, parent, "own pin")
        innerText[0].unshift("own pin")
      }
      if (isTall) {
        const header = make(
          "position:sticky;top:0;height:30px;margin-bottom:-30px;z-index:2;background:#fff",
          undefined,
          "header",
        )
        outer.before(header)
      }
      const tops = Array.from({ length: 13 }, (_, i) =>
        i < 2 ? i * 30 : i * 30 + 240,
      )
      const layers = [
        () => addLayer(outer, scroller, outerText, isTall ? tops : undefined),
        () => addLayer(inner, innerScroller, innerText),
      ]
      if (first === "inner") layers.reverse()
      for (const add of layers) add()
      if (has("sideways")) innerScroller.scrollLeft = 800
      if (has("sticky cell")) scroller.scrollLeft = 700
      if (isTall) scroller.scrollTop = 90
    },
    [layout, first] as const,
  )
  await page.waitForTimeout(150)
}

const copied = (page: Page) =>
  page.evaluate(() => {
    const event = new ClipboardEvent("copy", {
      bubbles: true,
      cancelable: true,
      clipboardData: new DataTransfer(),
    })
    document.dispatchEvent(event)
    return event.clipboardData!.getData("text/plain")
  })

async function drag(page: Page, from: string, to = from) {
  const pointIn = async (name: string, x: number) => {
    const box = (await page.locator(`[data-name="${name}"]`).boundingBox())!
    return [box.x + x, box.y + 15] as const
  }
  await page.mouse.move(...(await pointIn(from, 1)))
  await page.mouse.down()
  await page.mouse.move(...(await pointIn(to, 60)), { steps: 5 })
  await page.mouse.up()
  return copied(page)
}

const rightClick = (page: Page, name: string) =>
  page.locator(`[data-name="${name}"]`).click({ button: "right" })

for (const [name, type] of engines)
  test(`${name}: a list with another in its row or its scroller`, async (t) => {
    const browser = await type.launch()
    t.after(() => browser.close())
    const page = await browser.newPage()

    for (const first of ["outer", "inner"] as const) {
      for (const [layout, cells] of Object.entries(layouts))
        await t.test(`${layout}, ${first} first`, async () => {
          await open(page, layout as Layout, first)
          const found: string[] = []
          for (const cell of cells) {
            found.push(await drag(page, cell))
            await page.evaluate(() => getSelection()!.removeAllRanges())
          }
          const expected = cells.map((cell) => (cell === "header" ? "" : cell))
          assert.deepEqual(found, expected)
        })

      await t.test(`beside an empty outer cell, ${first} first`, async () => {
        await open(page, "beside an empty outer cell", first)
        assert.equal(await drag(page, "outer1", "outer2"), "\nouter2")
      })

      await t.test(`the same text in both, ${first} first`, async () => {
        await open(page, "beside an outer cell with the same text", first)
        assert.equal(await drag(page, "outer1", "outer2"), "inner0\nouter2")
      })

      await t.test(`a right-click across it, ${first} first`, async () => {
        await open(page, "in a detail row", first)
        const text = "outer0\n\nouter2\nouter3"
        assert.equal(await drag(page, "outer0", "outer3"), text)
        await rightClick(page, "inner0")
        assert.equal(await copied(page), text)
      })

      // Firefox keeps every selection on a right-click.
      if (name === "chromium")
        await t.test(`a right-click beside it, ${first} first`, async () => {
          await open(page, "beside an outer cell", first)
          assert.equal(await drag(page, "outer1"), "outer1")
          await rightClick(page, "inner0")
          assert.equal(await copied(page), "")
        })
    }
  })
