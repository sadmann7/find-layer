// Compares the wrapped layer (variant=wrap) with the build in lib-base (variant=main).
// Times build, first search, stepping, resizing and memory per variant.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node bench/chat.ts <chromium|firefox> <out.jsonl> <rounds> <label=query>...
// Rounds alternate the order. Each trial gets a fresh browser.
import { appendFileSync } from "node:fs"
import { launch, rssOfTree, serve, sleep, x } from "./lib.ts"

const [name, out, rounds, ...cases] = process.argv.slice(2)
const { server, base } = await serve()
process.env.XK_DELAY_MS = "0"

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
  const limit = { timeout: Number(process.env.LIMIT ?? 60000) }
  try {
    await page.goto(`${base}chat.html?${query}`)
    await page.waitForFunction(
      () => document.documentElement.dataset.ready,
      null,
      limit,
    )
    await sleep(1500)
    const ready = contentMiB()
    const build = await page.evaluate(() => window.__chatBench.timings)
    if (query.includes("variant=none")) return { version, ready, build }
    const wheel = () =>
      page.evaluate(async () => {
        const scroller = document.getElementById("scroller")!
        const times: number[] = []
        let last = performance.now()
        for (let i = 0; i < 120; i++) {
          scroller.scrollTop += 150
          await new Promise(requestAnimationFrame)
          times.push(performance.now() - last)
          last = performance.now()
        }
        times.sort((a, b) => a - b)
        return { p50: times[60], p95: times[114], max: times[119] }
      })
    const closed = process.env.PRESCROLL ? await wheel() : undefined
    x("move:1150,700", "key:ctrl+f", "sleep:500")
    const reach = async (action: string, index: number) => {
      const at = Number(x(action, "stamp")) - 20
      const handle = await page.waitForFunction(
        (index) => {
          const { log, matches, truth } = window.__chatBench
          const box = truth(index)
          const last = log.findLast(
            (e) =>
              e.row !== undefined && Math.abs(e.row - matches[index]) <= 100,
          )
          return last?.shown && box?.isInView && { ...last, box }
        },
        index,
        limit,
      )
      const value = (await handle.jsonValue()) as {
        shown: number
        box: { offCenter: number }
      }
      return { shown: value.shown - at, offCenter: value.box.offCenter }
    }
    const first = await reach("type:mangotrio", 0)
    await sleep(2500)
    const next = await reach("key:Return", 1)
    await sleep(1000)
    const searching = contentMiB()
    const resize = await page.evaluate(() => window.__chatBench.resize(430))
    await sleep(1000)
    const nextNarrow = await reach("key:Return", 2)
    const scroll = await wheel()
    return {
      version,
      ready,
      searching,
      build,
      first,
      next,
      nextNarrow,
      resize,
      scroll,
      closed,
    }
  } finally {
    await browser.close()
  }
}

const ms = (value: number) => Math.round(value * 10) / 10
// START continues the numbering, so separate turns in a queue still alternate.
const start = Number(process.env.START ?? 1)
for (let round = start; round < start + Number(rounds); round++)
  for (const c of round % 2 ? cases : cases.toReversed()) {
    const at = c.indexOf("=")
    const label = c.slice(0, at)
    const entry = { round, name, label, query: c.slice(at + 1) }
    try {
      const r = await trial(entry.query)
      appendFileSync(out, JSON.stringify({ ...entry, ...r }) + "\n")
      console.log(
        `${round} ${label.padEnd(18)} build ${ms(r.build.laidOut)} frame ${ms(r.build.toFrame)}`,
        r.first
          ? `| first ${r.first.shown} next ${r.next.shown} narrow ${r.nextNarrow.shown} | resize ${ms(r.resize.layer)} frame ${ms(r.resize.toFrame)} app ${ms(r.resize.app)} | scroll ${ms(r.scroll.p95)} closed ${r.closed ? ms(r.closed.p95) : "-"}`
          : "",
        `| MiB ${r.ready} ${r.searching ?? ""}`,
      )
    } catch (error) {
      appendFileSync(
        out,
        JSON.stringify({ ...entry, error: String(error).slice(0, 200) }) + "\n",
      )
      console.log(round, label, "FAILED", String(error).slice(0, 160))
    }
  }
server.close()

declare global {
  interface Window {
    __chatBench: {
      matches: number[]
      log: { at: number; shown?: number; row?: number }[]
      timings: Record<string, number>
      resize(width: number): Promise<Record<string, number>>
      truth(index: number): {
        x: number
        y: number
        width: number
        height: number
        isInView: boolean
        offCenter: number
      } | null
    }
  }
}
