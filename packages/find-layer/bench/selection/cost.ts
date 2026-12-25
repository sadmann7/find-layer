// Times find and scrolling with and without mouseSelection, in fresh headed
// browsers under Xvfb. Usage: node bench/selection/cost.ts <out.jsonl> <rounds>
// <chromium|firefox> <rows> <build=path to find-layer.js,…>
import { appendFileSync, readFileSync } from "node:fs"
import { launch, serve, sleep, x } from "../lib.ts"

const [out, rounds, name, rowsArg, buildsArg] = process.argv.slice(2)
const rows = +rowsArg
const builds = buildsArg.split(",").map((b) => b.split("="))
const selection = readFileSync(
  new URL("../fixtures/lib/find-layer-mouse-selection.js", import.meta.url),
  "utf8",
)
const { server, base } = await serve()

async function trial(file: string, selectable: boolean) {
  const { browser, page, version } = await launch(name)
  try {
    page.on("pageerror", (e) => console.log("pageerror", e.message))
    await page.route("**/lib/find-layer.js", (r) => r.fulfill({ path: file }))
    await page.route("**/layer.html?*", async (route) => {
      const body = readFileSync(
        new URL("../fixtures/layer.html", import.meta.url),
        "utf8",
      )
        .replace(
          'import { makeRows }',
          'import { mouseSelection } from "./lib/find-layer-mouse-selection.js"\n      import { makeRows }',
        )
        .replace(
          "getText: (i) =>",
          `ariaHidden: true, ${selectable ? "selectable: mouseSelection," : ""}\n        getText: (i) =>`,
        )
      await route.fulfill({ body, contentType: "text/html" })
    })
    await page.goto(`${base}layer.html?n=${rows}&row=16`)
    await page.waitForFunction(() => document.documentElement.dataset.ready)
    await sleep(400)
    const buildMs = await page.evaluate(() => window.__page.timings.buildMs)
    await page.evaluate(() => {
      const s = document.getElementById("scroller")!
      s.scrollTop = s.scrollHeight / 2
    })
    await sleep(200)
    const scroll = await page.evaluate(() => window.__probe.scrollTest())
    await page.evaluate(() => {
      document.getElementById("scroller")!.scrollTop = 0
    })
    process.env.XK_DELAY_MS = "0"
    x("move:300,420", "key:ctrl+f", "sleep:400")
    const index = Math.floor(rows * 0.305)
    const seen = page.waitForFunction(
      (i) => {
        const s = document.getElementById("scroller")!.getBoundingClientRect()
        const r = window.__page.rowEl?.(i)?.getBoundingClientRect()
        return r && r.top >= s.top && r.bottom <= s.bottom && Date.now()
      },
      index,
      { timeout: 60000, polling: "raf" },
    )
    seen.catch(() => {})
    const at = Number(x("type:mangotrio", "stamp")) - 20
    const first = Number(await (await seen).jsonValue()) - at
    await sleep(500)
    // Now a word on every row, so every match stays open.
    x("key:ctrl+a", "type:inv-")
    await sleep(9000)
    const dense = await page.evaluate(async () => {
      const s = document.getElementById("scroller")!
      const frame = () =>
        new Promise((r) => requestAnimationFrame(() => setTimeout(r)))
      const jump: number[] = []
      for (const f of [0.25, 0.75, 0.5, 0.9, 0.1]) {
        const t = performance.now()
        s.scrollTop = s.scrollHeight * f
        await frame()
        await frame()
        jump.push(Math.round(performance.now() - t))
        await new Promise((r) => setTimeout(r, 400))
      }
      jump.sort((a, b) => a - b)
      return { jump: jump[2], jumpMax: jump[4] }
    })
    return { version, buildMs: Math.round(buildMs), scroll, first, ...dense }
  } finally {
    await browser.close()
  }
}

for (let round = 1; round <= +rounds; round++) {
  const cases = builds.flatMap(([label, file]) =>
    [false, true].map((selectable) => ({ label, file, selectable })),
  )
  if (round % 2 === 0) cases.reverse()
  for (const { label, file, selectable } of cases) {
    const row = {
      round,
      name,
      rows,
      build: label,
      selectable,
      ...(await trial(file, selectable)),
    }
    appendFileSync(out, JSON.stringify(row) + "\n")
    console.log(JSON.stringify(row))
  }
}
server.close()
