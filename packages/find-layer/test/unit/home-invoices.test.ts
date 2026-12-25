// Drags over the Invoices list on the docs home page and pastes what was copied.
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { after, before, test } from "node:test"
import { build } from "esbuild"
import type { Page } from "playwright"
import { serve } from "../../bench/lib.ts"
import { engines } from "./engines.ts"

const root = path.resolve(import.meta.dirname, "../..")
const docs = path.resolve(root, "../../apps/docs/src")
const out = path.join(root, "bench/tmp/home-invoices-test")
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
      body { margin: 0; --pad: 24px; font: 14px/38px sans-serif }
      .viewport { position: relative; height: 380px; overflow-y: scroll; --columns: 104px minmax(0, 1fr) 92px }
      .track { position: relative }
      @media (min-width: 640px) { .viewport { --columns: 1.1fr 1.5fr 1.1fr 1fr 1fr } }
    </style>
    <div data-example="Invoices"><div class="viewport" tabindex="0"><div class="track"><div class="rows"></div></div></div></div>
    <textarea></textarea><script type="module" src="app.js"></script>`,
  )
  await build({
    stdin: {
      contents: `import { examples } from "./comparison-data"
        import { mountList } from "./comparison-list"
        const example = examples.find(({ name }) => name === "Invoices")
        mountList(document.querySelector(".viewport"), example, { onView() {}, onRevealSample() {} })`,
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

async function centerOf(page: Page, row: number, field: string) {
  const cell = page.locator(`[aria-posinset="${row}"] [data-field="${field}"]`)
  const box = (await cell.boundingBox())!
  return { ...box, y: box.y + box.height / 2 }
}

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
    for (const width of [1000, 390])
      await t.test(`drags across three rows at ${width}px`, async () => {
        const page = await browser.newPage({
          viewport: { width, height: 600 },
        })
        await page.goto(`${base}bench/tmp/home-invoices-test/index.html`)
        const rows = await page
          .locator('[role="listitem"]')
          .evaluateAll((items) =>
            items
              .slice(0, 3)
              .map((item) =>
                Array.from(
                  item.children,
                  (cell) =>
                    cell.querySelector("fl-text")?.getAttribute("data-text") ??
                    cell.textContent,
                ),
              ),
          )
        await page.waitForTimeout(300)
        const from = await centerOf(page, 1, "invoice")
        const to = await centerOf(page, 3, "amount")
        const start = [from.x + 1, from.y] as const
        const end = [to.x + to.width - 1, to.y] as const
        const expected = rows.map((cells) => cells.join("\t")).join("\n")
        assert.equal(rows[0].length, width < 640 ? 3 : 5)
        for (const [a, b] of [
          [start, end],
          [end, start],
        ]) {
          await page.mouse.move(...a)
          await page.mouse.down()
          await page.mouse.move(...b, { steps: 6 })
          await page.mouse.up()
          assert.equal(await paste(page), expected)
        }
        await page.close()
      })
  })
