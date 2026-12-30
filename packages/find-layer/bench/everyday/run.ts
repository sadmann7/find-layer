// Drives the everyday page through mounting, scrolling, edits, memory and the
// real find bar, one fresh browser per case, and appends a JSON line for each.
//
// Usage: node bench/everyday/run.ts <out.jsonl> <case>... (on an X server)
// A case is browser:build:app:rows:fl:cpu, such as chromium:npm:grid:2000:1:4.
// STEPS=memory,load,scroll,edit,find narrows what runs.
import { chromium, firefox } from "playwright"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { rssOfTree, serve, sleep, x } from "../lib.ts"

const [outFile, ...cases] = process.argv.slice(2)
fs.mkdirSync(path.dirname(outFile), { recursive: true })
const { server, base } = await serve(
  path.join(import.meta.dirname, "../tmp/everyday"),
)
const steps = new Set(
  (process.env.STEPS ?? "memory,load,scroll,edit,find").split(","),
)
const WORD = "mango" + "trio"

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

for (const spec of cases) {
  const [browser, build, app, rows, fl, cpuText = "1"] = spec.split(":")
  const cpu = Number(cpuText)
  const wait = (ms: number) => sleep(ms * Math.max(1, cpu / 2))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "everyday-"))
  const type = browser === "firefox" ? firefox : chromium
  const context = await type.launchPersistentContext(dir, {
    headless: false,
    viewport: null,
    firefoxUserPrefs: { "privacy.reduceTimerPrecision": false },
    args:
      browser === "firefox"
        ? []
        : ["--window-position=0,0", "--window-size=1400,1000"],
  })
  const page = context.pages()[0] ?? (await context.newPage())
  const cdp =
    browser === "firefox" ? undefined : await context.newCDPSession(page)
  if (cpu > 1) await cdp?.send("Emulation.setCPUThrottlingRate", { rate: cpu })
  const url = `${base}${build}/index.html?app=${app}&n=${rows}&fl=${fl}`
  const entry: Record<string, unknown> = {
    browser,
    build,
    app,
    rows: Number(rows),
    fl: Number(fl),
    cpu,
    load1: os.loadavg()[0],
  }
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(String(error).slice(0, 300)))
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text().slice(0, 300))
  })

  // The page before can still be torn down while the next one mounts.
  async function open() {
    await page.goto("about:blank")
    await sleep(400)
    await page.goto(url)
    await page.waitForSelector('html[data-ready="1"]', { timeout: 60000 })
    return page.evaluate(() => window.__bench.mounted)
  }

  async function memory() {
    await cdp?.send("HeapProfiler.collectGarbage")
    await sleep(cdp ? 400 : 2500)
    const content = rssOfTree(treeRoot(dir)).filter(
      ({ cmd }) =>
        /--type=renderer|-isForBrowser|tab/.test(cmd) && !/extension/.test(cmd),
    )
    return Math.max(...content.map(({ rssKB }) => rssKB)) / 1024
  }

  try {
    // The first mount also starts the browser, so table.ts lists it apart.
    const loads = [await open()]
    entry.version = await page.evaluate(() => navigator.userAgent)
    await wait(1500)
    if (steps.has("memory")) entry.memory = await memory()

    if (steps.has("load")) for (let k = 0; k < 5; k++) loads.push(await open())
    entry.loads = loads
    await wait(1000)

    if (steps.has("scroll")) {
      entry.steady = await page.evaluate(() => window.__bench.scroll(120, 150))
      entry.jumps = await page.evaluate(() => {
        const el = document.getElementById("scroller")!
        el.scrollTop = 0
        const step = (el.scrollHeight - el.clientHeight) / 30
        return window.__bench.scroll(Math.floor(step), 60)
      })
      await page.evaluate(
        () => (document.getElementById("scroller")!.scrollTop = 0),
      )
      await wait(600)
    }

    if (steps.has("edit")) {
      const edits = []
      for (let k = 0; k < 10; k++) {
        edits.push(await page.evaluate(() => window.__bench.edit()))
        await wait(350)
      }
      entry.edits = edits
    }

    if (steps.has("find")) {
      await open()
      await wait(1000)
      x("move:300,420")
      x("key:ctrl+f", "sleep:400", "key:ctrl+a", "key:BackSpace", "sleep:600")
      const first = page.evaluate(
        (ms) => window.__bench.waitRow(window.__bench.matches[0], ms),
        fl === "1" ? 30000 : 1000,
      )
      x("type:" + WORD.slice(0, -1))
      // The X helper waits 20 ms before each key it types.
      const typedAt = Number(x("stamp", "type:" + WORD.slice(-1))) + 20
      const firstAt = await first
      if (firstAt) entry.first = firstAt - typedAt
      await wait(2000)
      entry.memoryFind = await memory()
      x("key:Escape", "sleep:300")
    }
  } catch (error) {
    errors.push(String(error).slice(0, 400))
  }
  if (errors.length) entry.errors = errors.slice(0, 5)
  fs.appendFileSync(outFile, JSON.stringify(entry) + "\n")
  console.log(spec, errors.length ? `errors: ${errors[0]}` : "ok")
  await context.close()
  fs.rmSync(dir, { recursive: true, force: true })
}
server.close()
