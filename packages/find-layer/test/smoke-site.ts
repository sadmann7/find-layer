// Loads the test page headless with each list and checks it builds, scrolls
// and runs app search, without the find bar.
// Usage: node test/smoke-site.ts [chromium|firefox] [rows].
import { chromium, firefox } from "playwright"
import { serve } from "../bench/lib.ts"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..")
const [
  name = "chromium",
  n = "100000",
  lists = "own,tanstack,virtua,react-window",
] = process.argv.slice(2)
const { server, base } = await serve(path.join(root, "site"))
const browser = await (name === "firefox" ? firefox : chromium).launch()
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
const errors: string[] = []
page.on("pageerror", (e) => errors.push(e.message))
let failed = 0
for (const list of lists.split(",")) {
  errors.length = 0
  await page.goto(`${base}index.html?n=${n}&list=${list}`)
  await page.waitForSelector('html[data-ready="1"]', { timeout: 120000 })
  const out = await page.evaluate(async () => {
    const t = window.__test
    const frame = () =>
      new Promise<number>((r) =>
        requestAnimationFrame(() => requestAnimationFrame(r)),
      )
    const s = t.scroller
    s.scrollTop = s.scrollHeight * 0.5
    await frame()
    await new Promise((r) => setTimeout(r, 300))
    const stats = t.layer.stats()
    const groupTop = t.layer.element.querySelector<HTMLElement>(
      ".fl-group:not([hidden])",
    )?.offsetTop
    const firstRow = Math.ceil(s.scrollTop / t.ROW)
    const text = t.layer.element.querySelector(".fl-group:not([hidden])")
      ? true
      : false
    let maxGap = 0
    let last = performance.now()
    let watching = true
    const tick = () => {
      const now = performance.now()
      maxGap = Math.max(maxGap, now - last)
      last = now
      if (watching) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    const t0 = performance.now()
    const search = t.appSearch()
    await search.find("mango" + "trio")
    const countMs = Math.round(performance.now() - t0)
    watching = false
    const loadGap = Math.round(maxGap)
    const m = await search.next()
    await frame()
    const sel = getSelection()!.toString()
    const selRow = t.layer.rowOfSelection()
    const rareCount = search.state.count
    const t1 = performance.now()
    await search.find("ty" + "rell")
    const denseMs = Math.round(performance.now() - t1)
    const dense = search.state.count
    const t2 = performance.now()
    await search.goTo(Math.floor(dense / 2))
    const goToMs = Math.round(performance.now() - t2)
    const { sourceMs } = t.appSearchStats()
    return {
      stats,
      groupTop,
      firstRow,
      text,
      scrollHeight: s.scrollHeight,
      count: rareCount,
      countMs,
      m,
      sel,
      selRow,
      sourceMs,
      loadGap,
      dense,
      denseMs,
      goToMs,
    }
  })
  const ok =
    !errors.length &&
    out.text &&
    out.count === 3 &&
    out.sel.toLowerCase() === "mango" + "trio" &&
    out.selRow === out.m?.row
  if (!ok) failed++
  console.log(
    `${name} ${list}: ${ok ? "ok" : "FAIL"}`,
    JSON.stringify(out),
    errors.join(" | "),
  )
}
await browser.close()
server.close()
process.exitCode = failed ? 1 : 0
