// Runs the test page's scenarios against the browser's real find bar.
//
// Playwright's keyboard goes to the page, not to the browser's UI, so keys
// are sent through the X server (XTEST), as a person's keyboard would. After
// every key the whole screen is captured, find bar included. Chrome doesn't
// put its current match in the selection, so in Chrome the harness also finds
// the match by its ::search-text:current color in a screenshot of the list.
//
// Usage: DISPLAY=:93 node test/find/run.ts <chromium|firefox> [rows] [scenario,...|all] [list] [extra=params].
import { serve, launch, x, capture, sleep, stackBars } from "../../bench/lib.ts"
import { PNG } from "pngjs"
import fs from "node:fs"
import path from "node:path"

const here = import.meta.dirname
const root = path.resolve(here, "../..")
const [
  browserName = "chromium",
  rowsArg = "100000",
  onlyArg,
  list = "own",
  extra = "",
] = process.argv.slice(2)
const only = onlyArg && onlyArg !== "all" ? onlyArg : undefined
const N = +rowsArg
const outDir = path.join(
  root,
  "results/find",
  `${browserName}-${N}` +
    (list === "own" ? "" : `-${list}`) +
    (extra ? "-" + extra.replace(/[=&]/g, "-") : "") +
    (process.env.JUMP_DELAY ? "-delay" : ""),
)
fs.mkdirSync(outDir, { recursive: true })

const { server, base } = await serve(path.join(root, "site"))
const { browser, page, version } = await launch(browserName)
page.on("pageerror", (e) => console.log("pageerror:", e.message))
const isChrome = browserName === "chromium"

const Q = {
  cellstart:
    "inv-" +
    String(Math.floor(N * 0.6101))
      .padStart(7, "0")
      .slice(0, 6),
  order: "mango" + "trio",
  drawn: "kiwi" + "fruit",
  deep: "zebra" + "crossing",
  edges: "papaya" + "edge",
  many: "ty" + "rell",
}
type Step = [string[], number]
const open = (q: string, wait = 2500): Step => [
  ["key:ctrl+f", "sleep:400", "type:" + q],
  wait,
]
const stepWait = N >= 1000000 ? 5000 : 1500
const next = (wait = stepWait): Step => [["key:Return"], wait]
const prev = (wait = stepWait): Step => [["key:shift+Return"], wait]
const firstWait = N >= 1000000 ? 15000 : 3500

const SCRIPTS: Record<string, Step[]> = {
  order: [open(Q.order, firstWait), next(), next(), next(), prev(), prev()],
  drawn: [open(Q.drawn, firstWait), next(), next()],
  edges: [open(Q.edges, firstWait), next(), prev()],
  mutate: [open(Q.order, firstWait + 2500), next(3500), next(), next()],
  scrollaway: [open(Q.order, firstWait + 2500), next(), next()],
  cellstart: [open(Q.cellstart, firstWait), next(), next(), prev()],
  many: [open(Q.many, firstWait + 1500), next(), next(), prev(), prev()],
  handoff: [open(Q.order, firstWait), next(), next()],
  deep: [],
}

function magentaRow(png: PNG, scrollTop: number, rowHeight: number) {
  const counts = new Map<number, number>()
  for (let y = 0; y < png.height; y++) {
    for (let xx = 0; xx < png.width; xx++) {
      const i = (y * png.width + xx) * 4
      if (png.data[i] > 220 && png.data[i + 1] < 50 && png.data[i + 2] > 220) {
        const row = Math.floor((y + scrollTop) / rowHeight)
        counts.set(row, (counts.get(row) || 0) + 1)
      }
    }
  }
  let best: number | undefined
  for (const [row, n] of counts)
    if (n > 20 && (!best || n > counts.get(best)!)) best = row
  return best
}

async function pixelMatch() {
  const info = await page.evaluate(() => {
    const s = window.__test.scroller
    const r = s.getBoundingClientRect()
    return {
      x: r.left + s.clientLeft,
      y: r.top + s.clientTop,
      w: s.clientWidth,
      h: s.clientHeight,
      scrollTop: s.scrollTop,
      row: window.__test.ROW,
    }
  })
  const buf = await page.screenshot({
    clip: { x: info.x, y: info.y, width: info.w, height: info.h },
  })
  return magentaRow(PNG.sync.read(buf), info.scrollTop, info.row)
}

async function waitIdle(ms = 8000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const s = await page.evaluate(() => window.__test.state())
    if (!s.pending) return s
    await sleep(200)
  }
}

type TestPage = Window["__test"]
type PageState = ReturnType<TestPage["state"]>
interface Result {
  steps: {
    keys?: string[]
    at?: number
    expected: number
    reached?: number
    via?: string
    inView?: boolean
    pixel?: number
    shot?: string
  }[]
  verdict?: PageState["verdict"] | "error"
  error?: string
  layout?: string[]
  reveals?: TestPage["events"]
  obs?: PageState["obs"]
  jumpDelay?: number
  jumps?: PageState["jumps"]
  baselineJumps?: PageState["baselineJumps"]
}
const results = {
  browser: browserName,
  version,
  rows: N,
  list,
  extra,
  date: new Date().toISOString(),
  scenarios: {} as Record<string, Result>,
  platform: undefined as TestPage["platform"] | undefined,
  report: "",
}
const names = only ? only.split(",") : Object.keys(SCRIPTS)

