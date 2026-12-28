// Searches for a link's text with the browser's own find bar, on an X server.
// Pass the browser, the variant and an image to write.
import path from "node:path"
import { capture, launch, serve, sleep, x } from "../../../bench/lib.ts"

const [name, variant, out] = process.argv.slice(2)
const { base } = await serve(path.resolve(import.meta.dirname, "../../.."))
const { browser, page } = await launch(name)
await page.goto(`${base}test/page/tab-order/index.html?v=${variant}&n=60`)
await page.waitForSelector("html[data-ready]")
await page.bringToFront()
await sleep(500)
x(
  "key:ctrl+f",
  "sleep:500",
  "type:points to link 47a, then",
  "sleep:600",
  "key:Return",
  "sleep:900",
)
capture(out)
await browser.close()
process.exit(0)
