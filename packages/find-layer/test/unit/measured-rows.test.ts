import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { build, type BuildOptions } from "esbuild"
import { wrapPaths } from "../../scripts/lists.ts"
import { serve } from "../../bench/lib.ts"
import { engines } from "./engines.ts"

let server: import("node:http").Server, base: string
const root = path.resolve(import.meta.dirname, "../..")
before(async () => {
  const options: BuildOptions = {
    absWorkingDir: root,
    entryPoints: ["test/find/measured-rows.tsx"],
    outfile: "test/page/lib/measured-rows.js",
    bundle: true,
    format: "esm",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
  }
  await build(options)
  await build({
    ...options,
    outfile: "test/page/lib/measured-rows-wrap.js",
    plugins: [wrapPaths],
  })
  ;({ server, base } = await serve(root))
})
after(() => server?.close())

async function readOffsets(isWrapped: boolean) {
  const drawnRows = () =>
    Array.from(document.querySelectorAll<HTMLElement>("[data-index]"))
  const rowInView = () =>
    drawnRows().find((el) => el.getBoundingClientRect().top >= 200)
  async function settled() {
    const deadline = performance.now() + 10_000
    let previous = ""
    let sameFrames = 0
    while (sameFrames < 24) {
      if (performance.now() > deadline)
        throw new Error("The rows never settled")
      await new Promise(requestAnimationFrame)
      const current = drawnRows()
        .map((el) => {
          const { top, height } = el.getBoundingClientRect()
          return `${el.dataset.index}:${top}:${height}`
        })
        .join()
      sameFrames = rowInView() && current === previous ? sameFrames + 1 : 0
      previous = current
    }
  }
  // Selecting a row draws its text, so every read is of a row in view.
  function offsetInView() {
    const row = rowInView()!
    const index = Number(row.dataset.index)
    const text = window.measured
      .layer!.select(index, 0, 0, 5)!
      .getBoundingClientRect()
    const { top, bottom } = row.getBoundingClientRect()
    return Math.round(
      isWrapped ? text.top - top : (text.top + text.bottom - top - bottom) / 2,
    )
  }
  const { rows, scrollToRow, setRows, setWidth } = window.measured
  await settled()
  const offsets = [offsetInView()]
  for (const index of [2500, 4990, 2400]) {
    scrollToRow(index)
    await settled()
    offsets.push(offsetInView())
  }
  setRows([...rows.slice(100, 130), ...rows])
  await settled()
  offsets.push(offsetInView())
  setWidth(400)
  await settled()
  offsets.push(offsetInView())
  return offsets
}

for (const [name, engine] of engines)
  test(`${name} keeps text on rows that react-window measures`, async (t) => {
    const browser = await engine.launch()
    t.after(() => browser.close())
    for (const [name, query, bundle] of [
      ["cells", "", "measured-rows"],
      ["wrapped", "?wrap", "measured-rows"],
      ["wrapped without the core", "?wrap", "measured-rows-wrap"],
    ])
      await t.test(name, async () => {
        const page = await browser.newPage()
        await page.route("**/lib/measured-rows.js", (route) =>
          route.fulfill({
            path: path.join(root, `test/page/lib/${bundle}.js`),
          }),
        )
        await page.goto(`${base}test/find/measured-rows.html${query}`)
        await page.waitForFunction(() => window.measured?.layer)
        const offsets = await page.evaluate(readOffsets, query !== "")
        assert.ok(Math.abs(offsets[0]) < 12)
        for (const offset of offsets)
          assert.ok(Math.abs(offset - offsets[0]) <= 1, `${offsets}`)
        await page.close()
      })
    await t.test("the list makes room for a match near its end", async () => {
      const page = await browser.newPage()
      await page.goto(`${base}test/find/measured-rows.html?wrap`)
      await page.waitForFunction(() => window.measured?.layer)
      const { bottom, height } = await page.evaluate(() => {
        const layer = window.measured.layer!.element
        const row = layer.querySelectorAll(".fl-row")[4990]
        row.parentElement!.dispatchEvent(
          new Event("beforematch", { bubbles: true }),
        )
        return {
          bottom:
            row.getBoundingClientRect().bottom -
            layer.getBoundingClientRect().top,
          height: layer.offsetHeight,
        }
      })
      assert.ok(bottom <= height, `${bottom} is past ${height}`)
      await page.close()
    })
    await t.test("a row taller than its text settles", async () => {
      const page = await browser.newPage()
      await page.goto(`${base}test/find/measured-rows.html?wrap&border`)
      await page.waitForFunction(() => window.measured?.layer)
      const counts = await page.evaluate(async () => {
        const row =
          window.measured.layer!.element.querySelectorAll(".fl-row")[1500]
        getSelection()!.selectAllChildren(row)
        row.parentElement!.dispatchEvent(
          new Event("beforematch", { bubbles: true }),
        )
        row.scrollIntoView({ block: "center" })
        const counts: number[] = []
        for (let i = 0; i < 2; i++) {
          await new Promise((resolve) => setTimeout(resolve, 1000))
          counts.push(window.measured.renderCount)
        }
        return counts
      })
      assert.equal(counts[1], counts[0])
      await page.close()
    })
  })
