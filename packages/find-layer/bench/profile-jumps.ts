// CPU profile of jumps while Chrome's find bar holds a query: JS functions,
// including DOM calls like splitText, by self time, plus trace event totals.
//
// Usage:
//   DISPLAY=:93 node profile-jumps.ts <page?params> <query|-> [shift]
import { serve, launch, x, sleep } from "./lib.ts"

const [url, query, shift = "0"] = process.argv.slice(2)
const { server, base } = await serve()
const { browser, page } = await launch("chromium")
await page.goto(base + url)
await page.waitForSelector('html[data-ready="1"]', { timeout: 600000 })
await sleep(1500)
x("move:300,420")
if (query !== "-") {
  x(
    "key:ctrl+f",
    "sleep:300",
    "key:ctrl+a",
    "key:BackSpace",
    "sleep:300",
    "type:" + query,
  )
  await sleep(10000)
}
const cdp = await page.context().newCDPSession(page)
await cdp.send("Profiler.enable")
await cdp.send("Profiler.setSamplingInterval", { interval: 100 })
await browser.startTracing(page, {
  categories: ["devtools.timeline", "blink", "toplevel"],
})
await cdp.send("Profiler.start")
const jumps = await page.evaluate(async (shift) => {
  const s = document.getElementById("scroller")!
  const frame = () =>
    new Promise<number>((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r)),
    )
  const out = []
  for (const f of [0.25, 0.75, 0.5, 0.9, 0.1, 0.33, 0.66, 0.15]) {
    const t = performance.now()
    s.scrollTop = s.scrollHeight * (f + shift)
    await frame()
    out.push(Math.round(performance.now() - t))
  }
  return out
}, +shift)
const { profile } = await cdp.send("Profiler.stop")
const trace: {
  name: string
  args?: { name?: string }
  tid: number
  pid: number
  ph: string
  dur: number
}[] = JSON.parse((await browser.stopTracing()).toString()).traceEvents
console.log("jumps", jumps.join(" "))
const dt = new Map<string, number>()
if (!profile.samples || !profile.timeDeltas)
  throw new Error("Profile is missing samples")
const byId = new Map(profile.nodes.map((n) => [n.id, n]))
for (let i = 0; i < profile.samples.length; i++) {
  const n = byId.get(profile.samples[i])!
  const key = `${n.callFrame.functionName || "(anon)"} ${n.callFrame.url.split("/").pop()}:${n.callFrame.lineNumber}`
  dt.set(key, (dt.get(key) || 0) + profile.timeDeltas[i] / 1000)
}
for (const [k, v] of [...dt].sort((a, b) => b[1] - a[1]).slice(0, 14))
  console.log(v.toFixed(1).padStart(8), "ms", k)
const main = trace.find(
  (e) => e.name === "thread_name" && e.args?.name === "CrRendererMain",
)
if (!main) throw new Error("Trace is missing the renderer main thread")
const tot = new Map<string, number>()
for (const e of trace)
  if (e.ph === "X" && e.tid === main.tid && e.pid === main.pid)
    tot.set(e.name, (tot.get(e.name) || 0) + e.dur / 1000)
for (const n of [
  "FunctionCall",
  "UpdateLayoutTree",
  "Layout",
  "LocalFrameView::performLayout",
  "PrePaint",
  "Paint",
  "Layerize",
  "Commit",
  "HitTest",
  "ParseHTML",
])
  if (tot.has(n)) console.log("trace", n, tot.get(n)!.toFixed(1))
await browser.close()
server.close()
