// Scrolls tall.html the way a person would and checks every frame.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node bench/limits/feel.ts <chromium|firefox> <out dir> [query]
import { execFileSync, spawn } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { PNG } from "pngjs"
import { launch, serve, sleep, x } from "../lib.ts"

const [
  name = "chromium",
  dir = "results/limits/feel",
  query = "n=1000000&row=40",
] = process.argv.slice(2)
mkdirSync(dir, { recursive: true })
const { server, base } = await serve(join(import.meta.dirname, ".."))
const { browser, page, version } = await launch(name)
page.on("pageerror", (e) => console.log("pageerror", e.message))
await page.goto(`${base}limits/tall.html?${query}`)
await page.waitForFunction(() => document.documentElement.dataset.ready, null, {
  timeout: 120000,
})
await sleep(1000)
const pointer = (...a: string[]) =>
  execFileSync("python3", [
    join(import.meta.dirname, "pointer.py"),
    process.env.DISPLAY!,
    ...a,
  ])
type Frame = {
  t: number
  top: number
  shift: number
  row: number
  y: number | null
}
const results: Record<string, unknown> = { version, query }

const box = await page.evaluate(() => {
  const r = document.getElementById("scroller")!.getBoundingClientRect()
  return {
    left: r.left + (window.screenX || 0),
    top: r.top,
    right: r.right,
    bottom: r.bottom,
    chrome: window.outerHeight - window.innerHeight,
  }
})
// Firefox counts window borders in outerHeight; its bars sit above the page.
const py = (v: number) => Math.round(v + box.chrome)

async function measure(label: string, act: () => unknown, settle = 900) {
  await page.evaluate(() => void window.__tall.record(true))
  const film = spawn("ffmpeg", [
    "-loglevel",
    "error",
    "-y",
    "-f",
    "x11grab",
    "-framerate",
    "30",
    "-video_size",
    "1400x1000",
    "-i",
    process.env.DISPLAY!,
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-crf",
    "26",
    join(dir, `${name}-${label}.mp4`),
  ])
  await sleep(300)
  await act()
  await sleep(settle)
  film.kill("SIGINT")
  await new Promise((r) => film.on("exit", r))
  const frames = (await page.evaluate(() =>
    window.__tall.record(false),
  )) as Frame[]
  let back = 0
  let resyncs = 0
  let torn = 0
  const offsets = frames.map((f) => f.top + f.shift)
  const way = Math.sign(offsets.at(-1)! - offsets[0])
  for (let i = 1; i < frames.length; i++) {
    const step = offsets[i] - offsets[i - 1]
    if (step * way < -1) back++
    if (frames[i].shift !== frames[i - 1].shift) resyncs++
    if (frames[i].y === null) torn++
  }
  const gaps = frames
    .slice(1)
    .map((f, i) => f.t - frames[i].t)
    .sort((a, b) => a - b)
  const r = {
    from: Math.round(offsets[0]),
    to: Math.round(offsets.at(-1)!),
    shiftChanges: resyncs,
    backwards: back,
    missingRows: torn,
    frames: frames.length,
    p95: Math.round(gaps[Math.floor(gaps.length * 0.95)]),
    longest: Math.round(gaps.at(-1) ?? 0),
  }
  results[label] = r
  console.log(label.padEnd(16), JSON.stringify(r))
  return frames
}
const go = async (y: number) => {
  await page.evaluate((v) => window.__tall.layer.scrollToOffset(v), y)
  await sleep(600)
}
const total = await page.evaluate(() => window.__tall.N * window.__tall.ROW)
pointer("move:400," + py(box.top + 300))

await measure("wheel-start", () => pointer("wheel:40:40"))
// Keeps going up from just below the one-to-one stretch, without a rest.
await go(total * 0.004)
await measure("wheel-to-top", () => pointer("wheel:-700:10"), 1200)
await go(total * 0.4)
await measure("wheel-middle", () => pointer("wheel:60:25", "wheel:-60:25"))
await measure("wheel-long", () => pointer("wheel:600:12"), 1500)

