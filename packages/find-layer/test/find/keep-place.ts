// Whether Find keeps its place when columns or a filter change under it.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node test/find/keep-place.ts <chromium|firefox> <place|select|verify|time|memory> [n] [kind:mode,...] [op:column,...] [extra=params].
import { mkdirSync, readFileSync, copyFileSync, appendFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { build } from "esbuild"
import { PNG } from "pngjs"
import { capture, launch, rssOfTree, serve, sleep, x } from "../../bench/lib.ts"

const [
  name = "chromium",
  task = "place",
  count = "5000",
  kinds = "plain:-,layer:reset,layer:view,layer:all",
  ops = "hide:0,hide:1,hide:2,move:0,move:1,move-first-last:0,filter:0,clear:0",
  extra = "",
] = process.argv.slice(2)
const n = Number(count)
const reps = Number(process.env.REPS ?? 5)
const isFindOpen = !process.env.FIND_CLOSED
const root = resolve(import.meta.dirname, "../..")
const out = join(root, "results/keep-place", `${name}-${process.pid}`)
const log = join(root, `results/keep-place/${task}-${name}.jsonl`)
mkdirSync(out, { recursive: true })
copyFileSync(
  join(import.meta.dirname, "keep-place.html"),
  join(out, "index.html"),
)
await build({
  entryPoints: [join(import.meta.dirname, "keep-place-page.ts")],
  outfile: join(out, "app.js"),
  bundle: true,
  format: "esm",
  define: { "process.env.NODE_ENV": '"production"' },
})

const { server, base } = await serve(out)
const { browser, page, version } = await launch(name)
page.on("pageerror", (error) => console.log("ERROR", error.message))

const isHighlight = (r: number, g: number, b: number) =>
  name === "firefox"
    ? g > 190 && g - r > 70 && g - b > 50 && r < 140
    : r > 240 && g > 130 && g < 165 && b < 80

async function highlighted(shot: string) {
  const { origin, boxes } = await page.evaluate(() => {
    const { mozInnerScreenX, mozInnerScreenY } = window as unknown as {
      mozInnerScreenX?: number
      mozInnerScreenY?: number
    }
    return {
      origin: [
        mozInnerScreenX ?? screenX,
        mozInnerScreenY ?? screenY + outerHeight - innerHeight,
      ],
      boxes: Array.from(
        document.querySelectorAll<HTMLElement>("[data-id]"),
        (el) => {
          const { top, bottom } = el.getBoundingClientRect()
          return { id: Number(el.dataset.id), top, bottom }
        },
      ).filter(({ top, bottom }) => bottom > 8 && top < 552),
    }
  })
  const file = capture(join(out, `${shot}.png`))
  const { width, data } = PNG.sync.read(readFileSync(file))
  const [left, top] = origin.map(Math.round)
  let best = { id: undefined as number | undefined, pixels: 60 }
  for (const { id, top: from, bottom } of boxes) {
    let pixels = 0
    for (let y = Math.max(0, Math.round(from)); y < Math.min(560, bottom); y++)
      for (let column = 0; column < 620; column++) {
        const at = 4 * (width * (y + top) + column + left)
        if (isHighlight(data[at], data[at + 1], data[at + 2])) pixels++
      }
    if (pixels > best.pixels) best = { id, pixels }
  }
  return best.id
}

async function settledHighlight(shot: string) {
  for (let tries = 0; tries < 4; tries++) {
    await sleep(200)
    const id = await highlighted(shot)
    if (id !== undefined) return id
  }
}

const cdp =
  name === "chromium" && task === "memory"
    ? await page.context().newCDPSession(page)
    : undefined

async function memory() {
  await cdp?.send("HeapProfiler.collectGarbage")
  await sleep(300)
  const nodes = (await cdp?.send("Memory.getDOMCounters"))?.nodes
  const mb = rssOfTree(process.pid)
    .filter(({ cmd }) => /--type=renderer|-isForBrowser|contentproc/.test(cmd))
    .map(({ rssKB }) => rssKB / 1024)
  return { nodes, mb: Math.round(Math.max(...mb)) }
}

const change = (op: string, known?: number) =>
  page.evaluate(([op, known]) => window.keep.op(op, known), [
    op,
    known,
  ] as const)

let isWarm = false
async function load(kind: string, mode: string, column: string, op: string) {
  await page.goto(
    `${base}index.html?kind=${kind}&mode=${mode}&n=${n}&column=${column}&${extra}`,
  )
  await page.waitForSelector("html[data-ready]")
  if (!isWarm) {
    x("click:800,700")
    await sleep(800)
  }
  isWarm = true
  if (op === "clear" || op === "clear-thin")
    await change(op === "clear" ? "filter" : "thin")
}

async function search() {
  const start = await page.evaluate(() => {
    const at = window.keep.ids().length >> 1
    const index = window.keep.indexOf(at) - 1
    window.keep.startAt(index)
    return index
  })
  await sleep(150)
  x("key:ctrl+f", "sleep:250", "key:ctrl+a", "type:marigold")
  await sleep(500 + n / 50)
  x("key:Return")
  return start
}

function record(row: Record<string, unknown>) {
  const line = JSON.stringify(row)
  console.log(line)
  appendFileSync(log, line + "\n")
}

for (const opAndColumn of ops.split(","))
  for (const kindAndMode of kinds.split(",")) {
    const [op, column = "0"] = opAndColumn.split(":")
    const [kind, mode] = kindAndMode.split(":")
    const run = op === "clear-thin" ? "clear" : op
    const shot = `${kind}-${mode}-${op}-${column}`
    const info = { name, n, kind, mode, op, column, extra }
    await load(kind, mode, column, op)
    if (task === "place") {
      await search()
      const at = await settledHighlight(`${shot}-at`)
      const before = await page.evaluate(() => window.keep.ids())
      await change(run, at)
      await sleep(400)
      const isInView = await page.evaluate(
        (id) => window.keep.isInView(id!),
        at,
      )
      if (!isInView && process.env.FOLLOW)
        await page.evaluate((id) => window.keep.scrollTo(id!), at)
      const kept = await settledHighlight(`${shot}-kept`)
      const ids = await page.evaluate(() => window.keep.ids())
      x("key:Return")
      await sleep(300)
      const first = await settledHighlight(`${shot}-next`)
      x("key:Return")
      await sleep(300)
      const second = await settledHighlight(`${shot}-second`)
      x("key:Escape")
      await sleep(300)
      const { id: ended } = await page.evaluate(() => window.keep.selected())
      const place = ids.indexOf(at!)
      const want = [1, 2].map((k) => ids[(place + k) % ids.length])
      const got = [first, ended ?? second]
      const says =
        got[0] === want[0] || (got[0] === undefined && got[1] === want[1])
          ? "next"
          : got[0] === at || got[1] === want[0]
            ? "same again"
            : got[0] === ids[0] || got[1] === ids[1]
              ? "first"
              : "elsewhere"
      record({
        ...info,
        says,
        highlight:
          kept === at
            ? "kept"
            : isInView || process.env.FOLLOW
              ? "gone"
              : "out of view",
        at,
        kept,
        first,
        second,
        ended,
        want,
        nth: before.indexOf(at!),
      })
    } else if (task === "select") {
      await page.evaluate(() => window.keep.selectWord(window.keep.indexOf(20)))
      const from = await page.evaluate(() => window.keep.selected())
      await change(run)
      await sleep(200)
      const to = await page.evaluate(() => window.keep.selected())
      record({
        ...info,
        survives: from.id === to.id && from.text === to.text,
        from,
        to,
      })
    } else if (task === "time") {
      const samples: { js: number; freeze: number }[] = []
      for (let k = 0; k < reps; k++) {
        if (k) await load(kind, mode, column, op)
        await page.evaluate(() =>
          window.keep.startAt(window.keep.indexOf(20) - 1),
        )
        if (isFindOpen) {
          x("key:ctrl+f", "sleep:150", "key:ctrl+a", "type:marigold")
          await sleep(400 + n / 50)
          x("key:Return")
          await sleep(300)
        }
        samples.push(
          await page.evaluate(([op, wait]) => window.keep.timed(op, wait), [
            run,
            500 + n / 50,
          ] as const),
        )
        if (isFindOpen) x("key:Escape")
      }
      const median = (key: "js" | "freeze") => {
        const sorted = samples
          .map((sample) => sample[key])
          .toSorted((a, b) => a - b)
        return Number(sorted[reps >> 1].toFixed(1))
      }
      record({
        ...info,
        find: isFindOpen,
        js: median("js"),
        freeze: median("freeze"),
        worst: +Math.max(...samples.map(({ freeze }) => freeze)).toFixed(1),
      })
    } else if (task === "memory") {
      await page.evaluate(() =>
        window.keep.startAt(window.keep.indexOf(20) - 1),
      )
      x("key:ctrl+f", "sleep:150", "key:ctrl+a", "type:marigold")
      await sleep(400 + n / 50)
      x("key:Return")
      await sleep(500)
      const before = await memory()
      await change(run)
      x("key:Return")
      await sleep(1500 + n / 50)
      record({ ...info, before, after: await memory() })
      x("key:Escape")
    } else if (task === "verify") {
      await page.evaluate(() => window.keep.startAt(window.keep.indexOf(20)))
      await change(run)
      await sleep(300)
      const wrong = await page.evaluate(() => window.keep.verify())
      record({ ...info, wrong: wrong.length, some: wrong.slice(0, 4) })
    }
  }
console.log(name, version)
await browser.close()
server.close()
process.exit()
