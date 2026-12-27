// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node test/find/changed-rows.ts <chromium|firefox>.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { build } from "esbuild"
import { PNG } from "pngjs"
import { capture, launch, serve, sleep, x } from "../../bench/lib.ts"
import type { Row } from "./changed-rows.tsx"

const [name = "chromium"] = process.argv.slice(2)
const root = resolve(import.meta.dirname, "../..")
const out = join(root, "results/changed-rows")
mkdirSync(out, { recursive: true })
writeFileSync(
  join(out, "index.html"),
  '<!doctype html><meta charset="utf-8"><body style="margin:0;font:16px/1 sans-serif"><div id="root"></div><script type="module" src="app.js"></script>',
)
await build({
  entryPoints: [join(import.meta.dirname, "changed-rows.tsx")],
  outfile: join(out, "app.js"),
  bundle: true,
  format: "esm",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
})

const TERM = "marigold"
const isFirefox = name === "firefox"
const { server, base } = await serve(root)
const { browser, page, version } = await launch(name)
page.on("pageerror", (error) => check(error.message, false))

let failures = 0
function check(what: string, isPass: boolean, detail: unknown = "") {
  if (!isPass) failures++
  console.log(isPass ? "PASS" : "FAIL", what, isPass ? "" : detail)
}

const isHighlight = (r: number, g: number, b: number) =>
  isFirefox
    ? g > 190 && g - r > 70 && g - b > 50 && r < 140
    : r > 240 && g > 130 && g < 165 && b < 80

async function readMatchedRowId(shot: string) {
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
      ).filter(({ top, bottom }) => top >= 0 && bottom <= 600),
    }
  })
  const file = capture(join(out, `${name}-${shot}.png`))
  const { width, data } = PNG.sync.read(readFileSync(file))
  const [left, top] = origin.map(Math.round)
  for (const box of boxes) {
    let pixels = 0
    for (let y = Math.round(box.top); y < box.bottom; y++)
      for (let column = 0; column < 600; column++) {
        const at = 4 * (width * (y + top) + column + left)
        if (isHighlight(data[at], data[at + 1], data[at + 2])) pixels++
      }
    if (pixels > 200) return box.id
  }
}

async function search(term: string) {
  x("key:ctrl+f", "sleep:200", "key:ctrl+a", `type:${term}`)
  await sleep(500)
}

async function next(shot: string) {
  x("key:Return")
  await sleep(350)
  return readMatchedRowId(shot)
}

const changes: Record<string, (rows: Row[]) => Row[]> = {
  filter: (rows) => rows.filter(({ id }) => id % 2 === 0),
  sort: (rows) => rows.toReversed(),
  append: (rows) => [
    ...rows,
    ...Array.from({ length: 5 }, (_, i) => ({
      id: rows.length + i,
      text: `Order ${rows.length + i} marigold`,
    })),
  ],
  "edit a row": (rows) =>
    rows.with(8, { ...rows[8], text: "Order 8 marigold" }),
  "delete a row": (rows) => rows.toSpliced(3, 1),
  "delete two rows": (rows) => rows.toSpliced(900, 1).toSpliced(3, 1),
}
const repeatedChanges: typeof changes = {
  "insert a repeated row": (rows) => [
    { id: rows.length, text: "Order plain" },
    ...rows,
  ],
  "delete a repeated row": (rows) => rows.slice(1),
  "insert a match among repeated rows": (rows) =>
    rows.toSpliced(3000, 0, { id: rows.length, text: "Order marigold" }),
  "delete a match among repeated rows": (rows) => rows.toSpliced(5406, 1),
  "drop a repeated row and add one": (rows) => [
    ...rows.slice(1),
    { id: rows.length, text: "Order plain" },
  ],
}
const KEEPS_PLACE = new Set([
  ...Object.keys(repeatedChanges),
  "append",
  "edit a row",
  "delete a row",
  "delete two rows",
])

async function change(apply: (rows: Row[]) => Row[]) {
  const all = await page.evaluate(() => window.rows)
  const rows = apply(all)
  await page.evaluate((rows) => window.showRows(rows), rows)
  await sleep(1500)
  return rows
}

async function checkMatches(label: string, rows: Row[], from?: number) {
  const expected = rows
    .filter(({ text }) => text.includes(TERM))
    .map(({ id }) => id)
  const found: (number | undefined)[] = []
  for (let i = 0; i < expected.length; i++)
    found.push(await next(`${label.replace(/\W+/g, "-")}-${i}`))
  const start =
    expected.indexOf(from ?? found[0]!) + (from === undefined ? 0 : 1)
  const wanted = expected.map((_, i) => expected[(start + i) % expected.length])
  check(label, `${found}` === `${wanted}`, { found, wanted })
}

let original: Row[] = []
async function load(query = "") {
  x("key:Escape")
  await page.goto(`${base}results/changed-rows/index.html${query}`)
  await page.locator(".fl-layer").waitFor({ state: "attached" })
  await sleep(300)
  original = await page.evaluate(() => window.rows)
}

await load()
await page.bringToFront()
x("click:300,500")
await sleep(1000)

for (const [label, apply] of Object.entries({
  ...changes,
  ...repeatedChanges,
})) {
  const isRepeated = label in repeatedChanges
  const query = isRepeated ? "?repeated" : ""
  const start = isRepeated ? 407 : 7
  await load(query)
  await search(TERM)
  const at = await readMatchedRowId(`${label}-before`)
  check(`${label}: the search starts at row ${start}`, at === start, at)
  let rows = await change(apply)
  if (KEEPS_PLACE.has(label)) {
    const kept = await readMatchedRowId(`${label}-kept`)
    check(`${label}: the match stays highlighted`, kept === start, kept)
  }
  await checkMatches(
    `${label}, Find open`,
    rows,
    KEEPS_PLACE.has(label) ? start : undefined,
  )
  if (label === "filter") {
    const all = await page.evaluate(() => window.rows.length)
    check("filter: the app has half its rows", all === 10_000, all)
    rows = await change(() => original)
    await checkMatches("clear the filter, Find open", rows)
  }

  await load(query)
  rows = await change(apply)
  await search(TERM)
  await checkMatches(`${label}, Find closed`, rows)
  if (label === "filter") {
    x("key:Escape")
    rows = await change(() => original)
    await search(TERM)
    await checkMatches("clear the filter, Find closed", rows)
  }
}

await load()
await search(TERM)
for (let i = 0; i < 5; i++) await change((rows) => [...rows])
check(
  "renders without a change keep the match",
  (await readMatchedRowId("same")) === 7,
)

console.log(`${name} ${version}: ${failures} failed`)
await browser.close()
server.close()
process.exit(failures ? 1 : 0)
