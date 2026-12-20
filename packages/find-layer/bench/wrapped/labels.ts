// Finds labels that sit at free positions on a canvas, some of them rotated, with the browser's find bar.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node bench/wrapped/labels.ts <chromium|firefox> <out-dir>.
import { join } from "node:path"
import { capture, launch, serve, sleep, x } from "../lib.ts"

const [name = "chromium", out = "."] = process.argv.slice(2)
const { server, base } = await serve(join(import.meta.dirname, ".."))
const { browser, page, version } = await launch(name)
page.on("pageerror", (error) => console.error(error))
await page.goto(`${base}wrapped/labels.html?n=${process.env.N ?? 10000}`)
await page.waitForFunction(() => document.documentElement.dataset.ready)
await sleep(800)
const snap = async (step: string, index: number) => {
  capture(`${out}/labels-${name}-${step}.png`)
  const state = await page.evaluate((index) => {
    const { log, matches, center, offset, heightOff, build } = window.__labels
    return {
      want: matches[index],
      log,
      offCenter: center(index),
      scrolled: offset(),
      heightOff: heightOff(),
      build: Math.round(build),
    }
  }, index)
  console.log(name, version, step, JSON.stringify(state))
}
x("move:1150,760", "key:ctrl+f", "sleep:400", "type:mangotrio")
await sleep(2500)
await snap("1-first", 0)
x("key:Return")
await sleep(1200)
await snap("2-rotated", 1)
await page.evaluate(() => window.__labels.setZoom(0.6))
x("key:Return")
await sleep(1200)
await snap("3-zoomed-out", 2)
x("key:Return")
await sleep(1200)
await snap("4-wrapped", 0)
console.log(
  name,
  "canvas width minus page width",
  await page.evaluate(() =>
    [0.5, 0.8, 1, 1.25, 2, 3].map((zoom) => [
      zoom,
      window.__labels.widthOff(zoom),
    ]),
  ),
)
await browser.close()
server.close()
