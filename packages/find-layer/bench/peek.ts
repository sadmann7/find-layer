// Opens a page and saves a screenshot, for checking the layout by eye.
// Usage: DISPLAY=:93 node bench/peek.ts <chromium|firefox> <page?query> <out.png> [scrollFraction] [evalAfterLoad].
import { serve, launch, sleep } from "./lib.ts"
const [browserName, url, out, frac, code] = process.argv.slice(2)
const { server, base } = await serve()
const { browser, page } = await launch(browserName)
page.on("console", (m) => console.log("console:", m.text()))
page.on("pageerror", (e) => console.log("pageerror:", e.message))
await page.goto(base + url)
await page.waitForSelector('html[data-ready="1"]', { timeout: 120000 })
if (frac)
  await page.evaluate((f) => {
    const s = document.getElementById("scroller")!
    s.scrollTop = s.scrollHeight * f
  }, +frac)
await sleep(300)
if (code) console.log(JSON.stringify(await page.evaluate(code)))
await page.screenshot({ path: out })
console.log(
  JSON.stringify(
    await page.evaluate(() => ({
      stats: window.__page.layer?.stats(),
      timings: window.__page.timings,
    })),
  ),
)
await browser.close()
server.close()
