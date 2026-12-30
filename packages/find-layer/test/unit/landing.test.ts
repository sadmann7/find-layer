import { test } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { buildSync } from "esbuild"
import { engines } from "./engines.ts"

const { outputFiles } = buildSync({
  entryPoints: [path.join(import.meta.dirname, "landing-page.ts")],
  bundle: true,
  format: "esm",
  write: false,
})
const html = `<!doctype html><meta charset="utf8"><style>body{margin:0;font:14px/20px sans-serif}#list{position:relative}</style>
<button>Expand</button><div id="scroller"><div id="list"></div></div><script type="module">${outputFiles[0].text}</script>`

for (const [name, engine] of engines)
  test(`${name} and rows measured after Find lands`, async (t) => {
    const browser = await engine.launch()
    t.after(() => browser.close())
    async function open(query: string) {
      const page = await browser.newPage({
        viewport: { width: 800, height: 600 },
      })
      await page.route("http://list.test/**", (route) =>
        route.fulfill({ contentType: "text/html", body: html }),
      )
      await page.goto(`http://list.test/?${query}`)
      await page.waitForFunction(() => window.landing)
      return page
    }

    // Safari sends beforematch after it scrolls and keeps its own path.
    const skip = name === "webkit"
    for (const query of ["height=34", "height=22", "height=34&page"])
      for (const isKnown of [true, false])
        await t.test(
          `keep the match in view with ${query}, ${isKnown ? "selected" : "not selected"}`,
          { skip },
          async () => {
            const page = await open(query)
            const seen = await page.evaluate(async (isKnown) => {
              const { find, frames, isInView, measureAround } = window.landing
              const seen = []
              for (const row of [1000, 1500, 500]) {
                await find(row, isKnown)
                const before = isInView(row)
                measureAround(row)
                await frames(4)
                seen.push([before, isInView(row)])
              }
              return seen
            }, isKnown)
            await page.close()
            assert.deepEqual(seen, [
              [true, true],
              [true, true],
              [true, true],
            ])
          },
        )

    for (const action of ["scroll", "scroll back", "press", "key", "insert"])
      await t.test(`leave the page alone after a ${action}`, async () => {
        const page = await open("height=34")
        await page.evaluate(() => window.landing.find(1000, true))
        if (action === "press") await page.click("button")
        if (action === "key") await page.keyboard.press("e")
        const [before, after] = await page.evaluate(async (action) => {
          const { frames, layer, measureAround, pane } = window.landing
          if (action.startsWith("scroll")) {
            pane.scrollTop += 60
            await frames(2)
          }
          if (action === "scroll back") pane.scrollTop -= 60
          if (action === "insert") layer.insert(0, 1)
          await frames(2)
          const before = pane.scrollTop
          measureAround(1000)
          await frames(4)
          return [before, pane.scrollTop]
        }, action)
        await page.close()
        assert.equal(after, before)
      })

    for (const type of ["keydown", "pointerdown", "wheel"])
      await t.test(
        `leave the page alone after a ${type} in the frame Find lands`,
        async () => {
          const page = await open("height=60")
          const [before, after] = await page.evaluate(async (type) => {
            const { find, frames, measureAround, pane } = window.landing
            await find(1000, true, () =>
              document.body.dispatchEvent(new Event(type, { bubbles: true })),
            )
            const before = pane.scrollTop
            measureAround(1000)
            await frames(4)
            return [before, pane.scrollTop]
          }, type)
          await page.close()
          assert.equal(after, before)
        },
      )

    for (const row of [3, 1996])
      await t.test(
        `leave the page alone when row ${row} can't be centered`,
        async () => {
          const page = await open("height=60")
          const [before, after] = await page.evaluate(async (row) => {
            const { find, frames, measureAround, pane } = window.landing
            await find(1000, false)
            await find(row, false)
            const before = pane.scrollTop
            measureAround(row)
            await frames(4)
            return [before, pane.scrollTop]
          }, row)
          await page.close()
          assert.equal(after, before)
        },
      )

    await t.test("leave a scroll the list corrects itself", async () => {
      const page = await open("height=34")
      const [expected, top] = await page.evaluate(async () => {
        const { find, frames, measureAround, pane } = window.landing
        await find(1000, true)
        measureAround(1000)
        pane.scrollTop += 600
        const expected = pane.scrollTop
        await frames(4)
        return [expected, pane.scrollTop]
      })
      await page.close()
      assert.equal(top, expected)
    })
  })