// Nothing on screen may change when the scroll position is put back at rest.
await go(total * 0.6)
pointer("wheel:30:10")
await sleep(160)
const shots: Buffer[] = []
const states: unknown[] = []
for (let i = 0; i < 2; i++) {
  shots.push(
    await page.screenshot({
      clip: { x: box.left, y: box.top, width: 800, height: 590 },
    }),
  )
  states.push(
    await page.evaluate(() => [
      window.__tall.scroller.scrollTop,
      window.__tall.layer.shift,
    ]),
  )
  await sleep(900)
}
const [a, b] = shots.map((s) => PNG.sync.read(s))
let differ = 0
for (let i = 0; i < a.data.length; i += 4)
  if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1]) differ++
results.rest = { states, differ }
console.log("rest", JSON.stringify(results.rest))

await page.evaluate(() => window.__tall.scroller.focus())
for (const [label, keys] of [
  ["page-down", "Next"],
  ["arrow-down", "Down"],
  ["end", "End"],
  ["home", "Home"],
]) {
  await go(label === "home" ? total * 0.5 : total * 0.3)
  await page.evaluate(() => window.__tall.scroller.focus())
  await measure(
    label,
    () =>
      x(
        ...Array.from(
          { length: label.length > 4 ? 6 : 1 },
          () => "key:" + keys,
        ),
      ),
    1500,
  )
}

// The thumb at the top, then dragged by its middle to the bottom and back.
await go(0)
const bar = box.right - 8
await measure("drag-down", () =>
  pointer(`drag:${bar},${py(box.top + 24)}:${bar},${py(box.bottom + 40)}:2500`),
)
await measure("drag-slow", () =>
  pointer(
    `drag:${bar},${py(box.bottom - 24)}:${bar},${py(box.bottom - 44)}:2000`,
  ),
)

await go(total * 0.5)
const thumb = await page.evaluate(
  () => window.__tall.scroller.scrollTop / window.__tall.scroller.scrollHeight,
)
// Chrome draws arrow buttons and an 18 px thumb here; Firefox draws neither buttons nor so short a thumb.
const middle =
  name === "firefox"
    ? box.top + thumb * (box.bottom - box.top - 20) + 10
    : box.top + 15 + thumb * (box.bottom - box.top - 48) + 9
await measure("track-click", () =>
  pointer(
    `drag:${bar},${py(box.bottom - 60)}:${bar},${py(box.bottom - 60)}:50`,
  ),
)
await go(total * 0.5)
await measure("drag-middle", () =>
  pointer(`drag:${bar},${py(middle)}:${bar},${py(middle + 30)}:2000`),
)
await go(0)
await measure("find", () =>
  x(
    "key:ctrl+f",
    "sleep:400",
    "type:mangotrio",
    "sleep:6000",
    "key:Return",
    "sleep:1500",
    "key:Return",
    "sleep:1500",
    "key:shift+Return",
    "sleep:1000",
  ),
)
results.findEnd = await page.evaluate(() => window.__tall.row(0).middle)
x("key:Escape", "sleep:300")
await go(0)
x(..."12345".split("").map(() => "key:ctrl+equal"), "sleep:800")
results.zoom = await page.evaluate(() => devicePixelRatio)
await measure("find-zoomed", () =>
  x(
    "key:ctrl+f",
    "sleep:400",
    "type:mangotrio",
    "sleep:6000",
    "key:Return",
    "sleep:2000",
  ),
)
results.findZoomedEnd = await page.evaluate(() => window.__tall.row(0).middle)
results.expected = await page.evaluate(() =>
  [0.305, 0.61, 0.915].map((f) => Math.floor(window.__tall.N * f)),
)
console.log(
  "find",
  results.findEnd,
  "zoom",
  results.zoom,
  results.findZoomedEnd,
  "expected",
  results.expected,
)
writeFileSync(join(dir, `${name}.json`), JSON.stringify(results, null, 2))
await browser.close()
server.close()
