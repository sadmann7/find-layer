// Opens the browser's find bar while a reply is still being written, and captures the highlight as it grows.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node bench/wrapped/stream.ts <chromium|firefox> <out-dir>.
import { join } from "node:path"
import { capture, launch, serve, sleep, stackBars, x } from "../lib.ts"

const [name = "chromium", out = "."] = process.argv.slice(2)
const { server, base } = await serve(join(import.meta.dirname, ".."))
const { browser, page, version } = await launch(name)
page.on("pageerror", (error) => console.error(error))
await page.goto(`${base}wrapped/stream.html?n=${process.env.N ?? 10000}`)
await page.waitForFunction(() => document.documentElement.dataset.ready)
await sleep(800)
x("move:1150,700", "key:ctrl+f", "sleep:400", "type:mangotrio")
await sleep(2500)
const shots: string[] = []
const snap = async (step: string) => {
  shots.push(capture(`${out}/stream-${name}-${step}.png`))
  console.log(
    name,
    version,
    step,
    await page.evaluate(() => {
      const { said, total, off, cost } = window.__stream
      const sorted = cost.toSorted((a, b) => a - b)
      return JSON.stringify({
        said: said(),
        total,
        ...off(),
        updateP50: sorted[sorted.length >> 1],
        updateMax: sorted.at(-1),
      })
    }),
  )
}
await snap("1-found")
await page.evaluate(() => window.__stream.start())
await sleep(3000)
await snap("2-growing")
await page.waitForFunction(
  () => window.__stream.said() >= window.__stream.total,
)
await sleep(1200)
await snap("3-done")
x("key:Return")
await sleep(1200)
await snap("4-next")
stackBars(name, shots, `${out}/stream-${name}-bars.png`)
await browser.close()
server.close()
