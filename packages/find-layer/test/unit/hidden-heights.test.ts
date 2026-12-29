import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import type { Page } from "playwright"
import type { TextLayerOptions } from "find-layer"
import { serve } from "../../bench/lib.ts"
import { engines } from "./engines.ts"
import { addLayerReaders } from "./layer-dom.ts"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

async function open(page: Page) {
  await page.goto(`${base}test/unit/fixture.html`)
  await page.waitForFunction(() => window.ready)
}

for (const [name, type] of engines) {
  test(name, async (context) => {
    const browser = await type.launch()
    const page = await browser.newPage({
      viewport: { width: 800, height: 600 },
    })
    await addLayerReaders(page)
    context.after(() => browser.close())

    for (const how of ["scroll", "find", "select"] as const)
      await context.test(
        `a hidden block takes new row heights once it's shown (${how})`,
        async () => {
          await open(page)
          const out = await page.evaluate(async (how) => {
            const frame = () =>
              new Promise((done) =>
                requestAnimationFrame(() => requestAnimationFrame(done)),
              )
            let size = 20
            const container = document.getElementById("track")!
            const scroller = document.getElementById("scroller")!
            container.style.height = "20000px"
            const options: TextLayerOptions = {
              container,
              scrollElement: scroller,
              count: 500,
              getText: (i) => [`id${i}`, `name${i}`],
              getRowStart: (i) => i * size,
              getRowSize: () => size,
              columns: [0, 120],
              groupSize: 50,
            }
            const layer = window.lib.createTextLayer(options)
            await frame()
            scroller.scrollTop = 6000
            await frame()
            const block = blocksOf(layer.element).find(
              (el) => el.hidden && el.querySelector(".fl-st"),
            )!
            const struts = [...block.querySelectorAll<HTMLElement>(".fl-st")]
            size = 30
            layer.measure()
            const hidden = new Set(struts.map((el) => el.style.height))
            if (how === "scroll") {
              scroller.scrollTop = 300
              await frame()
            } else if (how === "select") layer.select(20, 0, 0, 2)
            else
              block.dispatchEvent(new Event("beforematch", { bubbles: true }))
            const shown = new Set(struts.map((el) => el.style.height))
            const range = layer.select(20, 0, 0, 2)!
            const { top, height } = range.getBoundingClientRect()
            const y = top + height / 2 - container.getBoundingClientRect().top
            return {
              struts: struts.length,
              hidden: [...hidden],
              shown: [...shown],
              isInRow: y > 600 && y < 630,
            }
          }, how)
          assert.deepEqual(out, {
            struts: 50,
            hidden: ["20px"],
            shown: ["30px"],
            isInRow: true,
          })
        },
      )
  })
}
