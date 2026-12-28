// Checks that native Find highlights a match where the app draws its text, in
// grids with columns past the right edge and with pinned columns.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node test/find/wide-grid.ts <chromium|firefox> [case,...].
import { join, resolve } from "node:path"
import { mkdirSync } from "node:fs"
import { PNG } from "pngjs"
import { capture, launch, serve, sleep, x } from "../../bench/lib.ts"

interface Grid {
  scroller: HTMLElement
  layer?: import("find-layer").TextLayer
  resize(id: string, width: number): void
  move(id: string, to: number): void
  show(row: number, word: string, fraction?: number): void
  boxOf(
    row: number,
    word: string,
  ): { left: number; right: number; top: number } | undefined
}
type GridWindow = Window & { grid: Grid }

const [name = "chromium", only] = process.argv.slice(2)
const root = resolve(import.meta.dirname, "../..")
const out = join(root, "results/wide-grid")
mkdirSync(out, { recursive: true })

const CASES: Record<string, string> = {
  wide: "",
  "wide-rtl": "dir=rtl",
  narrow: "narrow",
  "narrow-rtl": "narrow&dir=rtl",
  "narrow-ariahidden": "narrow&ariahidden",
  "narrow-app-text": "narrow&text=app",
  "narrow-app-text-rtl": "narrow&text=app&dir=rtl",
  "log-app-text": "narrow&log&text=app",
  "pinned-app-text": "pinned&text=app",
  "pinned-app-text-rtl": "pinned&text=app&dir=rtl",
  "pinned-narrow-app-text": "pinned&narrow&text=app",
  "pinned-top-app-text": "pinned&top&text=app",
}

const { server, base } = await serve(root)
const { browser, page, version } = await launch(name)
let failures = 0
page.on("pageerror", (error) => {
  failures++
  console.log("pageerror", error.message)
})

const isHighlight = (r: number, g: number, b: number) =>
  name === "firefox"
    ? r < 90 && g > 190 && b > 90 && b < 150
    : r > 240 && g > 135 && g < 165 && b > 30 && b < 75

async function highlight() {
  const png = PNG.sync.read(
    await page.screenshot({ clip: { x: 0, y: 0, width: 900, height: 545 } }),
  )
  let [left, right, top] = [Infinity, 0, Infinity]
  for (let i = 0; i < png.data.length; i += 4) {
    if (!isHighlight(png.data[i], png.data[i + 1], png.data[i + 2])) continue
    const column = (i / 4) % png.width
    left = Math.min(left, column)
    right = Math.max(right, column + 1)
    top = Math.min(top, Math.floor(i / 4 / png.width))
  }
  return right ? { left, right, top } : undefined
}

async function check(label: string, row: number, word: string) {
  let isPass = false
  let detail = ""
  for (let tries = 0; tries < 6 && !isPass; tries++) {
    await sleep(200)
    const box = await highlight()
    const text = await page.evaluate(
      ([row, word]) => (window as unknown as GridWindow).grid.boxOf(row, word),
      [row, word] as const,
    )
    isPass =
      !!box &&
      !!text &&
      Math.abs(box.left - text.left) < 3 &&
      Math.abs(box.right - text.right) < 3 &&
      box.top >= text.top &&
      box.top < text.top + 32
    detail = JSON.stringify({ highlight: box, text })
  }
  if (!isPass) failures++
  capture(join(out, `${name}-${label.replace(/\W+/g, "-")}.png`))
  console.log(isPass ? "PASS" : "FAIL", label, isPass ? "" : detail)
}

async function open(params: string, word: string, isPasted = false) {
  x("key:Escape", "sleep:200")
  await page.goto(`${base}test/find/wide-grid.html?${params}`)
  await page.waitForSelector("html[data-ready]")
  if (isPasted)
    await page.evaluate((word) => {
      const field = document.createElement("textarea")
      field.style.cssText = "position:fixed;top:600px"
      field.value = word
      document.body.append(field)
      field.select()
      document.execCommand("copy")
      field.remove()
    }, word)
  await sleep(300)
  x("move:1240,880", "key:ctrl+f", "sleep:200", "key:ctrl+a")
  x(isPasted ? "key:ctrl+v" : `type:${word}`)
  await sleep(700)
}

const show = (row: number, word: string, fraction?: number) =>
  page.evaluate(
    ([row, word, fraction]) =>
      (window as unknown as GridWindow).grid.show(row, word, fraction),
    [row, word, fraction] as const,
  )

async function paste() {
  await page.keyboard.press("Control+C")
  await page.evaluate(() => {
    const field = document.createElement("textarea")
    field.style.cssText = "position:fixed;top:600px"
    document.body.append(field)
    field.focus({ preventScroll: true })
  })
  await page.keyboard.press("Control+V")
  return page.evaluate(() => {
    const field = document.querySelector("textarea")!
    field.remove()
    return field.value
  })
}

