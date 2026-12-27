// Screenshots the test page. Usage: DISPLAY=:93 node bench/peek-site.ts <browser> <query> <out.png>.
import { serve, launch, sleep } from "./lib.ts"
import path from "node:path"
const [browserName, query, out] = process.argv.slice(2)
const root = path.resolve(import.meta.dirname, "../test/page")
const { server, base } = await serve(root)
const { browser, page } = await launch(browserName)
page.on("pageerror", (e) => console.log("pageerror:", e.message))
page.on(
  "console",
  (m) => m.type() === "error" && console.log("console:", m.text()),
)
await page.goto(base + "index.html" + query)
await page.waitForSelector('html[data-ready="1"]', { timeout: 120000 })
await sleep(800)
await page.screenshot({ path: out, fullPage: true })
console.log(
  JSON.stringify(
    await page.evaluate(() => ({
      state: window.__test.state(),
      platform: window.__test.platform,
    })),
  ),
)
await browser.close()
server.close()
