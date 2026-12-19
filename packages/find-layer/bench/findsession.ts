// Scrolling and jumping while the find bar holds a query, compared with no
// search: does a query with many matches make the page's own DOM work slower?
//
// Usage: DISPLAY=:87 [SHIFT=1] [IDLE_MS=60000] [GC=1] node findsession.ts <chromium|firefox> <page?params> <out.json> <query>...
// SHIFT=1 moves every phase's jumps 2% further down, so a page that keeps work
// from an earlier visit gets no credit for it. IDLE_MS adds a last phase after
// that long with nothing happening. GC=1 (Chromium only) adds a phase after a
// forced garbage collection, with the bar still open on the last query.
import { serve, launch, x, sleep } from "./lib.ts"
import fs from "node:fs"

const [browserName, url, outFile, ...queries] = process.argv.slice(2)
const { server, base } = await serve()
const forceGC = !!process.env.GC && browserName === "chromium"
const { browser, page, version } = await launch(browserName, {
  extraArgs: forceGC ? ["--js-flags=--expose-gc"] : [],
})
await page.goto(base + url)
await page.waitForSelector('html[data-ready="1"]', { timeout: 600000 })
await sleep(1500)
x("move:300,420")

let phase = 0
const measure = () =>
  page.evaluate(
    async (shift) => {
      const s = document.getElementById("scroller")!
      const frame = () =>
        new Promise<number>((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        )
      const jumps = []
      for (const f of [0.25, 0.75, 0.5, 0.9, 0.1]) {
        const t = performance.now()
        s.scrollTop = s.scrollHeight * (f + shift)
        await frame()
        jumps.push(Math.round(performance.now() - t))
      }
      s.scrollTop = s.scrollHeight * (0.3 + shift)
      await frame()
      const scroll = await window.__probe.scrollTest(2000, 80)
      return {
        jumps,
        scroll: {
          median: +scroll.median.toFixed(1),
          p95: +scroll.p95.toFixed(1),
          max: +scroll.max.toFixed(1),
        },
      }
    },
    process.env.SHIFT ? 0.02 * phase++ : 0,
  )

const result = {
  browser: browserName,
  version,
  url,
  shift: !!process.env.SHIFT,
  forcedGC: forceGC,
  runs: [] as ({ label: string } & Awaited<ReturnType<typeof measure>>)[],
}
const record = async (label: string) => {
  const m = await measure()
  result.runs.push({ label, ...m })
  console.log(label, JSON.stringify(m))
}
await record("no search")
for (const q of queries) {
  x(
    "key:ctrl+f",
    "sleep:300",
    "key:ctrl+a",
    "key:BackSpace",
    "sleep:300",
    "type:" + q,
  )
  await sleep(10000)
  await record(`bar open on ${q}`)
}
if (forceGC) {
  await page.evaluate(() => window.gc!())
  await sleep(500)
  await record(`bar open on ${queries.at(-1)}, after gc()`)
}
x("key:Escape")
await sleep(1500)
await record("after Esc")
await page.evaluate(() => getSelection()!.removeAllRanges())
await sleep(500)
await record("after Esc, selection cleared")
if (process.env.IDLE_MS) {
  await sleep(+process.env.IDLE_MS)
  await record(`after ${Math.round(Number(process.env.IDLE_MS) / 1000)} s idle`)
}
fs.writeFileSync(outFile, JSON.stringify(result, null, 2))
await browser.close()
server.close()
