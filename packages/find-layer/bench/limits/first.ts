// Times the first search, the next step and memory for variants of first.html.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node bench/limits/first.ts <out.jsonl> <rounds> <label=query>...
// BROWSER=firefox switches engine. SETTLE is the wait in ms before Ctrl+F.
import { appendFileSync } from "node:fs"
import { join } from "node:path"
import { launch, rssOfTree, serve, sleep, x } from "../lib.ts"

const [out, rounds, ...cases] = process.argv.slice(2)
const name = process.env.BROWSER ?? "chromium"
const { server, base } = await serve(join(import.meta.dirname, ".."))
process.env.XK_DELAY_MS = process.env.TYPE_MS ?? "0"

const contentMiB = () =>
  Math.round(
    Math.max(
      0,
      ...rssOfTree(process.pid)
        .filter(
          (p) =>
            /--type=renderer|-isForBrowser|tab/.test(p.cmd) &&
            !/extension/.test(p.cmd),
        )
        .map((p) => p.rssKB),
    ) / 1024,
  )

async function trial(query: string) {
  const { browser, page, version } = await launch(name)
  try {
    await page.goto(`${base}limits/first.html?${query}`)
    await page.waitForFunction(
      () => document.documentElement.dataset.ready,
      null,
      { timeout: 120000 },
    )
    if (query.includes("warm=idle"))
      await page.waitForFunction(() => window.__first.warmed.done, null, {
        timeout: 300000,
      })
    await sleep(Number(process.env.SETTLE ?? 500))
    const ready = contentMiB()
    const rows = await page.evaluate(() => window.__first.rows.length)
    x("move:300,420", "key:ctrl+f", "sleep:400")
    const reach = async (action: string, row: number) => {
      const at = Number(x(action, "stamp")) - 20
      const first = row - (row % Number(/group=(\d+)/.exec(query)?.[1] ?? 100))
      const entry = await page.waitForFunction(
        (f) => {
          const { log, scroller, ROW } = window.__first
          const shown = log.find((e) => e.kind === "shown" && e.first === f)
          const match = log.find(
            (e) => e.kind === "beforematch" && e.first === f,
          )
          return (
            shown && {
              match: match!.wall,
              shown: shown.wall,
              middle: (scroller.scrollTop + scroller.clientHeight / 2) / ROW,
            }
          )
        },
        first,
        { timeout: 120000 },
      )
      const value = (await entry.jsonValue()) as {
        match: number
        shown: number
        middle: number
      }
      return {
        match: value.match - at,
        shown: value.shown - at,
        off: Math.round(value.middle - row),
      }
    }
    const first = await reach("type:mangotrio", Math.floor(rows * 0.305))
    await sleep(600)
    const next = await reach("key:Return", Math.floor(rows * 0.61))
    await sleep(300)
    const page_ = await page.evaluate(() => ({
      ...window.__first.timings,
      warmed: window.__first.warmed,
      longest: Math.max(0, ...window.__first.longTasks.map((t) => t.ms)),
    }))
    return { version, ready, searching: contentMiB(), first, next, ...page_ }
  } finally {
    await browser.close()
  }
}

for (let round = 1; round <= Number(rounds); round++) {
  for (const c of round % 2 ? cases : [...cases].reverse()) {
    const at = c.indexOf("=")
    const label = c.slice(0, at)
    try {
      const r = await trial(c.slice(at + 1))
      appendFileSync(
        out,
        JSON.stringify({ round, name, label, query: c.slice(at + 1), ...r }) +
          "\n",
      )
      console.log(
        round,
        label.padEnd(22),
        "first",
        r.first.match,
        r.first.shown,
        "off",
        r.first.off,
        "| next",
        r.next.match,
        "off",
        r.next.off,
        "| MiB",
        r.ready,
        r.searching,
        "| build",
        Math.round(r.build),
        "warm",
        Math.round(r.warmed.ms),
        "max",
        r.warmed.longest.toFixed(1),
      )
    } catch (error) {
      console.log(round, label, "FAILED", String(error).slice(0, 200))
    }
  }
}
server.close()
