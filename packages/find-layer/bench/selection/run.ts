// Selects text in page.html with a real mouse and pastes what was copied.
// Usage: node bench/selection/run.ts <out.jsonl> <query,query,…> [action,…]
// BROWSERS picks engines, and SHOTS a folder for a screenshot of each selection.
import { chromium, firefox, webkit, type Page } from "playwright"
import { PNG } from "pngjs"
import fs from "node:fs"
import path from "node:path"
import { serve } from "../lib.ts"

const [out, queries, only] = process.argv.slice(2)
const engines = { chromium, firefox, webkit }
const names = (process.env.BROWSERS ?? "chromium,firefox").split(",")
const { server, base } = await serve(path.resolve(import.meta.dirname, "../.."))
fs.mkdirSync(path.dirname(out), { recursive: true })
const SENTINEL = "(clipboard unchanged)"
let lastCopy: Promise<unknown> = Promise.resolve()

type Point = [x: number, y: number]

const actions = {
  // From the first cell of row 2 past the end of row 4.
  drag: async (page: Page, at: Spot) => {
    await page.mouse.move(...at(2, "start"))
    await page.mouse.down()
    await page.mouse.move(...at(3, "word"), { steps: 6 })
    await page.mouse.move(...at(4, "end"), { steps: 6 })
    await page.mouse.up()
  },
  double: (page: Page, at: Spot) => page.mouse.dblclick(...at(3, "word")),
  triple: (page: Page, at: Spot) =>
    page.mouse.click(...at(3, "word"), { clickCount: 3 }),
  shift: async (page: Page, at: Spot) => {
    await page.mouse.click(...at(2, "start"))
    await page.waitForTimeout(600)
    await page.keyboard.down("Shift")
    await page.mouse.click(...at(4, "end"))
    await page.keyboard.up("Shift")
  },
  all: async (page: Page) => {
    await page.mouse.click(300, 15)
    await page.keyboard.press("ControlOrMeta+A")
  },
  // Holds the drag while the wheel moves the first rows out of the page.
  wheel: async (page: Page, at: Spot) => {
    await page.mouse.move(...at(2, "start"))
    await page.mouse.down()
    await page.mouse.move(...at(3, "word"), { steps: 6 })
    for (let i = 0; i < 6; i++) {
      await page.mouse.wheel(0, 150)
      await page.waitForTimeout(60)
    }
    await page.mouse.move(...at(4, "end"), { steps: 6 })
    await page.mouse.up()
  },
}
type Spot = (row: number, place: "start" | "word" | "end") => Point

function spots(isWrap: boolean, isGrid: boolean): Spot {
  // Past the header, and in from the edge of each cell.
  if (isGrid)
    return (row, place) => [
      { start: 24, word: 145, end: 470 }[place],
      30 + 48 + row * 30 + 15,
    ]
  const height = isWrap ? 60 : 30
  return (row, place) => [
    { start: 9, word: isWrap ? 30 : 130, end: isWrap ? 540 : 520 }[place],
    30 + row * height + 15,
  ]
}

const listArea = { x: 0, y: 30, width: 580, height: 300 }
const shot = async (page: Page) =>
  PNG.sync.read(await page.screenshot({ clip: listArea }))

function changed(a: PNG, b: PNG) {
  let count = 0
  for (let i = 0; i < a.data.length; i += 4)
    if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > 24)
      count++
  return count
}

for (const name of names) {
  const browser = await engines[name as keyof typeof engines].launch()
  const left = queries.split(",")
  // More at once would starve the timers the pages wait on.
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let query; (query = left.shift()); ) await runAll(query)
    }),
  )
  async function runAll(query: string) {
      const context = await browser.newContext({
        viewport: { width: 640, height: 480 },
      })
      const pad = await context.newPage()
      await pad.setContent("<textarea></textarea>")
      for (const [action, run] of Object.entries(actions)) {
        if (only && !only.split(",").includes(action)) continue
        const page = await context.newPage()
        const errors: string[] = []
        page.on("pageerror", (e) => errors.push(e.message))
        page.on("console", (m) => {
          if (/warning|error/.test(m.type()) && !m.text().includes("scroll-linked"))
            errors.push(m.text())
        })
        await page.goto(`${base}bench/selection/${query.includes("grid=") ? "grid" : "page"}.html?${query}`)
        await page.waitForFunction(() => window.ready, undefined, {
          timeout: 15000,
        })
        const before = await shot(page)
        await run(page, spots(query.includes("wrap"), query.includes("grid=")))
        await page.waitForTimeout(150)
        const after = await shot(page)
        const highlight = action === "wheel" ? -1 : changed(before, after)
        if (process.env.SHOTS) {
          fs.mkdirSync(process.env.SHOTS, { recursive: true })
          const file = `${name}-${query.replace(/\W+/g, "-")}-${action}.png`
          await page.screenshot({ path: path.join(process.env.SHOTS, file) })
        }
        const state = await page.evaluate(() => {
          const { log, range } = (
            window as unknown as {
              bench?: { log: string[]; range: () => number[] }
            }
          ).bench ?? { log: [], range: () => [-1, -1] }
          return {
            log,
            range: range(),
            selection: String(getSelection()).slice(0, 4000),
            focus: document.activeElement?.tagName,
            cells: document.querySelectorAll(
              "[data-slot=data-grid-cell][data-selected]",
            ).length,
            focused: document.activeElement?.getAttribute("role"),
            isEditing: !!document.querySelector(
              ".ag-cell-inline-editing,[data-slot=data-grid-cell][data-editing]",
            ),
          }
        })
        const pasted = await copyAndPaste(page, pad)
        const result = { name, query, action, highlight, ...state, pasted, errors }
        fs.appendFileSync(out, JSON.stringify(result) + "\n")
        await page.close()
      }
      await context.close()
  }
  await browser.close()
  console.log(name, "done")
}
server.close()

// Every page shares one clipboard, so copies take turns. A mark goes in first,
// from another page, and is still there when nothing was copied.
function copyAndPaste(page: Page, pad: Page): Promise<string> {
  const turn = lastCopy.then(async () => {
    await pad.fill("textarea", SENTINEL)
    await pad.press("textarea", "ControlOrMeta+A")
    await pad.press("textarea", "ControlOrMeta+C")
    await page.keyboard.press("ControlOrMeta+C")
    await page.waitForTimeout(80)
    await pad.fill("textarea", "")
    await pad.press("textarea", "ControlOrMeta+V")
    await pad.waitForTimeout(80)
    return pad.inputValue("textarea")
  })
  lastCopy = turn.catch(() => {})
  return turn
}
