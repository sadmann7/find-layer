// Drives the everyday page through load, scrolling, edits, re-renders, the real
// find bar and remounts, one fresh browser per case, and appends a JSON line each.
//
// Usage: DISPLAY=:93 node bench/everyday/run.ts <out.jsonl> <case>...
// A case is browser:build:app:rows:fl:cpu, such as chromium:new:grid:2000:1:4.
// STEPS=load,scroll,rerender,edits,find,remount narrows what runs.
import { chromium, firefox, type CDPSession, type Page } from "playwright"
import crypto from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { capture, rssOfTree, serve, sleep, x } from "../lib.ts"

const [outFile, ...cases] = process.argv.slice(2)
const root = path.join(import.meta.dirname, "../tmp/everyday")
const { server, base } = await serve(root)
const steps = new Set(
  (process.env.STEPS ?? "load,scroll,rerender,edits,find,remount").split(","),
)
const WORD = "mango" + "trio"
const round = (value: number) => Math.round(value * 100) / 100

// A page that stops drawing never answers, so every wait on it has an end.
function within<T>(work: Promise<T>, ms: number, name: string) {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => fail(new Error(`${name} took over ${ms} ms`)), ms)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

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

const COUNTERS = [
  "TaskDuration",
  "ScriptDuration",
  "LayoutDuration",
  "RecalcStyleDuration",
] as const

type Counters = Record<(typeof COUNTERS)[number], number>

async function counters(cdp: CDPSession | undefined) {
  if (!cdp) return undefined
  const { metrics } = await cdp.send("Performance.getMetrics")
  return Object.fromEntries(
    COUNTERS.map((name) => [
      name,
      (metrics.find((metric) => metric.name === name)?.value ?? 0) * 1000,
    ]),
  ) as Counters
}

function spent(before: Counters | undefined, after: Counters | undefined) {
  if (!before || !after) return undefined
  return COUNTERS.map((name) => round(after[name] - before[name]))
}

