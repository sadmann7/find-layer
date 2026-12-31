import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { after, before, test } from "node:test"
import { build } from "esbuild"
import type { Page } from "playwright"
import { examples } from "../../../../apps/docs/src/components/comparison-data.ts"
import { serve } from "../../bench/lib.ts"
import { engines } from "./engines.ts"

const root = path.resolve(import.meta.dirname, "../..")
const docs = path.resolve(root, "../../apps/docs/src")
const out = path.join(root, "bench/tmp/home-lists-test")
const PAD = 24
let server: import("node:http").Server, base: string

before(async () => {
  fs.mkdirSync(out, { recursive: true })
  fs.copyFileSync(
    path.join(docs, "styles/home.css"),
    path.join(out, "home.css"),
  )
  fs.writeFileSync(
    path.join(out, "index.html"),
    `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="home.css">
    <style>
      body { margin: 0; --pad: ${PAD}px; font: 14px sans-serif }
      .viewport { position: relative; height: 380px; overflow-y: scroll; line-height: var(--row) }
      .track { position: relative }
      [data-example="Logs"] { --columns: 10ch 7ch 1fr; font: 13px monospace }
      [data-example="Invoices"] { --columns: 104px minmax(0, 1fr) 92px }
      @media (min-width: 640px) { [data-example="Invoices"] { --columns: 1.1fr 1.5fr 1.1fr 1fr 1fr } }
    </style>
    <div><div class="viewport" tabindex="0"><div class="track"><div class="rows"></div></div></div></div>
    <textarea></textarea><script type="module" src="app.js"></script>`,
  )
  await build({
    stdin: {
      contents: `import { examples } from "./comparison-data"
        import { mountList } from "./comparison-list"
        const name = new URLSearchParams(location.search).get("list")
        const example = examples.find((item) => item.name === name)
        const viewport = document.querySelector(".viewport")
        viewport.parentElement.dataset.example = name
        viewport.style.setProperty("--row", example.rowHeight + "px")
        window.list = mountList(viewport, example, { onView() {}, onRevealSample() {} })`,
      resolveDir: path.join(docs, "components"),
    },
    outfile: path.join(out, "app.js"),
    bundle: true,
    format: "esm",
    logLevel: "silent",
  })
  ;({ server, base } = await serve(root))
})
after(() => server?.close())

async function paste(page: Page) {
  await page.keyboard.press("ControlOrMeta+c")
  await page.locator("textarea").fill("")
  await page.locator("textarea").focus()
  await page.keyboard.press("ControlOrMeta+v")
  return page.locator("textarea").inputValue()
}

for (const [name, type] of engines)
  test(name, async (t) => {
    const browser = await type.launch()
    t.after(() => browser.close())
    for (const { name: list, fields, rowHeight, getRow } of examples)
      for (const width of [1000, 390])
        await t.test(`drags across ${list} at ${width}px`, async () => {
          const page = await browser.newPage({
            viewport: { width, height: 600 },
          })
          await page.goto(
            `${base}bench/tmp/home-lists-test/index.html?list=${list}`,
          )
          await page.locator('[role="listitem"]').first().waitFor()
          await page.waitForTimeout(300)
          const right = await page
            .locator(".viewport")
            .evaluate((viewport) => viewport.clientWidth)
          const textOf = (index: number) =>
            getRow(index)
              .filter((_, c) => width >= 640 || !fields?.[c].isWideOnly)
              .join("\t")
          for (const [from, to] of [
            [0, 2],
            [2, 1],
          ]) {
            const edges = [PAD + 1, right - PAD - 1]
            if (from > to) edges.reverse()
            await page.mouse.move(edges[0], (from + 0.5) * rowHeight)
            await page.mouse.down()
            await page.mouse.move(edges[1], (to + 0.5) * rowHeight, {
              steps: 6,
            })
            await page.mouse.up()
            const first = Math.min(from, to)
            const last = Math.max(from, to)
            assert.equal(
              await paste(page),
              Array.from({ length: last - first + 1 }, (_, i) =>
                textOf(first + i),
              ).join("\n"),
            )
          }
          await page.close()
        })
    for (const { name: list } of examples)
      await t.test(`removes ${list} in a few DOM changes`, async () => {
        const page = await browser.newPage()
        await page.goto(
          `${base}bench/tmp/home-lists-test/index.html?list=${list}`,
        )
        await page.locator('[role="listitem"]').first().waitFor()
        await page.waitForTimeout(300)
        const changes = await page.evaluate(() => {
          const observer = new MutationObserver(() => {})
          observer.observe(document.querySelector(".track")!, {
            childList: true,
            characterData: true,
            subtree: true,
          })
          const { list } = window as unknown as {
            list: { destroy: () => void }
          }
          list.destroy()
          return observer.takeRecords().length
        })
        assert.ok(changes <= 5, `${changes} DOM changes`)
        await page.close()
      })
  })
