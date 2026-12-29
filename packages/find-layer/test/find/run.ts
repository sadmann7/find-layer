// Runs the test page's scenarios against the browser's real find bar.
//
// Playwright's keyboard goes to the page, not to the browser's UI, so keys
// are sent through the X server (XTEST), as a person's keyboard would. After
// every key the whole screen is captured, find bar included, and the harness
// checks the match highlight's pixels in a screenshot of the list.
//
// Usage: DISPLAY=:93 node test/find/run.ts <chromium|firefox> [rows] [scenario,...|all] [list] [extra=params].
import { serve, launch, x, capture, sleep, stackBars } from "../../bench/lib.ts"
import { scenarios } from "./scenarios.ts"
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

const { server, base } = await serve(path.join(root, "test/page"))
const { browser, page, version } = await launch(browserName)
page.on("pageerror", (e) => console.log("pageerror:", e.message))
const isChrome = browserName === "chromium"

const { Q, scripts: SCRIPTS } = scenarios(N)

type TestPage = Window["__test"]
type HighlightKind =
  | "chrome-find"
  | "chrome-deep"
  | "firefox-find"
  | "firefox-deep"

function isHighlightPixel(
  r: number,
  g: number,
  b: number,
  kind: HighlightKind,
) {
  if (kind === "chrome-find") return r > 220 && g < 50 && b > 220
  if (kind === "chrome-deep")
    return r > 215 && r < 248 && g > 195 && g < 225 && b > 238 && b - g > 25
  if (kind === "firefox-find") return r < 90 && g > 190 && b > 90 && b < 150
  return r > 225 && g > 185 && g < 225 && b < 115 && r - b > 120
}

function highlightRow(
  png: PNG,
  boxes: ReturnType<TestPage["rowsInView"]>,
  kind: HighlightKind,
) {
  const counts = new Map<number, number>()
  for (let y = 0; y < png.height; y++) {
    const row = boxes.find((box) => y >= box.top && y < box.bottom)?.row
    if (row === undefined) continue
    for (let xx = 0; xx < png.width; xx++) {
      const i = (y * png.width + xx) * 4
      if (
        isHighlightPixel(png.data[i], png.data[i + 1], png.data[i + 2], kind)
      ) {
        counts.set(row, (counts.get(row) || 0) + 1)
      }
    }
  }
  let best: number | undefined
  for (const [row, n] of counts)
    if (n > 200 && (best === undefined || n > counts.get(best)!)) best = row
  return best
}

// mutate inserts a new row 0 after step 2 and scrollaway scrolls offscreen
// after step 1, both before this harness screenshots the step. After a filter or
// a hidden column, Chromium draws the match again at the next Enter.
function expectedPixel(id: string, step: number, expected: number) {
  if (id === "mutate" && step === 1) return expected + 1
  if (id === "scrollaway" && step === 0) return undefined
  if ((id === "filter" || id === "hide") && step === 1) return "any"
  return expected
}

async function pixelMatch(kind: HighlightKind) {
  const info = await page.evaluate(() => {
    const s = window.__test.scroller
    const r = s.getBoundingClientRect()
    return {
      x: r.left + s.clientLeft,
      y: r.top + s.clientTop,
      w: s.clientWidth,
      h: s.clientHeight,
      boxes: window.__test.rowsInView(),
    }
  })
  const buf = await page.screenshot({
    clip: { x: info.x, y: info.y, width: info.w, height: info.h },
  })
  return highlightRow(PNG.sync.read(buf), info.boxes, kind)
}

async function waitIdle(ms = 8000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const s = await page.evaluate(() => window.__test.state())
    if (!s.pending) return s
    await sleep(200)
  }
}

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
      const kind: HighlightKind = isChrome ? "chrome-find" : "firefox-find"
      const wantPixel = expectedPixel(id, i, state.expected[i])
      const maxTries = typeof wantPixel === "number" ? 6 : 1
      for (let tries = 0; tries < maxTries && pixel === undefined; tries++) {
        pixel = await pixelMatch(kind)
        if (pixel === undefined && tries + 1 < maxTries) await sleep(250)
      }
      if (isChrome && state.obs.length < i + 1) {
        await page.evaluate(
          ([row, at]) => window.__test.observe(row, "pixel", at),
          [pixel, i] as const,
        )
        state = await page.evaluate(() => window.__test.state())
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
        `${browserName} ${id} step ${i + 1}: expected ${state.expected[i]} reached ${o?.row} (${o?.via ?? "-"}${o && !o.inView ? ", off screen" : ""}) pixel ${pixel ?? "none"}`,
      )
    }
    if (id === "deep") {
      const deepKind: HighlightKind = isChrome ? "chrome-deep" : "firefox-deep"
      let pixel: number | undefined
      for (let tries = 0; tries < 6 && pixel === undefined; tries++) {
        pixel = await pixelMatch(deepKind)
        if (pixel === undefined) await sleep(250)
      }
      shots.push(capture(path.join(outDir, `${id}-0.png`)))
      const s = await page.evaluate(() => window.__test.state())
      entry.steps.push({
        expected: s.expected[0],
        reached: s.obs[0]?.row,
        via: s.obs[0]?.via,
        inView: s.obs[0]?.inView,
        pixel,
      })
      console.log(
        `${browserName} ${id} step 1: expected ${s.expected[0]} reached ${s.obs[0]?.row} (${s.obs[0]?.via ?? "-"}${s.obs[0] && !s.obs[0].inView ? ", off screen" : ""}) pixel ${pixel ?? "none"}`,
      )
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
    for (let i = 0; i < entry.steps.length; i++) {
      const st = entry.steps[i]
      const want = expectedPixel(id, i, st.expected)
      if (want !== "any" && st.pixel !== want) entry.verdict = "fail"
    }
    if (list === "shadow" || list === "lit") {
      const { layout, reveals } = await page.evaluate(() => {
        const { layer, events } = window.__test
        let group = layer.element.querySelector(".fl-group:not(.fl-ruler)")
        group = group?.shadowRoot?.querySelector(".fl-group") ?? group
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
      if (!entry.reveals.some((e) => e.hidden === "until-found" || e.inRoot))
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