for (const spec of cases) {
  const [browserName, build, app, rows, fl, cpuText = "1"] = spec.split(":")
  const cpu = Number(cpuText)
  const wait = (ms: number) => sleep(ms * Math.max(1, cpu / 2))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "everyday-"))
  const type = browserName === "firefox" ? firefox : chromium
  const context = await type.launchPersistentContext(dir, {
    headless: false,
    viewport: null,
    firefoxUserPrefs: { "privacy.reduceTimerPrecision": false },
    args:
      browserName === "firefox"
        ? []
        : ["--window-position=0,0", "--window-size=1400,1000"],
  })
  const page: Page = context.pages()[0] ?? (await context.newPage())
  const cdp =
    browserName === "firefox" ? undefined : await context.newCDPSession(page)
  await cdp?.send("Performance.enable")
  if (cdp && cpu > 1)
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu })
  const [bundle, groupSize] = build.split("@")
  const url = `${base}${bundle}/index.html?app=${app}&n=${rows}&fl=${fl}&gs=${groupSize ?? ""}&late=${process.env.LATE ?? ""}`
  const entry: Record<string, unknown> = {
    spec,
    browser: browserName,
    version: context.browser()?.version(),
    build,
    hash: crypto
      .createHash("sha256")
      .update(fs.readFileSync(path.join(root, bundle, "app.js")))
      .digest("hex")
      .slice(0, 12),
    app,
    rows: Number(rows),
    fl: Number(fl),
    cpu,
    round: Number(process.env.ROUND ?? 0),
    version2: true,
    steps: [...steps].join(),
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
    const sample: Record<string, number> = {}
    if (cdp) {
      await cdp.send("HeapProfiler.collectGarbage")
      await sleep(400)
      const heap = await cdp.send("Runtime.getHeapUsage")
      const dom = await cdp.send("Memory.getDOMCounters")
      sample.heapMiB = round(heap.usedSize / 1048576)
      sample.nodes = dom.nodes
      sample.listeners = dom.jsEventListeners
    } else await sleep(2500)
    const content = rssOfTree(treeRoot(dir)).filter(
      (p) =>
        /--type=renderer|-isForBrowser|tab/.test(p.cmd) &&
        !/extension/.test(p.cmd),
    )
    sample.rssMiB = Math.round(
      Math.max(0, ...content.map((p) => p.rssKB)) / 1024,
    )
    return sample
  }

  async function scrollBoth() {
    const steady = await page.evaluate(() => window.__bench.scroll(120, 150))
    await page.evaluate(
      () => (document.getElementById("scroller")!.scrollTop = 0),
    )
    const jumps = await page.evaluate(() => {
      const el = document.getElementById("scroller")!
      return window.__bench.scroll(
        Math.floor((el.scrollHeight - el.clientHeight) / 30),
        60,
      )
    })
    await page.evaluate(
      () => (document.getElementById("scroller")!.scrollTop = 0),
    )
    await wait(300)
    return { steady, jumps }
  }

  try {
    const loads = []
    for (let k = 0; k < (steps.has("load") ? 5 : 1); k++)
      loads.push(await open())
    entry.loads = loads
    await wait(1500)
    entry.memoryMounted = await memory()

    if (steps.has("scroll")) entry.scrollClosed = await scrollBoth()

    if (steps.has("rerender")) {
      const before = await counters(cdp)
      entry.rerender = await page.evaluate(() => window.__bench.rerender(100))
      await wait(600)
      entry.rerenderSpent = spent(before, await counters(cdp))
      const idle = await counters(cdp)
      await page.evaluate(() => window.__bench.scroll(0, 100))
      await wait(600)
      entry.idleSpent = spent(idle, await counters(cdp))
    }

    if (steps.has("edits")) {
      const edits: Record<string, unknown[]> = {}
      const run = async (name: string, op: string, arg?: string) => {
        const before = await counters(cdp)
        const result = await page.evaluate(
          ([op, arg]) =>
            (
              window.__bench.ops as unknown as Record<
                string,
                (arg?: string) => Promise<Record<string, number>>
              >
            )[op!](arg),
          [op, arg],
        )
        await wait(350)
        ;(edits[name] ??= []).push({
          ...result,
          spent: spent(before, await counters(cdp)),
        })
      }
      for (let k = 0; k < 5; k++) await run("cell", "cell")
      await run("restore", "restore")
      for (const where of ["top", "mid", "end"])
        for (let k = 0; k < 3; k++) {
          await run(`insert-${where}`, "insert", where)
          await run(`remove-${where}`, "remove", where)
        }
      for (const op of ["sort", "filter", "replace"])
        for (let k = 0; k < 3; k++) {
          await run(op, op)
          await run(`${op}-back`, "restore")
        }
      entry.edits = edits
    }

    if (steps.has("bulk")) {
      const bulk: Record<string, unknown[]> = {}
      const run = async (name: string, op: "sort" | "replace" | "restore") => {
        const result = await page.evaluate(async (op) => {
          const start = performance.now()
          const timing = await window.__bench.ops[op]()
          while (
            document.querySelector(".fl-layer .fl-row:empty") &&
            performance.now() - start < 30000
          )
            await new Promise((done) => requestAnimationFrame(done))
          return { ...timing, read: performance.now() - start }
        }, op)
        await wait(350)
        ;(bulk[name] ??= []).push(result)
      }
      for (const op of ["sort", "replace"] as const)
        for (let k = 0; k < Number(process.env.BULK_RUNS ?? 4); k++) {
          await run(op, op)
          await run(`${op}-back`, "restore")
        }
      entry.bulk = bulk
    }

    if (steps.has("early")) {
      const early: Record<string, unknown>[] = []
      const shots = path.join(path.dirname(outFile), "shots")
      fs.mkdirSync(shots, { recursive: true })
      for (const delay of [0, 200, 1000])
        for (let k = 0; k < Number(process.env.EARLY_RUNS ?? 3); k++) {
          const note = (text: string) =>
            console.error(`${spec} early ${delay}/${k}: ${text}`)
          try {
            await page.goto("about:blank", { timeout: 10000 })
            await sleep(400)
            x("move:300,420")
            await page.goto(url, { waitUntil: "commit", timeout: 20000 })
            note("opened")
            try {
              await page.waitForSelector("html[data-mounted]", {
                timeout: 15000 * cpu,
              })
            } catch {
              note("never mounted")
              early.push({ delay, failed: "mount" })
              continue
            }
            note("mounted")
            await sleep(delay)
            const state = await within(
              page.evaluate(() => ({
                mountedAt: Number(document.documentElement.dataset.mounted),
                now: performance.timeOrigin + performance.now(),
                unread: document.querySelectorAll(".fl-layer .fl-row:empty")
                  .length,
                blurs:
                  (window.addEventListener("blur", () => {
                    const html = document.documentElement
                    html.dataset.blurs = `${html.dataset.blurs ?? ""} ${document.querySelectorAll(".fl-layer .fl-row:empty").length}`
                  }),
                  0),
                match: window.__bench.matches[0],
                matches: window.__bench.matches.length,
                hasFocus: document.hasFocus(),
              })),
              10000,
              "state",
            )
            const first = within(
              page.evaluate(
                (row) => window.__bench.waitRow(row, 8000),
                state.match,
              ),
              12000,
              "first match",
            ).catch(() => null)
            // A click in the address bar takes focus, so the page sees no key.
            if (process.env.EARLY_VIA === "bar") x("click:500,62", "sleep:60")
            const typedAt =
              Number(
                x(
                  ...(process.env.EARLY_KEYS?.split("|") ?? [
                    "key:ctrl+f",
                    "sleep:150",
                  ]),
                  "type:" + WORD.slice(0, -1),
                  "stamp",
                  "type:" + WORD.slice(-1),
                ),
              ) + 20
            const firstAt = await first
            note(`first match ${firstAt ? "shown" : "not shown"}`)
            await wait(1500)
            const shot = capture(
              path.join(
                shots,
                `${spec.replaceAll(":", "-")}-${delay}-${k}.png`,
              ),
            )
            const after = await within(
              page.evaluate(() => ({
                unread: document.querySelectorAll(".fl-layer .fl-row:empty")
                  .length,
                blurs: document.documentElement.dataset.blurs,
                held: Array.from(
                  document.querySelectorAll(".fl-layer .fl-row"),
                ).filter((row) => row.textContent!.includes("mango" + "trio"))
                  .length,
              })),
              10000,
              "after",
            )
            early.push({
              delay,
              via: process.env.EARLY_KEYS ?? process.env.EARLY_VIA ?? "key",
              startedAfter: round(state.now - state.mountedAt),
              unreadBefore: state.unread,
              hasFocus: state.hasFocus,
              first: firstAt && round(firstAt - typedAt),
              matches: state.matches,
              held: after.held,
              unreadAfter: after.unread,
              unreadAtBlur: after.blurs,
              shot: path.basename(shot),
            })
            x("key:Escape", "sleep:300")
          } catch (error) {
            note(String(error).slice(0, 200))
            early.push({ delay, failed: String(error).slice(0, 200) })
          }
        }
      entry.early = early
    }

    if (steps.has("find")) {
      const matches = await page.evaluate(() => window.__bench.matches)
      const find: Record<string, unknown> = {}
      x("move:300,420")
      const openBar = () =>
        x("key:ctrl+f", "sleep:400", "key:ctrl+a", "key:BackSpace", "sleep:600")
      if (fl === "1") {
        openBar()
        const first = page.evaluate(
          (row) => window.__bench.waitRow(row, 30000),
          matches[0],
        )
        x("type:" + WORD.slice(0, -1))
        const typedAt = Number(x("stamp", "type:" + WORD.slice(-1))) + 20
        const firstAt = await first
        find.first = firstAt && round(firstAt - typedAt)
        await wait(1200)
        const next = page.evaluate(
          (row) => window.__bench.waitRow(row, 30000),
          matches[1],
        )
        const enterAt = Number(x("stamp", "key:Return")) + 20
        const nextAt = await next
        find.next = nextAt && round(nextAt - enterAt)
        await wait(600)
        x("key:Escape", "sleep:300")
        await page.evaluate(
          () => (document.getElementById("scroller")!.scrollTop = 0),
        )
        await wait(400)
      }
      openBar()
      void page.evaluate(() => void window.__bench.record())
      const letters: {
        letter: string
        at: number
        spent: ReturnType<typeof spent>
      }[] = []
      for (const letter of WORD) {
        const before = await counters(cdp)
        const at = Number(x("stamp", "type:" + letter)) + 20
        await wait(450)
        letters.push({ letter, at, spent: spent(before, await counters(cdp)) })
      }
      const frames = (await page.evaluate(() =>
        window.__bench.stopRecording(),
      )) as number[][]
      find.letters = letters.map(({ letter, at, spent }, k) => {
        const end = letters[k + 1]?.at ?? Infinity
        const mine = frames.filter(([start]) => start >= at && start < end)
        const gaps = mine.slice(1).map(([start], i) => start - mine[i][0])
        return {
          letter,
          spent,
          maxGap: round(Math.max(0, ...gaps)),
          work: round(mine.reduce((sum, [, work]) => sum + work, 0)),
        }
      })
      x("key:BackSpace", "key:BackSpace", "key:BackSpace", "key:BackSpace")
      await wait(1000)
      await page.evaluate(
        () => (document.getElementById("scroller")!.scrollTop = 0),
      )
      await wait(300)
      entry.scrollOpen = await scrollBoth()
      entry.memoryFind = await memory()
      x("key:Escape", "sleep:300")
      entry.find = find
    }

    if (steps.has("remount")) {
      const settleMs = Number(process.env.REMOUNT_SETTLE_MS ?? 500)
      const before = await memory()
      await page.evaluate(() => window.__bench.remount(50))
      await wait(settleMs)
      const after = await memory()
      await page.evaluate(() => window.__bench.remount(50))
      await wait(settleMs)
      entry.memoryRemount = [before, after, await memory()]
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
