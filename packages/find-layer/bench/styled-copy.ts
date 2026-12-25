// Compares looks, selections and copies on bench/fixtures/styled.html between
// layer builds, and looks against the same grid without find-layer.
// Usage: node bench/styled-copy.ts <chromium|firefox> <base lib> <lib> <page params>.
import { createHash } from "node:crypto"
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { chromium, firefox, type Page } from "playwright"
import { PNG } from "pngjs"
import { serve, sleep } from "./lib.ts"

const [name, baseLib, lib, params] = process.argv.slice(2)
const { server, base } = await serve()
const browser = await (name === "firefox" ? firefox : chromium).launch()
const dir = join(import.meta.dirname, "tmp/copy")
mkdirSync(dir, { recursive: true })

function differing(a: Buffer, b: Buffer) {
  const [one, two] = [PNG.sync.read(a), PNG.sync.read(b)]
  let n = 0
  for (let i = 0; i < one.data.length; i += 4)
    if (!one.data.subarray(i, i + 4).equals(two.data.subarray(i, i + 4))) n++
  return n
}

async function run(query: string) {
  const page: Page = await browser.newPage({
    viewport: { width: 1000, height: 820 },
  })
  page.on("pageerror", (e) => console.log("pageerror", query, e.stack))
  await page.goto(`${base}styled.html?${query}`)
  await page.waitForFunction(() => window.b?.ready)
  await page.evaluate(() => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<textarea style="position:fixed;left:0;top:0;width:10px;height:10px;opacity:0"></textarea>`,
    )
  })
  await sleep(500)
  const out: Record<string, string> = {}
  const shots: Record<string, Buffer> = {}
  const shoot = async (label: string) => {
    await sleep(250)
    shots[label] = await page.screenshot({
      clip: { x: 0, y: 0, width: 900, height: 800 },
    })
    writeFileSync(
      join(dir, `${name}-${/lib=([\w-]+)/.exec(query)?.[1]}-${label}.png`),
      shots[label],
    )
  }
  const copy = async (label: string) => {
    await shoot(label)
    await page.keyboard.press("Control+c")
    await sleep(100)
    const at = await page.evaluate(() => {
      const top = window.b.scroller.scrollTop
      const area = document.querySelector("textarea")!
      area.value = ""
      area.focus()
      return top
    })
    await page.keyboard.press("Control+v")
    await sleep(100)
    out[label] = await page.evaluate(() => {
      const area = document.querySelector("textarea")!
      const { value } = area
      area.value = ""
      area.blur()
      return value
    })
    await page.evaluate((top) => {
      getSelection()!.removeAllRanges()
      window.b.scroller.scrollTop = top
    }, at)
    await sleep(150)
  }
  const drag = async (x0: number, y0: number, x1: number, y1: number) => {
    await page.mouse.move(x0, y0)
    await page.mouse.down()
    await page.mouse.move((x0 + x1) / 2, (y0 + y1) / 2, { steps: 4 })
    await page.mouse.move(x1, y1, { steps: 4 })
    await page.mouse.up()
  }
  await shoot("top")
  if (query.includes("bare")) {
    await page.evaluate(() => (window.b.scroller.scrollTop = 61000))
    await shoot("scrolled")
    await page.close()
    return { out, shots }
  }
  await drag(200, 119, 290, 119)
  await copy("in-cell")
  await drag(200, 119, 830, 310)
  await copy("cells")
  await drag(830, 420, 60, 119)
  await copy("backwards")
  await page.mouse.dblclick(220, 157)
  await copy("word")
  await page.mouse.click(220, 157, { clickCount: 3 })
  await copy("row")
  await drag(200, 119, 200, 122)
  await page.mouse.click(200, 119)
  await page.evaluate(() => (window.b.scroller.scrollTop = 61000))
  await shoot("scrolled")
  await page.keyboard.down("Shift")
  await page.mouse.click(300, 500)
  await page.keyboard.up("Shift")
  await copy("shift-click")
  await page.keyboard.press("Control+a")
  await copy("all")
  await page.close()
  return { out, shots }
}

const [bare, one, two] = await Promise.all([
  run(`bare=1&lib=${lib}&${params}`),
  run(`lib=${baseLib}&${params}`),
  run(`lib=${lib}&${params}`),
])
const brief = (text: string) =>
  `${text.length} chars, ${text.split("\n").length} lines, ${createHash("sha256").update(text).digest("hex").slice(0, 8)}`
for (const label of Object.keys(one.shots)) {
  const [a, b] = [one.out[label], two.out[label]]
  const looks = [differing(one.shots[label], two.shots[label])]
  if (bare.shots[label])
    looks.push(differing(bare.shots[label], two.shots[label]))
  console.log(
    name,
    label.padEnd(12),
    a === undefined ? "" : a === b ? "same copy" : "COPY DIFFERS",
    a === undefined ? "" : brief(a),
    a === b
      ? ""
      : brief(b) + JSON.stringify([a.slice(0, 150), b.slice(0, 150)]),
    "| pixels off base, bare:",
    looks.join(", "),
  )
}
// oxlint-disable-next-line no-control-regex
const odd = Object.entries(two.out).filter(([, t]) => /[\x1f\x80-\x9f]/.test(t))
console.log(
  "copies with control characters:",
  odd.map(([k]) => k).join() || "none",
)
await browser.close()
server.close()
