// Prints where Blink spends a forced layout of every hidden block, from a trace.
// Usage: xvfb-run -a node bench/limits/trace.ts <query>...
import { join } from "node:path"
import { launch, serve } from "../lib.ts"
const { server, base } = await serve(join(import.meta.dirname, ".."))
for (const query of process.argv.slice(2)) {
  const { browser, page } = await launch("chromium")
  await page.goto(`${base}limits/first.html?${query}`)
  await page.waitForFunction(() => document.documentElement.dataset.ready)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Profiler.enable").catch(() => {})
  const events: { name: string; dur?: number }[] = []
  cdp.on("Tracing.dataCollected", (e) => events.push(...(e.value as never[])))
  const done = new Promise((r) => cdp.once("Tracing.tracingComplete", r))
  await cdp.send("Tracing.start", {
    transferMode: "ReportEvents",
    categories:
      "blink,blink.debug,blink.debug.layout,devtools.timeline,loading,fonts,v8,blink_gc,disabled-by-default-blink.debug.layout,disabled-by-default-blink_gc,disabled-by-default-v8.gc",
  } as never)
  const ms = await page.evaluate(() => {
    const els = [...document.querySelectorAll<HTMLElement>(".fl-group[hidden]")]
    const t = performance.now()
    for (const el of els) el.style.contentVisibility = "visible"
    document.body.offsetHeight
    return performance.now() - t
  })
  await cdp.send("Tracing.end")
  await done
  const sum = new Map<string, [number, number]>()
  for (const e of events)
    if (e.dur) {
      const s = sum.get(e.name) ?? [0, 0]
      sum.set(e.name, [s[0] + e.dur / 1000, s[1] + 1])
    }
  console.log(query, Math.round(ms), "ms")
  for (const [k, [d, n]] of [...sum]
    .sort((a, b) => b[1][0] - a[1][0])
    .slice(0, 16))
    console.log("   ", k.padEnd(46), d.toFixed(0).padStart(6), "ms", n)
  await browser.close()
}
server.close()
