// Smooth-scroll frame times, several passes over fresh parts of the list.
// Usage: DISPLAY=:93 node bench/scrolltest.mjs <browser> <page?query> [passes]
import { serve, launch, sleep } from "./lib.mjs"
const [browserName, url, passes = 4] = process.argv.slice(2)
const { server, base } = await serve()
const { browser, page } = await launch(browserName)
await page.goto(base + url)
await page.waitForSelector('html[data-ready="1"]', { timeout: 120000 })
await sleep(1000)
for (let p = 0; p < +passes; p++) {
  const r = await page.evaluate(async (p) => {
    const s = document.getElementById("scroller")
    s.scrollTop = s.scrollHeight * (0.1 + p * 0.2)
    await new Promise((r) => setTimeout(r, 300))
    const t = await window.__probe.scrollTest(2000, 80)
    return t
  }, p)
  console.log(url, "pass", p, JSON.stringify(r))
}
await browser.close()
server.close()
