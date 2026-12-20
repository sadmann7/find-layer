// How far each letter in the layer sits from the same letter in the app's own text.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node bench/wrapped/align.ts <chromium|firefox> <out.json>
// Browser zoom is the real one, set with Ctrl and the plus or minus key.
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { PNG } from "pngjs"
import { launch, serve, sleep, x } from "../lib.ts"

interface Off {
  maxX: number
  maxY: number
  off: number
  total: number
  rowsOff: number
  differ: number
}
declare global {
  interface Window {
    mount(
      name: string,
      mode: string,
      font?: string,
      options?: { place?: string },
    ): Promise<void>
    setWidth(width: number, options?: { measure?: boolean }): void
    compare(): Off
    show(which: "on" | "off"): void
    remeasure(): void
    loadLate(): Promise<void>
    caseNames: string[]
  }
}

const [name = "chromium", out = "align.json"] = process.argv.slice(2)
const { server, base } = await serve(join(import.meta.dirname, ".."))
const { browser, page, version } = await launch(name)
page.on("pageerror", (error) => console.error(error))
const open = async () => {
  await page.goto(`${base}wrapped/align.html`)
  await page.waitForFunction(() => document.documentElement.dataset.ready)
}
await open()
const widths = Array.from({ length: 28 }, (_, i) => 210 + i * 26.7)
const results: unknown[] = []

async function sweep(
  text: string,
  mode: string,
  font = "",
  some = widths,
): Promise<Off> {
  return page.evaluate(
    async ([text, mode, font, some]) => {
      await window.mount(text, mode, font)
      const worst = {
        maxX: 0,
        maxY: 0,
        off: 0,
        total: 0,
        rowsOff: 0,
        differ: 0,
      }
      for (const width of some) {
        window.setWidth(width)
        const r = window.compare()
        worst.maxX = Math.max(worst.maxX, r.maxX)
        worst.maxY = Math.max(worst.maxY, r.maxY)
        worst.off += r.off
        worst.total += r.total
        worst.rowsOff += r.rowsOff
        worst.differ += r.differ
      }
      return worst
    },
    [text, mode, font, some] as const,
  )
}

const note = (entry: Record<string, unknown>) => {
  results.push(entry)
  console.log(JSON.stringify(entry))
}

async function pixels() {
  const shot = async (which: "on" | "off") => {
    await page.evaluate((which) => window.show(which), which)
    return PNG.sync.read(await page.locator("#scroller").screenshot())
  }
  await page.addStyleTag({
    content:
      ".bubble{background:none!important}#scroller{background:#fff!important}",
  })
  const a = await shot("on")
  const b = await shot("off")
  let differ = 0
  let ink = 0
  for (let i = 0; i < a.data.length; i += 4) {
    if (a.data[i] < 128) ink++
    if (
      Math.abs(a.data[i] - b.data[i]) +
        Math.abs(a.data[i + 1] - b.data[i + 1]) +
        Math.abs(a.data[i + 2] - b.data[i + 2]) >
      24
    )
      differ++
  }
  return { differ, ink }
}

for (const text of await page.evaluate(() => window.caseNames))
  for (const mode of ["nodes", "plain", "text", "today", "today-tuned"])
    note({ part: "cases", text, mode, ...(await sweep(text, mode)) })

for (const font of [
  "Liberation Serif",
  "Liberation Mono",
  "FreeSans",
  "Loma",
  "WenQuanYi Zen Hei",
  "cursive",
])
  note({ part: "fonts", font, ...(await sweep("plain", "nodes", font)) })

for (const place of ["transform", "top", "round"])
  for (const text of [
    "plain",
    "app draws bold, code and links",
    "right to left",
  ]) {
    await page.evaluate(
      ([text, place]) =>
        window
          .mount(text, "nodes", "", { place })
          .then(() => window.setWidth(533.3)),
      [text, place],
    )
    note({ part: "pixels", place, text, ...(await pixels()) })
  }

await open()
const late = await page.evaluate(async () => {
  await window.mount("late font", "nodes")
  window.setWidth(480)
  const before = window.compare()
  await window.loadLate()
  const loaded = window.compare()
  window.remeasure()
  return { before, loaded, measured: window.compare() }
})
for (const [when, r] of Object.entries(late))
  note({ part: "late font", when, ...r })

const steps = [
  "ctrl+minus",
  "ctrl+minus",
  "ctrl+0",
  "ctrl+equal",
  "ctrl+equal",
  "ctrl+equal",
  "ctrl+equal",
  "ctrl+equal",
]
for (const key of steps) {
  x("move:300,420", `key:${key}`)
  await sleep(700)
  const ratio = await page.evaluate(() => devicePixelRatio)
  for (const text of ["plain", "app draws bold, code and links", "emoji"])
    note({
      part: "zoom",
      ratio,
      text,
      ...(await sweep(text, "nodes", "", widths.slice(0, 14))),
    })
  for (const place of ["transform", "top"]) {
    await page.evaluate(
      (place) =>
        window
          .mount("plain", "nodes", "", { place })
          .then(() => window.setWidth(433.3)),
      place,
    )
    note({ part: "zoom pixels", ratio, place, ...(await pixels()) })
  }
}
writeFileSync(out, JSON.stringify({ name, version, widths, results }, null, 1))
await browser.close()
server.close()
