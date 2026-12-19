// Build time, memory and scroll cost per design, one fresh browser per case.
// Chromium also reports V8 heap and Blink DOM counters over CDP; both report
// resident memory of the browser's process tree from /proc.
//
// Usage: DISPLAY=:87 node memory.ts <chromium|firefox> <out.json> <label=page?params>...
import { serve, rssOfTree, sleep } from "./lib.ts"
import { chromium, firefox } from "playwright"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const [browserName, outFile, ...cases] = process.argv.slice(2)
const { server, base } = await serve()
interface Sample {
  label: string
  url: string
  readyMs?: number
  timings?: Record<string, number>
  jsHeapMB?: number
  domNodes?: number
  elements?: number
  textNodes?: number
  rssTotalMB?: number
  rssContentMB?: number
  scroll?: Awaited<ReturnType<Window["__probe"]["scrollTest"]>>
  jump?: number[]
  error?: string
}
const results = { browser: browserName, cases: [] as Sample[] }

function treeRoot(dir: string) {
  for (const pid of fs.readdirSync("/proc").filter((d) => /^\d+$/.test(d))) {
    try {
      const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8")
      const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8")
      const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1])
      const parentCmd = fs.readFileSync(`/proc/${ppid}/cmdline`, "utf8")
      if (cmd.includes(dir) && !parentCmd.includes(dir)) return Number(pid)
    } catch {}
  }
}

for (const c of cases) {
  const label = c.slice(0, c.indexOf("="))
  const url = c.slice(c.indexOf("=") + 1)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "findable-mem-"))
  const type = browserName === "firefox" ? firefox : chromium
  const context = await type.launchPersistentContext(dir, {
    headless: false,
    viewport: { width: 1200, height: 900 },
  })
  const page = context.pages()[0] || (await context.newPage())
  const t0 = Date.now()
  const entry: Sample = { label, url }
  try {
    await page.goto(base + url, { timeout: 600000 })
    await page.waitForSelector('html[data-ready="1"]', { timeout: 600000 })
    entry.readyMs = Date.now() - t0
    entry.timings = await page.evaluate(() => window.__page.timings)
    await sleep(2000)
    if (browserName !== "firefox") {
      const cdp = await context.newCDPSession(page)
      await cdp.send("HeapProfiler.collectGarbage")
      await sleep(500)
      const heap = await cdp.send("Runtime.getHeapUsage")
      const dom = await cdp.send("Memory.getDOMCounters")
      entry.jsHeapMB = +(heap.usedSize / 1048576).toFixed(1)
      entry.domNodes = dom.nodes
    }
    entry.elements = await page.evaluate(
      () => document.getElementsByTagName("*").length,
    )
    entry.textNodes = await page.evaluate(() => {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      let n = 0
      while (w.nextNode()) n++
      return n
    })
    const procs = rssOfTree(treeRoot(dir))
    entry.rssTotalMB = Math.round(procs.reduce((a, p) => a + p.rssKB, 0) / 1024)
    const content = procs.filter(
      (p) =>
        /--type=renderer|-isForBrowser|tab/.test(p.cmd) &&
        !/extension/.test(p.cmd),
    )
    entry.rssContentMB = Math.round(
      Math.max(0, ...content.map((p) => p.rssKB)) / 1024,
    )
    entry.scroll = await page.evaluate(() =>
      window.__probe.scrollTest(2000, 80),
    )
    entry.jump = await page.evaluate(async () => {
      const s = document.getElementById("scroller")!
      const out = []
      for (const f of [0.25, 0.75, 0.5, 0.9, 0.1]) {
        const t = performance.now()
        s.scrollTop = s.scrollHeight * f
        await new Promise<number>((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        )
        out.push(Math.round(performance.now() - t))
      }
      return out
    })
  } catch (error) {
    entry.error = String(error).slice(0, 200)
    entry.readyMs = Date.now() - t0
  }
  results.cases.push(entry)
  console.log(JSON.stringify(entry))
  await context.close()
  fs.rmSync(dir, { recursive: true, force: true })
}
fs.writeFileSync(outFile, JSON.stringify(results, null, 2))
server.close()
