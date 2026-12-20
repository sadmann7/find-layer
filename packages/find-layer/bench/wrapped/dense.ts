// Frame times while scrolling with a word that matches most rows open in the find bar.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node bench/wrapped/dense.ts <chromium|firefox> <label=query>....
import { join } from "node:path"
import { capture, launch, serve, sleep, x } from "../lib.ts"

const [name = "chromium", ...cases] = process.argv.slice(2)
const { server, base } = await serve(join(import.meta.dirname, ".."))
for (const c of cases) {
  const at = c.indexOf("=")
  const { browser, page, version } = await launch(name)
  await page.goto(`${base}wrapped/chat.html?${c.slice(at + 1)}`)
  await page.waitForFunction(() => document.documentElement.dataset.ready)
  await sleep(800)
  x("move:1150,700", "key:ctrl+f", "sleep:400", "type:afternoon")
  await sleep(9000)
  if (process.env.SHOT)
    capture(`${process.env.SHOT}-${name}-${c.slice(0, at)}.png`)
  const result = await page.evaluate(async () => {
    const scroller = document.getElementById("scroller")!
    const times: number[] = []
    for (let i = 0; i < 160; i++) {
      const from = performance.now()
      if (i % 20) scroller.scrollTop += 150
      else scroller.scrollTop = scroller.scrollHeight * ((i * 0.0137) % 1)
      await new Promise(requestAnimationFrame)
      times.push(Math.round(performance.now() - from))
    }
    const sorted = times.toSorted((a, b) => a - b)
    return { p50: sorted[80], p95: sorted[152], max: sorted[159] }
  })
  console.log(name, version, c.slice(0, at), JSON.stringify(result))
  await browser.close()
}
server.close()