async function checkSelection(label: string, params: string) {
  x("key:Escape", "sleep:200")
  await page.goto(`${base}test/find/wide-grid.html?${params}`)
  await page.waitForSelector("html[data-ready]")
  const isLog = params.includes("log")
  const from = isLog ? ([300, "quince"] as const) : ([301, "Region 4"] as const)
  const to = isLog ? from : ([302, "Van 2"] as const)
  await page.evaluate(async (row) => {
    const { scroller } = (window as unknown as GridWindow).grid
    scroller.scrollTop = row * 32 - 200
    await new Promise((resolve) => setTimeout(resolve, 300))
  }, from[0])
  await show(from[0], from[1])
  await sleep(400)
  const boxes = await page.evaluate(
    (points) =>
      points.map(([row, word]) =>
        (window as unknown as GridWindow).grid.boxOf(row, word),
      ),
    [from, to],
  )
  const [first, last] = boxes.map((box) => box!)
  const clip = {
    x: last.left,
    y: last.top + 6,
    width: last.right - last.left,
    height: 20,
  }
  const before = PNG.sync.read(await page.screenshot({ clip }))
  await page.mouse.move(first.left + 1, first.top + 16)
  await page.mouse.down()
  await page.mouse.move(last.right - 1, last.top + 16, { steps: 8 })
  await page.mouse.up()
  await sleep(200)
  const after = PNG.sync.read(await page.screenshot({ clip }))
  let tinted = 0
  for (let i = 0; i < after.data.length; i += 4)
    if (before.data[i] - after.data[i] > 20) tinted++
  const share = tinted / (after.data.length / 4)
  const text = await paste()
  const expected = await page.evaluate((isLog) => {
    const rowOf = (row: number) =>
      Array.from(
        document.querySelectorAll<HTMLElement>(`[data-row="${row}"] .cell`),
        (el) => el.dataset.value!,
      )
    return isLog
      ? "quince"
      : [rowOf(301).slice(-2), rowOf(302)]
          .map((cells) => cells.join("\t"))
          .join("\n")
  }, isLog)
  const isPass = share > 0.5 && text === expected
  if (!isPass) failures++
  capture(join(out, `${name}-${label.replace(/\W+/g, "-")}.png`))
  console.log(
    isPass ? "PASS" : "FAIL",
    label,
    isPass ? "" : JSON.stringify({ share, text, expected }),
  )
}

for (const id of only?.split(",") ?? Object.keys(CASES)) {
  const params = CASES[id]
  // Find can stop with a match under a pinned column, as on a plain page.
  const isPinned = params.includes("pinned")
  if (!isPinned) {
    // Typing letter by letter searches again after the row is in view.
    await open(`${params}&at=25`, "quince", true)
    await check(`${id}: a match just below the view`, 25, "quince")
  }
  await open(params, "quince")
  if (isPinned) await show(300, "quince")
  await check(`${id}: a match past the edge`, 300, "quince")
  x("key:Return")
  await sleep(500)
  if (isPinned) await show(1300, "quince")
  await check(`${id}: the next match`, 1300, "quince")
  const selects = params.includes("text=app")
  if (params.includes("log")) {
    await checkSelection(`${id}: a selection past the edge`, params)
    continue
  }

  await page.evaluate(() =>
    (window as unknown as GridWindow).grid.resize("customer", 300),
  )
  await sleep(200)
  await show(1300, "quince")
  await check(`${id}: a column resized`, 1300, "quince")
  if (selects) await checkSelection(`${id}: a selection past the edge`, params)

  await open(params, "quince")
  await page.evaluate(() =>
    (window as unknown as GridWindow).grid.move("region", 1),
  )
  x("key:Escape", "sleep:200", "key:ctrl+f", "sleep:200", "key:Return")
  await sleep(500)
  const row = await page.evaluate(() => {
    const { scrollTop } = (window as unknown as GridWindow).grid.scroller
    return Math.floor(scrollTop / 32000) * 1000 + 300
  })
  if (isPinned) await show(row, "quince")
  await check(`${id}: a column moved`, row, "quince")

  if (!isPinned) continue
  for (const word of ["plum", "papaya"]) {
    await open(params, word)
    for (const fraction of [0, 0.5, 1]) {
      await show(300, word, fraction)
      await check(`${id}: pinned ${word} at ${fraction}`, 300, word)
    }
  }
}

console.log(`${name} ${version}: ${failures} failed`)
await browser.close()
server.close()
process.exitCode = failures ? 1 : 0
