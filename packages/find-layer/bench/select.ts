// Times selecting text with the real find bar open on a common word, on
// fixtures/lib-base and lib, and checks what gets copied.
// Usage: node bench/select.ts <out.jsonl> <rounds> <chromium|firefox> <queries> <flows> [page params].
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { capture, launch, serve, sleep, x } from "./lib.ts"

const [
  out = "results/select.jsonl",
  rounds = "3",
  name = "chromium",
  queries = "Acme,inv-",
  flows = "drag,up,keys,all",
  params = "ariahidden=1&selectable",
] = process.argv.slice(2)
mkdirSync(dirname(out), { recursive: true })
const { LIBS = "lib-base,lib", SHOTS, TRACE, ROWS = "100000" } = process.env
const rows = +ROWS
const { server, base } = await serve()

async function run(lib: string, query: string, flow: string) {
  const { browser, context, page, version } = await launch(name)
  try {
    if (name === "chromium")
      await context.grantPermissions(["clipboard-read", "clipboard-write"])
    await page.route("**/lib/*.js", (route) =>
      route.fulfill({
        path: join(
          import.meta.dirname,
          "fixtures",
          lib,
          new URL(route.request().url()).pathname.split("/").at(-1)!,
        ),
      }),
    )
    page.on("pageerror", (e) => console.log("pageerror", e.message))
    await page.goto(`${base}layer.html?n=${rows}&row=16&${params}`)
    await page.waitForFunction(() => document.documentElement.dataset.ready)
    await sleep(400)
    process.env.XK_DELAY_MS = "0"
    if (query !== "-") {
      x("move:300,420", "key:ctrl+f", "sleep:300", "type:" + query)
      await sleep(rows > 5e4 ? 8000 : 3000)
    }
    const { left, top, bottom } = await page.evaluate((flow) => {
      const scroller = document.getElementById("scroller")!
      if (flow === "up") scroller.scrollTop = 16 * 2000
      const chrome = outerHeight - innerHeight
      const box = scroller.getBoundingClientRect()
      return {
        left: Math.round(box.left + 24),
        top: Math.round(box.top + chrome),
        bottom: Math.round(box.bottom + chrome),
      }
    }, flow)
    await sleep(2500)
    await page.evaluate(() => {
      const gaps: number[] = []
      let last = performance.now()
      const tick = () => {
        const now = performance.now()
        gaps.push(now - last)
        last = now
        if (window.__gaps === gaps) requestAnimationFrame(tick)
      }
      window.__gaps = gaps
      requestAnimationFrame(tick)
    })
    if (TRACE)
      await browser.startTracing(page, {
        categories: [
          "blink",
          "devtools.timeline",
          "disabled-by-default-devtools.timeline",
          "toplevel",
          "v8",
          "disabled-by-default-v8.cpu_profiler",
        ],
      })
    if (flow === "drag" || flow === "up") {
      const [from, to, away] =
        flow === "drag"
          ? [top + 40, bottom - 40, bottom + 120]
          : [bottom - 40, top + 40, top - 120]
      const steps = Array.from(
        { length: 12 },
        (_, i) =>
          `move:${left + i * 20},${Math.round(from + ((to - from) * i) / 11)}`,
      )
      x(`move:${left},${from}`, "down", ...steps, `move:${left + 200},${away}`)
      await sleep(5000)
      x("up")
    } else if (flow === "scroll") {
      await page.evaluate(async () => {
        const scroller = document.getElementById("scroller")!
        for (let i = 0; i < 300; i++) {
          scroller.scrollTop += 30
          await new Promise(requestAnimationFrame)
        }
      })
    } else if (flow === "keys") {
      x(`move:${left},${top + 200}`, "down", `move:${left + 90},${top + 200}`)
      x("up", "sleep:300", "hold:shift+Down,150")
    } else {
      x(`click:${left},${top + 200}`, "sleep:300", "key:ctrl+a")
      await sleep(1500)
    }
    await sleep(1200)
    if (TRACE) writeFileSync(TRACE, await browser.stopTracing())
    const gaps = await page.evaluate(() => {
      return window.__gaps.splice(0).map(Math.round)
    })
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true })
      capture(join(SHOTS, `${name}-${query}-${flow}-${lib}.png`))
    }
    let copy: object = {}
    if (name === "chromium") {
      x("key:ctrl+c", "sleep:2500")
      const copyGaps = await page.evaluate(() => window.__gaps.splice(0))
      copy = await page.evaluate(async () => {
        const text = await navigator.clipboard.readText()
        const all = window.__page.rows!
          .map((row) => [row.id, row.customer, row.note].join("\t"))
          .join("\n")
        const start = text.indexOf("INV-")
        const body = text.slice(Math.max(0, start)).trimEnd()
        return {
          lines: text.split("\n").length,
          isExact:
            text.length > 10 &&
            (all.includes(text) || (start > 0 && all.includes(body))),
          head: text.slice(0, 20),
        }
      })
      copy = { ...copy, copyPause: Math.round(Math.max(...copyGaps)) }
    }
    const pauses = gaps.toSorted((a, b) => b - a)
    return {
      version,
      worst: pauses[0],
      over100: pauses.filter((ms) => ms > 100).length,
      top: pauses.slice(0, 6),
      frames: gaps.length,
      median: pauses[pauses.length >> 1],
      grids: await page.evaluate(
        () => document.querySelectorAll(".fl-grid").length,
      ),
      ...copy,
    }
  } finally {
    await browser.close()
  }
}

for (let round = 1; round <= +rounds; round++)
  for (const query of queries.split(","))
    for (const flow of flows.split(","))
      for (const lib of round % 2
        ? LIBS.split(",")
        : LIBS.split(",").toReversed()) {
        const result = { round, name, query, flow, lib }
        const line = JSON.stringify({
          ...result,
          ...(await run(lib, query, flow)),
        })
        appendFileSync(out, line + "\n")
        console.log(line)
      }
server.close()

declare global {
  interface Window {
    __gaps: number[]
  }
}