for (const id of names) {
  const entry: Result = { steps: [] }
  results.scenarios[id] = entry
  try {
    await page.goto("about:blank")
    const hash = id === "deep" ? `#:~:text=${Q.deep}` : ""
    await page.goto(
      `${base}index.html?n=${N}&scenario=${id}${list === "own" ? "" : "&list=" + list}${extra ? "&" + extra : ""}${hash}`,
    )
    await page.waitForSelector('html[data-ready="1"]', { timeout: 300000 })
    await sleep(id === "deep" ? 4000 : 800)
    // Xvfb has no window manager, so keys go to the window under the pointer.
    x("move:1240,880")
    const shots: string[] = []
    const script = SCRIPTS[id]
    for (let i = 0; i < script.length; i++) {
      const [keys, wait] = script[i]
      const at = Number(x("stamp", ...keys))
      await sleep(wait)
      await waitIdle()
      let state = await page.evaluate(() => window.__test.state())
      let pixel: number | undefined
      if (isChrome) {
        for (let tries = 0; tries < 6 && pixel === undefined; tries++) {
          pixel = await pixelMatch()
          if (pixel === undefined) await sleep(250)
        }
        if (state.obs.length < i + 1) {
          await page.evaluate(
            ([row, at]) => window.__test.observe(row, "pixel", at),
            [pixel, i] as const,
          )
          state = await page.evaluate(() => window.__test.state())
        }
      }
      const shot = capture(path.join(outDir, `${id}-${i}.png`))
      shots.push(shot)
      const o = state.obs[i]
      entry.steps.push({
        keys,
        at,
        expected: state.expected[i],
        reached: o?.row,
        via: o?.via,
        inView: o?.inView,
        pixel,
        shot: path.basename(shot),
      })
      console.log(
        `${browserName} ${id} step ${i + 1}: expected ${state.expected[i]} reached ${o?.row} (${o?.via ?? "-"}${o && !o.inView ? ", off screen" : ""})${pixel !== undefined ? " pixel " + pixel : ""}`,
      )
    }
    if (id === "deep") {
      shots.push(capture(path.join(outDir, `${id}-0.png`)))
      const s = await page.evaluate(() => window.__test.state())
      entry.steps.push({
        expected: s.expected[0],
        reached: s.obs[0]?.row,
        via: s.obs[0]?.via,
        inView: s.obs[0]?.inView,
      })
    }
    if (id === "many") {
      // JUMP_DELAY waits after the last step, so find's own background work
      // can settle before the jumps are timed.
      if (process.env.JUMP_DELAY) await sleep(+process.env.JUMP_DELAY)
      entry.jumpDelay = +(process.env.JUMP_DELAY || 0)
      entry.jumps = await page.evaluate(() => window.__test.jumpTest())
    }
    await page.evaluate(() => window.__test.finish())
    const final = await page.evaluate(() => window.__test.state())
    entry.verdict = final.verdict ?? "error"
    if (list === "shadow" || list === "lit") {
      const { layout, reveals } = await page.evaluate(() => {
        const { layer, events } = window.__test
        const group = layer.element.querySelector(".fl-group:not(.fl-ruler)")
        return {
          layout: [
            getComputedStyle(layer.element).position,
            getComputedStyle(group!).whiteSpace,
          ],
          reveals: events.filter((e) => e.kind === "beforematch"),
        }
      })
      entry.layout = layout
      entry.reveals = reveals
      if (layout[0] !== "absolute" || layout[1] !== "pre")
        entry.verdict = "fail"
      if (!entry.reveals.some((e) => e.hidden === "until-found"))
        entry.verdict = "fail"
      if (isChrome && entry.steps.some((s) => s.keys && s.pixel !== s.expected))
        entry.verdict = "fail"
      console.log(
        browserName,
        id,
        "layout:",
        layout.join(" "),
        "beforematch:",
        reveals.length,
      )
    }
    entry.obs = final.obs
    entry.baselineJumps = final.baselineJumps
    if (shots.length)
      stackBars(browserName, shots, path.join(outDir, `${id}-bars.png`))
    console.log(
      `${browserName} ${id}: ${entry.verdict.toUpperCase()}${entry.jumps ? " jumps " + entry.jumps.jumps.join(",") + " ms (before search " + final.baselineJumps?.jumps.join(",") + ")" : ""}`,
    )
  } catch (error) {
    entry.verdict = "error"
    entry.error = String(error)
    console.log(`${browserName} ${id}: ERROR ${error}`)
  }
  x("key:Escape")
  await sleep(300)
}

results.platform = await page.evaluate(() => window.__test.platform)
results.report = await page.evaluate(() => window.__test.report())
// A partial rerun keeps the other scenarios from the last run in this folder.
const previousFile = path.join(outDir, "results.json")
if (fs.existsSync(previousFile)) {
  const previous = JSON.parse(fs.readFileSync(previousFile, "utf8"))
  if (previous.version === results.version)
    results.scenarios = { ...previous.scenarios, ...results.scenarios }
}
fs.writeFileSync(previousFile, JSON.stringify(results, null, 2))
await browser.close()
server.close()
const failed = Object.entries(results.scenarios).filter(
  ([k, s]) => names.includes(k) && s.verdict !== "pass",
)
console.log(
  `${browserName} ${version} at ${N} rows (${list} list${extra ? ", " + extra : ""}): ${names.length - failed.length}/${names.length} passed${failed.length ? "; not passed: " + failed.map(([k, s]) => k + "=" + s.verdict).join(", ") : ""}`,
)
process.exitCode = failed.length ? 1 : 0
