// Counts the layer's DOM changes per scroll jump and times them with a dense query open.
//
// Usage: xvfb-run -a node bench/limits/dense.ts <out.jsonl> <rounds> <label=query>...
// QUERY defaults to a word on every eighth row.
import { appendFileSync } from "node:fs"
import { join } from "node:path"
import { launch, serve, sleep, x } from "../lib.ts"

const [out, rounds, ...cases] = process.argv.slice(2)
const name = process.env.BROWSER ?? "chromium"
const { server, base } = await serve(join(import.meta.dirname, ".."))

const jumps = (shift: number) =>
  `(async () => {
    const s = document.getElementById("scroller")
    const ops = { splitText: 0, insertBefore: 0, remove: 0, normalize: 0, attr: 0 }
    const undo = []
    const count = (proto, key, as) => {
      const original = proto[key]
      proto[key] = function (...args) { ops[as ?? key]++; return original.apply(this, args) }
      undo.push(() => (proto[key] = original))
    }
    count(Text.prototype, "splitText")
    count(Node.prototype, "insertBefore")
    count(Node.prototype, "normalize")
    count(Element.prototype, "remove")
    count(Element.prototype, "setAttribute", "attr")
    count(Element.prototype, "removeAttribute", "attr")
    const tasks = []
    const observer = typeof PerformanceObserver === "function" && PerformanceObserver.supportedEntryTypes.includes("longtask")
      ? new PerformanceObserver((l) => tasks.push(...l.getEntries().map((e) => e.duration))) : undefined
    observer?.observe({ type: "longtask" })
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    const first = [], settled = []
    for (const f of [0.25, 0.75, 0.5, 0.9, 0.1]) {
      const t = performance.now()
      s.scrollTop = s.scrollHeight * (f + ${shift})
      await frame()
      first.push(Math.round(performance.now() - t))
      // Settled once four frames in a row are quick.
      let last = performance.now(), quick = 0
      while (quick < 4) {
        await new Promise((r) => requestAnimationFrame(r))
        await new Promise((r) => setTimeout(r, 30))
        const now = performance.now()
        quick = now - last < 80 ? quick + 1 : 0
        last = now
      }
      settled.push(Math.round(performance.now() - t))
    }
    const wheel = []
    s.scrollTop = s.scrollHeight * (0.3 + ${shift})
    await new Promise((r) => setTimeout(r, 1500))
    let prev = performance.now()
    const end = prev + 2500
    while (performance.now() < end) {
      s.scrollTop += 80
      const now = await new Promise((r) => requestAnimationFrame(r))
      wheel.push(now - prev)
      prev = now
    }
    wheel.shift()
    for (const u of undo) u()
    observer?.disconnect()
    wheel.sort((a, b) => a - b)
    return { first, settled, ops, frames: wheel.length, median: Math.round(wheel[wheel.length >> 1]), p95: Math.round(wheel[Math.floor(wheel.length * 0.95)]), longest: Math.round(wheel.at(-1)) }
  })()`

type Run = {
  first: number[]
  settled: number[]
  ops: Record<string, number>
  frames: number
  median: number
  p95: number
  longest: number
}
const mid = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]
for (let round = 1; round <= Number(rounds); round++) {
  for (const c of round % 2 ? cases : [...cases].reverse()) {
    const at = c.indexOf("=")
    const label = c.slice(0, at)
    const { browser, page } = await launch(name)
    await page.goto(`${base}limits/first.html?${c.slice(at + 1)}`)
    await page.waitForFunction(() => document.documentElement.dataset.ready)
    await sleep(800)
    const quiet = (await page.evaluate(jumps(0))) as Run
    x(
      "move:300,420",
      "key:ctrl+f",
      "sleep:400",
      "type:" + (process.env.QUERY ?? "tyrell"),
    )
    await sleep(Number(process.env.COUNT_MS ?? 6000))
    const dense = (await page.evaluate(jumps(0.02))) as Run
    await browser.close()
    appendFileSync(
      out,
      JSON.stringify({
        round,
        name,
        label,
        query: c.slice(at + 1),
        quiet,
        dense,
      }) + "\n",
    )
    const show = (r: Run) =>
      `jump ${mid(r.first)} (${Math.max(...r.first)}) settled ${mid(r.settled)} wheel ${r.median}/${r.p95}/${r.longest} frames ${r.frames}`
    console.log(
      round,
      label.padEnd(16),
      "quiet:",
      show(quiet),
      "| dense:",
      show(dense),
      JSON.stringify(dense.ops),
    )
  }
}
server.close()
