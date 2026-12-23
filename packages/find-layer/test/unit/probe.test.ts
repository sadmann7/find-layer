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

for (const [name, type] of engines)
  test(name, async () => {
    const browser = await type.launch()
    const page = await browser.newPage({ viewport: { width: 1300, height: 700 } })
    page.on("pageerror", (e) => console.log("ERR", e.message))
    const cases: [string, string, P, P][] = [
      ["shadow A to B", "long&two&shadow", [110, 3], [730, 1]],
      ["shadow B to A", "long&two&shadow", [730, 3], [110, 1]],
      ["two A to B", "long&two", [110, 3], [730, 1]],
      ["one words to right", "long", [110, 3], [700, 1]],
      ["one words to above", "long", [110, 53], [110, -1]],
      ["one beside to beside", "long", [500, 3], [500, 1]],
      ["one words to words", "long", [110, 1], [110, 3]],
      ["virtual words to words", "long&virtual", [110, 51], [110, 53]],
      ["virtual beside to below", "long&virtual", [500, 53], [110, -2]],
    ]
    for (const [label, query, from, to] of cases) {
      const lengths: number[] = []
      let shown = 0
      for (let n = 0; n < N; n++) {
        await page.goto(`${base}test/unit/chat-copy.html?${query}`)
        await page.waitForFunction(() => (window as any).ready)
        const top = await page.evaluate((far) => {
          const w = window as any
          if (far) w.scroller.scrollTop = 3700
          const L: string[] = (w.L = [])
          const d = (x: any) => (x?.nodeType === 3 ? x.data.slice(0, 11) : x && `${x.nodeName}.${x.className ?? ""}`)
          const st = () => {
            const s = getSelection()!
            let r = ""
            try {
              const roots = w.scroller.getRootNode() === document ? [] : [w.scroller.getRootNode()]
              const c = (s as any).getComposedRanges({ shadowRoots: roots })[0]
              r = c && ` composed ${d(c.startContainer)}:${c.startOffset}..${d(c.endContainer)}:${c.endOffset}`
            } catch (e) {
              r = " composed?"
            }
            const own = w.scroller.getRootNode().getSelection?.()
            return `${d(s.anchorNode)}:${s.anchorOffset}>${d(s.focusNode)}:${s.focusOffset} n${s.rangeCount}${r}${own ? ` root ${d(own.anchorNode)}>${d(own.focusNode)}` : ""}`
          }
          const t0 = performance.now()
          const log = (s: string) => L.push(`${(performance.now() - t0).toFixed(1)} ${s} | ${st()}`)
          w.log = log
          for (const t of ["mousedown", "mousemove", "mouseup"]) {
            addEventListener(t, (e: any) => log(`${t} ${e.clientX},${e.clientY}`))
          }
          document.addEventListener("selectstart", (e) => log("selectstart " + d(e.target)))
          document.addEventListener("selectionchange", () => log("change"))
          addEventListener("copy", () => log("copy"))
          const P = Selection.prototype as any
          for (const m of ["setBaseAndExtent", "extend"]) {
            const o = P[m]
            P[m] = function (...a: any[]) {
              const r = o.apply(this, a)
              log(`js ${m} ${a.map((v) => (typeof v === "object" ? d(v) : v))}`)
              return r
            }
          }
          return w.scroller.getBoundingClientRect().top - w.scroller.scrollTop
        }, from[1] > 40)
        await page.waitForTimeout(60)
        const y = (row: number) => (row === -1 ? 25 : row === -2 ? 518 : top + row * 74 + 47)
        await page.mouse.move(from[0], y(from[1]))
        await page.mouse.down()
        await page.mouse.move(to[0], y(to[1]), { steps: 6 })
        await page.mouse.up()
        if (n % 2) await page.waitForTimeout(150)
        await page.evaluate(() => (window as any).log("before copy"))
        await page.keyboard.press("ControlOrMeta+c")
        await page.evaluate(() => {
          const f = document.querySelector("textarea")!
          f.value = ""
          f.focus()
        })
        await page.keyboard.press("ControlOrMeta+v")
        const length = await page.evaluate(() => document.querySelector("textarea")!.value.length)
        lengths.push(length)
        if ((length > 900 || !length) && shown++ < 2)
          console.log(`BAD ${label} #${n} ${length}\n` + (await page.evaluate(() => (window as any).L.join("\n"))))
      }
      console.log(`RESULT ${name} ${label}: ${lengths.join(" ")}`)
    }
    await browser.close()
  })
