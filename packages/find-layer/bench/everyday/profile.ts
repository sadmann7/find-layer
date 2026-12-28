// Profiles one step of the everyday page in Chromium: self time per trace event
// and per JavaScript function on the page's main thread.
//
// Usage: DISPLAY=:93 node bench/everyday/profile.ts <build:app:rows:fl:cpu> <step> [out.json]
// Steps: load, scroll, scroll-open, remount, rerender, letters, first, or an edit such as sort.
// A11Y=1 turns on the accessibility tree, as a screen reader would.
import { chromium } from "playwright"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { serve, sleep, x } from "../lib.ts"

const [spec, step, outFile] = process.argv.slice(2)
const [build, app, rows, fl, cpuText = "1"] = spec.split(":")
const cpu = Number(cpuText)
const root = path.join(import.meta.dirname, "../tmp/everyday")
const { server, base } = await serve(root)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "everyday-"))
const context = await chromium.launchPersistentContext(dir, {
  headless: false,
  viewport: null,
  args: [
    "--window-position=0,0",
    "--window-size=1400,1000",
    ...(process.env.A11Y ? ["--force-renderer-accessibility"] : []),
  ],
})
const page = context.pages()[0] ?? (await context.newPage())
const cdp = await context.newCDPSession(page)
if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu })
const url = `${base}${build}/index.html?app=${app}&n=${rows}&fl=${fl}`

interface TraceEvent {
  name: string
  ph: string
  ts: number
  dur?: number
  pid: number
  tid: number
  args?: { data?: { functionName?: string; url?: string } }
}

const events: TraceEvent[] = []
cdp.on("Tracing.dataCollected", ({ value }) =>
  events.push(...(value as unknown as TraceEvent[])),
)

async function start() {
  await cdp.send("Tracing.start", {
    transferMode: "ReportEvents",
    traceConfig: {
      includedCategories: [
        "devtools.timeline",
        "disabled-by-default-devtools.timeline",
        "blink",
        "accessibility",
        "v8",
        "cc",
      ],
    },
  })
  await cdp.send("Profiler.enable")
  await cdp.send("Profiler.setSamplingInterval", { interval: 100 })
  await cdp.send("Profiler.start")
}

const scrollTop = () =>
  page.evaluate(() => (document.getElementById("scroller")!.scrollTop = 0))

async function openBar(query: string) {
  x("move:300,420")
  x("key:ctrl+f", "sleep:400", "key:ctrl+a", "key:BackSpace", "sleep:600")
  if (query) x("type:" + query)
  await sleep(1200)
}

async function run() {
  if (step === "scroll" || step === "scroll-open") {
    await page.evaluate(() => window.__bench.scroll(120, 150))
    await scrollTop()
    await page.evaluate(() => {
      const el = document.getElementById("scroller")!
      return window.__bench.scroll(
        Math.floor((el.scrollHeight - el.clientHeight) / 30),
        60,
      )
    })
  } else if (step === "remount") {
    await page.evaluate(() => window.__bench.remount(5))
  } else if (step === "rerender") {
    await page.evaluate(() => window.__bench.rerender(100))
    await sleep(600)
  } else if (step === "letters") {
    for (const letter of "mango" + "trio") {
      x("type:" + letter)
      await sleep(450 * Math.max(1, cpu / 2))
    }
  } else if (step === "first") {
    const matches = await page.evaluate(() => window.__bench.matches)
    const shown = page.evaluate(
      (row) => window.__bench.waitRow(row, 30000),
      matches[0],
    )
    x("type:" + "mango" + "trio")
    await shown
    await sleep(500)
  } else {
    const [op, arg] = step.split("-")
    for (let k = 0; k < 3; k++) {
      await page.evaluate(
        ([op, arg]) =>
          (
            window.__bench.ops as unknown as Record<
              string,
              (arg?: string) => Promise<unknown>
            >
          )[op!](arg),
        [op, arg],
      )
      await sleep(400)
      await page.evaluate(() => window.__bench.ops.restore())
      await sleep(400)
    }
  }
}

if (step === "load") {
  await page.goto(url)
  await page.waitForSelector('html[data-ready="1"]')
  await start()
  await page.reload()
  await page.waitForSelector('html[data-ready="1"]')
  await sleep(800)
} else {
  await page.goto(url)
  await page.waitForSelector('html[data-ready="1"]')
  await sleep(1500)
  if (step === "scroll-open") {
    await openBar("mango")
    await scrollTop()
  }
  if (step === "letters" || step === "first") await openBar("")
  await start()
  await run()
}
const { profile } = await cdp.send("Profiler.stop")
const done = new Promise((resolve) =>
  cdp.once("Tracing.tracingComplete", resolve),
)
await cdp.send("Tracing.end")
await done

const self = new Map<number, number>()
const deltas = profile.timeDeltas ?? []
for (const [k, id] of (profile.samples ?? []).entries())
  self.set(id, (self.get(id) ?? 0) + (deltas[k] ?? 0) / 1000)
const functions = new Map<string, number>()
for (const node of profile.nodes) {
  const { functionName, url, lineNumber } = node.callFrame
  const name = `${functionName || "(anonymous)"} ${url.split("/").pop()}:${lineNumber + 1}`
  functions.set(name, (functions.get(name) ?? 0) + (self.get(node.id) ?? 0))
}

const main = events.find(
  (event) => event.name === "FunctionCall" || event.name === "UpdateLayoutTree",
)
const mine = events
  .filter(
    (event) =>
      event.ph === "X" && event.pid === main?.pid && event.tid === main.tid,
  )
  .sort((a, b) => a.ts - b.ts || (b.dur ?? 0) - (a.dur ?? 0))
const traced = new Map<string, number>()
const stack: { end: number; name: string }[] = []
for (const event of mine) {
  const dur = event.dur ?? 0
  while (stack.length && stack.at(-1)!.end <= event.ts) stack.pop()
  const parent = stack.at(-1)
  if (parent)
    traced.set(parent.name, (traced.get(parent.name) ?? 0) - dur / 1000)
  traced.set(event.name, (traced.get(event.name) ?? 0) + dur / 1000)
  stack.push({ end: event.ts + dur, name: event.name })
}

const top = (map: Map<string, number>, count: number) =>
  [...map]
    .sort((a, b) => b[1] - a[1])
    .slice(0, count)
    .map(([name, ms]) => `${ms.toFixed(1).padStart(8)}  ${name}`)
    .join("\n")

console.log(`# ${spec} ${step}${process.env.A11Y ? " a11y" : ""}`)
console.log("## trace events, self ms\n" + top(traced, 28))
console.log("## functions, self ms\n" + top(functions, 28))
if (outFile)
  fs.writeFileSync(
    outFile,
    JSON.stringify({ traced: [...traced], functions: [...functions] }),
  )
await context.close()
fs.rmSync(dir, { recursive: true, force: true })
server.close()
