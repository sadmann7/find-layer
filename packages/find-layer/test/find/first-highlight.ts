// Types a query whose last letters land in a block that is drawn but not yet
// cut, and checks that the browser paints the current match. Each run starts a
// fresh browser. Several builds run in turn, so they share the box's load.
//
// Usage: DISPLAY=:93 node test/find/first-highlight.ts <chromium|firefox> [runs] [label=pageDir ...].
import { serve, launch, x, sleep } from "../../bench/lib.ts"
import { PNG } from "pngjs"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "../..")
const [browserName = "chromium", runs = "10", ...builds] = process.argv.slice(2)
const isChromium = browserName === "chromium"

// Firefox paints its match in its own color, so there the row in view and the
// selection stand in for the highlight.
const CASES = [
  // "inv-0006" reveals row 5,999 and draws the next block, which holds row 6,099.
  { name: "revealed", keys: ["inv-0006", "10"], row: 6099 },
  // "inv-00001" moves within the first block and draws the next, with row 149.
  { name: "first block", keys: ["inv-00001", "5"], row: 149 },
]

const arms = await Promise.all(
  (builds.length ? builds : ["page=" + path.join(root, "test/page")]).map(
    async (build) => {
      const [label, dir] = build.split("=")
      return { label, ...(await serve(dir)), missed: new Map<string, number>() }
    },
  ),
)

async function matchedRow(page: import("playwright").Page) {
  const view = await page.evaluate(() => {
    const { scroller, layer, ROW } = window.__test
    const box = scroller.getBoundingClientRect()
    return {
      clip: {
        x: box.left + scroller.clientLeft,
        y: box.top + scroller.clientTop,
        width: scroller.clientWidth,
        height: scroller.clientHeight,
      },
      top: scroller.scrollTop,
      rowHeight: ROW,
      selected: layer.rowOfSelection(),
    }
  })
  if (!isChromium) return view.selected
  const png = PNG.sync.read(await page.screenshot({ clip: view.clip }))
  let pixels = 0
  let row: number | undefined
  for (let i = 0; i < png.data.length; i += 4) {
    const [r, g, b] = png.data.subarray(i, i + 3)
    if (r <= 220 || g >= 50 || b <= 220) continue
    const y = Math.floor(i / 4 / png.width)
    row = Math.floor((y + view.top) / view.rowHeight)
    pixels++
  }
  return pixels > 20 ? row : undefined
}

let version = ""
for (let run = 0; run < Number(runs); run++) {
  for (const { name, keys, row } of CASES) {
    for (const arm of run % 2 ? arms.toReversed() : arms) {
      const opened = await launch(browserName)
      const { browser, page } = opened
      version = opened.version
      await page.goto(`${arm.base}index.html?n=10000&scenario=cellstart`)
      await page.waitForSelector('html[data-ready="1"]', { timeout: 60000 })
      await sleep(800)
      x("move:1240,880")
      const typed = keys.flatMap((text) => ["sleep:150", "type:" + text])
      x("key:ctrl+f", "sleep:400", ...typed)
      await sleep(2000)
      let reached = await matchedRow(page)
      for (let tries = 0; tries < 4 && reached !== row; tries++) {
        await sleep(300)
        reached = await matchedRow(page)
      }
      if (reached !== row) arm.missed.set(name, (arm.missed.get(name) ?? 0) + 1)
      console.log(
        `${arm.label} ${name} run ${run + 1}: ${reached === row ? "highlighted" : "NO HIGHLIGHT"} (expected ${row}, got ${reached})`,
      )
      await browser.close()
    }
  }
}

for (const arm of arms) {
  arm.server.close()
  for (const { name } of CASES) {
    const missed = arm.missed.get(name) ?? 0
    console.log(
      `${browserName} ${version} ${arm.label} ${name}: ${missed} of ${runs} missed`,
    )
    if (missed) process.exitCode = 1
  }
}
