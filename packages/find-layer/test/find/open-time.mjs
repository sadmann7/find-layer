// Times opening the Chat tab with 10,000 messages on two docs builds.
// Usage: node open-time.mjs <name=url>...
import { webkit, chromium } from "playwright"

const sides = process.argv.slice(2).map((arg) => arg.split("="))
const runs = 9
const results = {}
for (const [engineName, engine] of [["webkit", webkit], ["chromium", chromium]]) {
  const browser = await engine.launch()
  console.log(engineName, browser.version())
  for (let i = 0; i < runs; i++) {
    const order = i % 2 ? [...sides].reverse() : sides
    for (const [name, url] of order) {
      const page = await browser.newPage({ viewport: { width: 1360, height: 760 } })
      await page.goto(url)
      await page.waitForSelector(".viewport .message", { timeout: 120000 })
      await page.getByRole("tab", { name: "Logs" }).click()
      await page.waitForSelector(".viewport .line")
      await page.waitForTimeout(500)
      const ms = await page.evaluate(async () => {
        const tab = [...document.querySelectorAll("[role=tab]")].find(
          (t) => t.textContent.trim() === "Chat",
        )
        const start = performance.now()
        tab.click()
        await new Promise((resolve) => {
          const wait = () =>
            document.querySelector(".viewport .message")
              ? requestAnimationFrame(() => requestAnimationFrame(resolve))
              : requestAnimationFrame(wait)
          wait()
        })
        return performance.now() - start
      })
      const count = await page.evaluate(() =>
        document.querySelectorAll(".fl-group").length,
      )
      ;((results[engineName] ??= {})[name] ??= []).push(ms)
      console.log(engineName, name, i, Math.round(ms), "ms", count, "groups")
      await page.close()
    }
  }
  await browser.close()
}
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1]
for (const [engine, bySide] of Object.entries(results))
  for (const [side, list] of Object.entries(bySide))
    console.log(`MEDIAN ${engine} ${side} ${Math.round(median(list))} ms (${list.map(Math.round).join(", ")})`)
