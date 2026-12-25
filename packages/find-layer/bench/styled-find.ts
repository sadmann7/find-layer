// Drives Chromium's find bar over bench/fixtures/styled.html and checks, from
// pixels, that each step highlights the app's own word and that every other
// match in view is highlighted too.
// Usage: node bench/styled-find.ts <page params> <query:steps>...
import { join } from "node:path"
import { PNG } from "pngjs"
import { capture, launch, serve, sleep, x } from "./lib.ts"

const [params, ...queries] = process.argv.slice(2)
const { server, base } = await serve()
const { browser, page, version } = await launch("chromium", {
  extraArgs: process.env.DPR
    ? [`--force-device-scale-factor=${process.env.DPR}`]
    : [],
})
page.on("pageerror", (e) => console.log("pageerror", e.stack))
await page.goto(`${base}styled.html?marks=1&${params}`)
await page.waitForFunction(() => window.b?.ready)
await sleep(700)
const label = process.env.LABEL ?? "find"

interface Box {
  row: number
  cell: number
  at: number
  left: number
  right: number
  top: number
  bottom: number
}

// Where the app draws each match in view.
const wordsInView = (query: string) =>
  page.evaluate((query) => {
    const { drawn, rows, scroller, layer } = window.b
    const view = scroller.getBoundingClientRect()
    const context = document.createElement("canvas").getContext("2d")!
    const out: Box[] = []
    for (const [i, line] of [...drawn].toSorted(([a], [b]) => a - b)) {
      const box = line.getBoundingClientRect()
      if (box.top < view.top || box.bottom > view.bottom) continue
      for (const [c, text] of rows[i].entries())
        for (
          let at = text.toLowerCase().indexOf(query);
          at >= 0;
          at = text.toLowerCase().indexOf(query, at + query.length)
        ) {
          const own = line.children[c]?.querySelector("fl-text")
          if (!own) continue
          // The `font` shorthand is empty with tabular numbers.
          const style = getComputedStyle(own)
          context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
          const rect = own.getBoundingClientRect()
          const left = rect.left + context.measureText(text.slice(0, at)).width
          const width = context.measureText(
            text.slice(at, at + query.length),
          ).width
          out.push({
            row: i,
            cell: c,
            at,
            left,
            right: left + width,
            top: box.top,
            bottom: box.bottom,
          })
        }
    }
    void layer
    return out
  }, query)

const isCurrent = (r: number, g: number, b: number) =>
  r > 200 && g < 60 && b > 200
const isOther = (r: number, g: number, b: number) =>
  r < 60 && g > 200 && b > 200

function paintIn(
  png: PNG,
  box: Box,
  test: typeof isCurrent,
  scale: number,
): [number, number, number] {
  let left = Infinity
  let right = -Infinity
  let n = 0
  const from = Math.max(0, Math.floor((box.left - 30) * scale))
  const to = Math.min(png.width, Math.ceil((box.right + 30) * scale))
  for (let y = Math.ceil(box.top * scale); y < box.bottom * scale - 1; y++)
    for (let px = from; px < to; px++) {
      const i = (y * png.width + px) * 4
      if (!test(png.data[i], png.data[i + 1], png.data[i + 2])) continue
      left = Math.min(left, px / scale)
      right = Math.max(right, (px + 1) / scale)
      n++
    }
  return [n, left, right]
}

let failures = 0
for (const spec of queries) {
  const [query, steps = "5"] = spec.split(":")
  const matches = await page.evaluate((query) => {
    const out: [number, number][] = []
    for (const [i, row] of window.b.rows.entries())
      for (const text of row)
        for (
          let at = text.toLowerCase().indexOf(query);
          at >= 0;
          at = text.toLowerCase().indexOf(query, at + query.length)
        )
          out.push([i, out.length])
    return out.map(([row]) => row)
  }, query)
  x("key:Escape", "sleep:200")
  await page.evaluate(() => {
    getSelection()!.removeAllRanges()
    window.b.scroller.scrollTop = 0
  })
  await sleep(300)
  x("move:300,980", "key:ctrl+f", "sleep:300", "key:ctrl+a", "type:" + query)
  const keys = [
    "",
    ...Array<string>(+steps).fill("key:Return"),
    ...Array<string>(+steps + 2).fill("key:shift+Return"),
    "key:Return",
    "key:Return",
    "key:Return",
  ]
  let at = 0
  const report = {
    query,
    total: matches.length,
    steps: 0,
    current: 0,
    others: 0,
    othersSeen: 0,
    worst: 0,
    bad: [] as string[],
  }
  for (const key of keys) {
    if (key) x(key)
    if (key === "key:Return") at = (at + 1) % matches.length
    if (key === "key:shift+Return")
      at = (at - 1 + matches.length) % matches.length
    await sleep(key ? 500 : 1500)
    const row = matches[at]
    const nth = at - matches.indexOf(row)
    const shot = await page.screenshot()
    const png = PNG.sync.read(shot)
    const words = await wordsInView(query)
    const scale = png.width / (await page.evaluate(() => innerWidth))
    const here = words.filter((w) => w.row === row)[nth]
    report.steps++
    const [n, left, right] = here
      ? paintIn(png, here, isCurrent, scale)
      : [0, 0, 0]
    const off = here
      ? Math.min(Math.abs(left - here.left), Math.abs(right - here.right))
      : NaN
    if (n > 10 && off <= 1.5) report.current++
    else
      report.bad.push(
        `${key || "typed"} row ${row} pixels ${n} off ${off.toFixed(1)}`,
      )
    if (n) report.worst = Math.max(report.worst, off)
    for (const word of words) {
      if (word === here) continue
      report.others++
      const [n, left, right] = paintIn(png, word, isOther, scale)
      const off = Math.min(
        Math.abs(left - word.left),
        Math.abs(right - word.right),
      )
      if (n > 10 && off < 30) report.othersSeen++
    }
    if (report.steps < 3 || report.steps === +steps + 3)
      capture(
        join(
          import.meta.dirname,
          `tmp/${label}-${query.replace(/\W/g, "_")}-${report.steps}.png`,
        ),
      )
  }
  if (report.bad.length) failures++
  console.log(version, label, JSON.stringify(report))
}
await browser.close()
server.close()
process.exitCode = failures ? 1 : 0
