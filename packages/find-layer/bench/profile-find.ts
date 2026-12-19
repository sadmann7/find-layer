// Traces Chrome's renderer while the real find bar searches, and prints where
// the main thread spent its time: event names by self time, with counts.
//
// Usage:
//   DISPLAY=:93 node profile-find.ts <page?params> <query> <out.json> [seconds]
import { serve, launch, x, sleep } from "./lib.ts"
import fs from "node:fs"

const [url, query, outFile, seconds = "8"] = process.argv.slice(2)
const { server, base } = await serve()
const { browser, page } = await launch("chromium")
await page.goto(base + url)
await page.waitForSelector('html[data-ready="1"]', { timeout: 600000 })
await sleep(1500)
x(
  "move:300,420",
  "key:ctrl+f",
  "sleep:400",
  "key:ctrl+a",
  "key:BackSpace",
  "sleep:400",
)
await browser.startTracing(page, {
  categories: [
    "blink",
    "devtools.timeline",
    "disabled-by-default-devtools.timeline",
    "toplevel",
    "v8",
    "renderer.scheduler",
    "disabled-by-default-blink.debug",
    "loading",
  ],
})
x("type:" + query, "stamp")
await sleep(+seconds * 1000)
const buf = await browser.stopTracing()
fs.writeFileSync(outFile, buf)
interface TraceEvent {
  name: string
  args?: { name?: string }
  tid: number
  pid: number
  ph: string
  ts: number
  dur: number
}
const events: TraceEvent[] = JSON.parse(buf.toString()).traceEvents
const main = events.find(
  (e) => e.name === "thread_name" && e.args?.name === "CrRendererMain",
)
if (!main) throw new Error("Trace is missing the renderer main thread")
const tid = main.tid
const pid = main.pid
const own = events
  .filter(
    (e) =>
      e.pid === pid &&
      e.tid === tid &&
      (e.ph === "X" || e.ph === "B" || e.ph === "E"),
  )
  .sort((a, b) => a.ts - b.ts)
// Self time per name: an X event's duration minus its direct children's.
const stack: { name: string; ts: number; end: number; child: number }[] = []
const self = new Map<string, { self: number; total: number; n: number }>()
const add = (name: string, us: number, n: number) => {
  const s = self.get(name) || { self: 0, total: 0, n: 0 }
  s.self += us
  s.total += n ? us : 0
  self.set(name, s)
}
const spans = own
  .filter((e) => e.ph === "X")
  .map((e) => ({ name: e.name, ts: e.ts, end: e.ts + (e.dur || 0), child: 0 }))
for (const s of spans) {
  while (stack.length && stack.at(-1)!.end <= s.ts) {
    const done = stack.pop()!
    add(done.name, done.end - done.ts - done.child, 0)
    const st = self.get(done.name)!
    st.total += done.end - done.ts
    st.n++
  }
  if (stack.length) stack.at(-1)!.child += s.end - s.ts
  stack.push(s)
}
while (stack.length) {
  const done = stack.pop()!
  add(done.name, done.end - done.ts - done.child, 0)
  const st = self.get(done.name)!
  st.total += done.end - done.ts
  st.n++
}
const top = [...self.entries()]
  .sort((a, b) => b[1].self - a[1].self)
  .slice(0, 25)
for (const [name, s] of top)
  console.log(
    `${(s.self / 1000).toFixed(0).padStart(7)} ms self ${(s.total / 1000).toFixed(0).padStart(7)} ms total ${String(s.n).padStart(6)}x  ${name}`,
  )
await browser.close()
server.close()
