// Times a list with a match in every row: a search typed over an older one, then
// far jumps, scrolling, Next and Previous while the matches are open. Compares
// fixtures/lib-base with fixtures/lib.
//
// Usage: node bench/dense.ts <out.jsonl> <rounds> <chromium|firefox> <rows> [page params].
import { appendFileSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { launch, rssOfTree, serve, sleep, x } from "./lib.ts"

const [
  out = "results/dense.jsonl",
  rounds = "4",
  name = "chromium",
  rowsArg = "100000",
  params = "ariahidden=1",
] = process.argv.slice(2)
mkdirSync(dirname(out), { recursive: true })
const rows = +rowsArg
const { server, base } = await serve()
const digits = String(Math.floor(rows * 0.6101))
  .padStart(7, "0")
  .slice(0, 6)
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

async function open(lib: string) {
  const it = await launch(name)
  const path = join(import.meta.dirname, "fixtures", lib, "find-layer.js")
  await it.page.route("**/lib/find-layer.js", (r) => r.fulfill({ path }))
  it.page.on("pageerror", (e) => console.log("pageerror", e.message))
  await it.page.goto(`${base}layer.html?n=${rows}&row=16&${params}`)
  await it.page.waitForFunction(() => document.documentElement.dataset.ready)
  await sleep(400)
  return it
}

// Rows whose id starts with the typed digits: the first is digits + "0".
const target = +digits.padEnd(7, "0")

async function retype(lib: string) {
  const { browser, page } = await open(lib)
  try {
    process.env.XK_DELAY_MS = "0"
    x("move:300,420", "key:ctrl+f", "sleep:300", "type:mangotrio")
    await sleep(rows >= 1e6 ? 14000 : 2500)
    x("key:Escape", "sleep:300")
    await page.evaluate(() => {
      document.getElementById("scroller")!.scrollTop = 0
      window.__probe.clear()
      window.getSelection()!.removeAllRanges()
    })
    await sleep(500)
    process.env.XK_DELAY_MS = "30"
    x("key:ctrl+f", "sleep:400")
    const seen = page.waitForFunction(
      (i) => {
        const s = document.getElementById("scroller")!.getBoundingClientRect()
        const r = window.__page.rowEl?.(i)?.getBoundingClientRect()
        return r && r.top >= s.top && r.bottom <= s.bottom && Date.now()
      },
      target,
      { timeout: 60000, polling: "raf" },
    )
    seen.catch(() => {})
    const at = Date.now()
    x("type:inv-" + digits, "stamp")
    const ms = Number(await (await seen).jsonValue()) - at
    await sleep(1500)
    const row = await page.evaluate(() => {
      const s = document.getElementById("scroller")!
      return Math.round((s.scrollTop + s.clientHeight / 2) / 16)
    })
    return { retype: ms, row }
  } finally {
    await browser.close()
  }
}

async function dense(lib: string) {
  const { browser, page } = await open(lib)
  try {
    process.env.XK_DELAY_MS = "0"
    x("move:300,420", "key:ctrl+f", "sleep:300")
    // All at once, so the count for "inv-" is the one that stays open.
    x("type:inv-")
    await sleep(9000)
    const jumps = await page.evaluate(async () => {
      const s = document.getElementById("scroller")!
      const frame = () =>
        new Promise((r) => requestAnimationFrame(() => setTimeout(r)))
      const jump = []
      const settle = []
      for (const f of [0.25, 0.75, 0.5, 0.9, 0.1]) {
        const t = performance.now()
        s.scrollTop = s.scrollHeight * f
        await frame()
        await frame()
        jump.push(Math.round(performance.now() - t))
        let last = performance.now()
        let quick = 0
        while (quick < 5) {
          await new Promise((r) => setTimeout(r, 30))
          await frame()
          const n = performance.now()
          quick = n - last < 80 ? quick + 1 : 0
          last = n
        }
        settle.push(Math.round(performance.now() - t))
      }
      const wheel: number[] = []
      s.scrollTop = s.scrollHeight * 0.3
      await new Promise((r) => setTimeout(r, 1500))
      let prev = performance.now()
      const end = prev + 2500
      while (performance.now() < end) {
        s.scrollTop += 80
        await new Promise((r) => requestAnimationFrame(r))
        const n = performance.now()
        wheel.push(n - prev)
        prev = n
      }
      wheel.sort((a, b) => a - b)
      const text = document.createElement("p")
      const list = document.getElementById("deco")!
      let t = performance.now()
      for (let i = 0; i < 10; i++) list.append(text.cloneNode())
      for (let i = 0; i < 10; i++) list.lastChild!.remove()
      t = performance.now() - t
      return {
        jump,
        settle,
        wheel: Math.round(wheel[wheel.length >> 1]),
        wheel95: Math.round(wheel[Math.floor(wheel.length * 0.95)]),
        frames: wheel.length,
        appRow: +(t / 20).toFixed(2),
      }
    })
    // Next and Previous each reach a row near the one before.
    await page.evaluate(() => window.__probe.clear())
    const step = async (key: string) => {
      const p = page.evaluate(
        () =>
          new Promise<number>((r) => {
            const s = document.getElementById("scroller")!
            s.addEventListener(
              "scroll",
              () =>
                requestAnimationFrame(() => setTimeout(() => r(Date.now()))),
              { once: true },
            )
            setTimeout(() => r(-1), 20000)
          }),
      )
      await sleep(50)
      const at = Number(x(key, "stamp")) - 20
      const t = await p
      await sleep(700)
      return t < 0 ? -1 : t - at
    }
    const next = [await step("key:Return")]
    // The first Previous can stay in view, and the second wraps to the last row.
    x("key:shift+Return")
    await sleep(700)
    const prev = [await step("key:shift+Return")]
    return { ...jumps, next: next[0], prev: prev[0], mib: contentMiB() }
  } finally {
    await browser.close()
  }
}

for (let round = 1; round <= +rounds; round++)
  for (const lib of round % 2 ? ["lib-base", "lib"] : ["lib", "lib-base"])
    for (const run of [retype, dense]) {
      const result = {
        round,
        name,
        rows,
        lib,
        part: run.name,
        ...(await run(lib)),
      }
      appendFileSync(out, JSON.stringify(result) + "\n")
      console.log(JSON.stringify(result))
    }
server.close()
