// Jumps and scrolls through a chat whose row heights are only measured once
// drawn, and compares each row on screen with the layer's copy.
//
// Usage: node bench/wrapped/jumps.ts <chromium|firefox> <label=query>....
import { join } from "node:path"
import { chromium, firefox } from "playwright"
import { serve } from "../lib.ts"

const [name = "chromium", ...cases] = process.argv.slice(2)
const { server, base } = await serve(join(import.meta.dirname, ".."))
const browser = await (name === "firefox" ? firefox : chromium).launch()
for (const c of cases) {
  const at = c.indexOf("=")
  const page = await browser.newPage()
  page.on("pageerror", (error) => console.error(error))
  await page.goto(`${base}wrapped/chat.html?${c.slice(at + 1)}`)
  await page.waitForFunction(() => document.documentElement.dataset.ready)
  const result = await page.evaluate(async () => {
    const scroller = document.getElementById("scroller")!
    const frame = () => new Promise(requestAnimationFrame)
    const view = scroller.getBoundingClientRect()
    const isSeen = (box: DOMRect) =>
      box.width > 0 && box.bottom > view.top + 1 && box.top < view.bottom - 1
    const worst = { checks: 0, rows: 0, off: 0, extra: 0, missing: 0 }
    const check = () => {
      worst.checks++
      const ours = new Map<string, DOMRect>()
      for (const row of document.querySelectorAll(".fw-row")) {
        if (row.closest("[hidden]")) continue
        const box = row.getBoundingClientRect()
        if (isSeen(box)) ours.set(row.textContent!.slice(0, 8), box)
      }
      for (const text of document.querySelectorAll(".app-row .msg-text")) {
        const box = text.getBoundingClientRect()
        if (!isSeen(box)) continue
        worst.rows++
        const key = text.textContent!.slice(0, 8)
        const own = ours.get(key)
        ours.delete(key)
        if (!own) worst.missing++
        else
          worst.off = Math.max(
            worst.off,
            Math.abs(own.top - box.top),
            Math.abs(own.left - box.left),
            Math.abs(own.height - box.height),
          )
      }
      worst.extra += ours.size
    }
    for (let i = 1; i <= 60; i++) {
      scroller.scrollTop = scroller.scrollHeight * ((i * 0.37) % 1)
      await frame()
      await frame()
      await frame()
      check()
      for (let k = 0; k < 10; k++) {
        scroller.scrollTop += i % 2 ? 170 : -170
        await frame()
        await frame()
        check()
      }
    }
    return worst
  })
  console.log(name, browser.version(), c.slice(0, at), JSON.stringify(result))
  await page.close()
}
await browser.close()
server.close()
