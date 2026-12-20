// Sends touch flings and a trackpad-like run of small wheel events to tall.html
// in Chromium, and compares the distance with a list the browser scrolls natively.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node bench/limits/fling.ts
import { join } from "node:path"
import { launch, serve, sleep } from "../lib.ts"

const { server, base } = await serve(join(import.meta.dirname, ".."))
type Frame = { top: number; shift: number; y: number | null }
for (const [label, query, start] of [
  ["native", "n=100000&row=80&range=0", 3200000],
  ["compressed", "n=300000&row=150", 18000000],
] as const) {
  const { browser, page } = await launch("chromium")
  await page.goto(`${base}limits/tall.html?${query}`)
  await page.waitForFunction(() => document.documentElement.dataset.ready)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 })
  const at = await page.evaluate(() => {
    const r = document.getElementById("scroller")!.getBoundingClientRect()
    return { x: r.left + 200, y: r.top + 300 }
  })
  const run = async (name: string, act: () => Promise<unknown>) => {
    await page.evaluate((v) => window.__tall.layer.scrollToOffset(v), start)
    await sleep(800)
    await page.evaluate(() => void window.__tall.record(true))
    await act()
    await sleep(2500)
    const frames = (await page.evaluate(() =>
      window.__tall.record(false),
    )) as Frame[]
    const offsets = frames.map((f) => f.top + f.shift)
    const steps = offsets.slice(1).map((o, i) => o - offsets[i])
    console.log(
      label.padEnd(11),
      name.padEnd(12),
      "moved",
      Math.round(offsets.at(-1)! - offsets[0]),
      "largest step",
      Math.round(Math.max(...steps.map(Math.abs))),
      "backwards",
      steps.filter((s) => s < -1).length,
      "missing rows",
      frames.filter((f) => f.y === null).length,
    )
  }
  await run("trackpad", async () => {
    for (let i = 0; i < 90; i++) {
      await cdp.send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        ...at,
        deltaX: 0,
        deltaY: Math.max(1, Math.round(90 * 0.95 ** i)),
      })
      await sleep(12)
    }
  })
  const swipe = async () => {
    const point = (y: number) => [{ x: at.x, y }]
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(at.y + 200) })
    for (let i = 1; i <= 12; i++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(at.y + 200 - i * 30) })
      await sleep(12)
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  }
  for (let i = 1; i <= 3; i++) await run(`swipe ${i}`, swipe)
  await run("five swipes", async () => {
    for (let i = 0; i < 5; i++) {
      await swipe()
      await sleep(150)
    }
  })
  await browser.close()
}
server.close()
