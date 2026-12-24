import path from "node:path"
import { after, before, test } from "node:test"
import { engines } from "./engines.ts"
import { serve } from "../../bench/lib.ts"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())
type P = [number, number]
const N = Number(process.env.N ?? 25)
const ROW = 74

for (const [name, type] of engines)
  test(name, async () => {
    const browser = await type.launch()
    const page = await browser.newPage({ viewport: { width: 800, height: 700 } })
    page.on("pageerror", (e) => console.log("ERR", e.message))
    const spots: Record<string, P> = { words: [110, 47], beside: [500, 47], name: [40, 14] }
    const outside: Record<string, P> = {
      above: [110, 25],
      below: [110, 518],
      right: [700, 250],
      "above the window": [110, -20],
      "below the window": [110, 730],
    }
    {
      const load = path.basename(import.meta.filename)
      const bad: Record<string, number> = {}
      const seen: Record<string, number> = {}
      let shown = 0
      for (let n = 0; n < N; n++)
        for (const [spot, [dx, dy]] of Object.entries(spots))
          for (const [side, to] of Object.entries(outside)) {
            await page.goto(`${base}test/unit/chat-copy.html?long`)
            await page.waitForFunction(() => (window as any).ready)
            const top = await page.evaluate((top) => {
              const w = window as any
              w.scroller.scrollTop = top
              const L: string[] = (w.L = [])
              const d = (x: any) => x && (x.nodeType === 3 ? x.data.slice(0, 11) : `${x.nodeName}#${x.id}`)
              const t0 = performance.now()
              w.log = (s: string) => {
                const g = getSelection()!
                L.push(`${(performance.now() - t0).toFixed(0)} ${s} | ${d(g.anchorNode)}:${g.anchorOffset}>${d(g.focusNode)}:${g.focusOffset} st ${w.scroller.scrollTop}`)
              }
              for (const t of ["mousedown", "mousemove", "mouseup"])
                addEventListener(t, (e: any) => w.log(`${t} ${e.clientX},${e.clientY} b${e.buttons}`))
              document.addEventListener("selectionchange", () => w.log("change"))
              w.scroller.addEventListener("scroll", () => w.log("scroll"))
              addEventListener("copy", () => w.log("copy"))
              return w.scroller.getBoundingClientRect().top - w.scroller.scrollTop
            }, ROW * 50)
            await page.waitForTimeout(50)
            await page.mouse.move(dx, top + 53 * ROW + dy)
            await page.mouse.down()
            await page.mouse.move(...to, { steps: 6 })
            await page.mouse.up()
            const label = `${spot} to ${side}`
            await page.keyboard.press("ControlOrMeta+c")
            await page.evaluate(() => {
              const f = document.querySelector("textarea")!
              f.value = ""
              f.focus()
            })
            await page.keyboard.press("ControlOrMeta+v")
            const text = await page.evaluate(() => document.querySelector("textarea")!.value)
            seen[label] = (seen[label] ?? 0) + 1
            if (/the chat/.test(text) || text.length > 3000) {
              bad[label] = (bad[label] ?? 0) + 1
              if (shown++ < 4)
                console.log(`BAD load ${load} ${label} #${n} ${text.length}\n` + (await page.evaluate(() => (window as any).L.join("\n"))) + "\nEND")
            }
          }
      for (const label in seen) console.log(`RESULT ${name} load ${load} ${label}: bad ${bad[label] ?? 0} of ${seen[label]}`)
    }
    await browser.close()
  })
