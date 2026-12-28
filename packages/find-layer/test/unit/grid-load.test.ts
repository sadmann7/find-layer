// Chromium's faster format arrives after the first list is built.
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { engines } from "./engines.ts"
import { addLayerReaders } from "./layer-dom.ts"
import type { Browser, Page, Route } from "playwright"
import type { TextLayer, TextLayerOptions } from "find-layer"
import { serve } from "../../bench/lib.ts"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

declare global {
  // oxlint-disable-next-line no-var
  var cold: {
    layer: TextLayer
    make(options?: Partial<TextLayerOptions>): TextLayer
    grids(): number
    text: string
  }
}

async function open(browser: Browser, isAsked = true) {
  const page = await browser.newPage()
  await addLayerReaders(page)
  const held: Route[] = []
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  let ask!: () => void
  const asked = new Promise<void>((resolve) => (ask = resolve))
  await page.route("**/lib/grid-*.js", (route) => {
    held.push(route)
    ask()
  })
  await page.goto(`${base}test/unit/fixture.html?cold`)
  await page.waitForFunction(() => window.ready)
  await page.evaluate(() => {
    const rows = Array.from({ length: 1000 }, (_, i) => [
      `ID-${i}`,
      `name ${i}`,
    ])
    const track = document.getElementById("track")!
    track.style.height = "20000px"
    const make: (typeof cold)["make"] = (options) =>
      window.lib.createTextLayer({
        container: track,
        scrollElement: document.getElementById("scroller")!,
        count: rows.length,
        getText: (i) => rows[i],
        rowHeight: 20,
        columns: [0, 120],
        ...options,
      })
    const layer = make()
    window.cold = {
      layer,
      make,
      grids: () => cold.layer.element.querySelectorAll(".fl-grid").length,
      text: textOf(layer.element),
    }
  })
  if (isAsked) await asked
  return { page, held, errors }
}

const settle = (page: Page) =>
  page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 400)))

for (const [name, type] of engines) {
  test(name, async (context) => {
    const browser = await type.launch()
    context.after(() => browser.close())

    if (name !== "chromium") {
      await context.test("the format is never asked for", async () => {
        const { page, held } = await open(browser, false)
        await settle(page)
        assert.equal(held.length, 0)
        await page.close()
      })
      return
    }

    await context.test(
      "hidden blocks move to the format when it arrives, and the drawn one keeps its nodes",
      async () => {
        const { page, held, errors } = await open(browser)
        const before = await page.evaluate(() => {
          const block = blocksOf(cold.layer.element)[0]
          const range = document.createRange()
          range.setStart(block.firstChild!, 1)
          range.setEnd(block.firstChild!, 3)
          Object.assign(window, { range })
          return { grids: cold.grids(), match: range.toString() }
        })
        assert.deepEqual(before, { grids: 0, match: "D-" })
        assert.equal(held.length, 1)
        await held[0].continue()
        await page.waitForFunction(() => cold.grids() === 9)
        const state = await page.evaluate(() => ({
          text: textOf(cold.layer.element) === cold.text,
          match: (window as unknown as { range: Range }).range.toString(),
          first: blocksOf(cold.layer.element)[0].classList.contains("fl-grid"),
          next:
            cold
              .make({
                container: document.body.appendChild(
                  document.createElement("div"),
                ),
              })
              .element.querySelectorAll(".fl-grid").length > 0,
        }))
        assert.deepEqual(state, {
          text: true,
          match: "D-",
          first: false,
          next: true,
        })
        assert.deepEqual(errors, [])
        await page.close()
      },
    )

    await context.test(
      "an ariaHidden list's drawn block moves to the format once it hides",
      async () => {
        const { page, held } = await open(browser)
        await page.evaluate(() => {
          cold.layer.destroy()
          cold.layer = cold.make({ ariaHidden: true })
        })
        for (const route of held) await route.continue()
        await page.waitForFunction(() => cold.grids() === 9)
        await page.evaluate(() => {
          document.getElementById("scroller")!.scrollTop = 10000
        })
        await page.waitForFunction(() => cold.grids() === 10)
        assert.ok(
          await page.evaluate(() => textOf(cold.layer.element) === cold.text),
        )
        await page.close()
      },
    )

    await context.test(
      "a list someone already searches keeps its blocks",
      async () => {
        const { page, held } = await open(browser)
        await page.keyboard.press("Control+f")
        await held[0].continue()
        await settle(page)
        assert.equal(await page.evaluate(() => cold.grids()), 0)
        await page.close()
      },
    )

    await context.test(
      "a list Find already revealed a row in keeps its blocks",
      async () => {
        const { page, held } = await open(browser)
        await page.evaluate(() => {
          blocksOf(cold.layer.element)[5].dispatchEvent(
            new Event("beforematch", { bubbles: true }),
          )
        })
        await held[0].continue()
        await settle(page)
        assert.equal(await page.evaluate(() => cold.grids()), 0)
        await page.close()
      },
    )

    await context.test(
      "a format that fails to load leaves the list as it was",
      async () => {
        const { page, held, errors } = await open(browser)
        await held[0].abort()
        await settle(page)
        const state = await page.evaluate(() => ({
          grids: cold.grids(),
          text: textOf(cold.layer.element) === cold.text,
        }))
        assert.deepEqual(state, { grids: 0, text: true })
        assert.deepEqual(errors, [])
        await page.close()
      },
    )

    await context.test(
      "a list destroyed before the format arrives stays gone",
      async () => {
        const { page, held, errors } = await open(browser)
        await page.evaluate(() => cold.layer.destroy())
        await held[0].continue()
        await settle(page)
        assert.equal(
          await page.evaluate(
            () => document.querySelectorAll(".fl-layer").length,
          ),
          0,
        )
        assert.deepEqual(errors, [])
        await page.close()
      },
    )
  })
}
