// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node test/find/measured-rows.ts <chromium|firefox>.
import { mkdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { build } from "esbuild"
import { PNG } from "pngjs"
import { capture, launch, serve, sleep, x } from "../../bench/lib.ts"
import type { Row } from "./measured-rows.tsx"

const [name = "chromium"] = process.argv.slice(2)
const root = resolve(import.meta.dirname, "../..")
const out = join(root, "results/measured-rows")
mkdirSync(out, { recursive: true })
await build({
  entryPoints: [join(import.meta.dirname, "measured-rows.tsx")],
  outfile: join(root, "test/page/lib/measured-rows.js"),
  bundle: true,
  format: "esm",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
})

const isFirefox = name === "firefox"
const { server, base } = await serve(root)
const { browser, page, version } = await launch(name)

let failures = 0
function check(what: string, isPass: boolean, detail: unknown = "") {
  if (!isPass) failures++
  console.log(isPass ? "PASS" : "FAIL", what, isPass ? "" : detail)
}
page.on("pageerror", (error) => check(error.message, false))

const isHighlight = (r: number, g: number, b: number) =>
  isFirefox
    ? g > 190 && g - r > 70 && g - b > 50 && r < 140
    : r > 240 && g > 130 && g < 165 && b < 80

async function readMatch(shot: string) {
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
      ),
    }
  })
  const file = capture(join(out, `${name}-${shot.replace(/\W+/g, "-")}.png`))
  const { width, data } = PNG.sync.read(readFileSync(file))
  const [left, top] = origin.map(Math.round)
  const lines = []
  for (let y = 0; y < 600; y++) {
    let pixels = 0
    for (let column = 0; column < 580; column++) {
      const at = 4 * (width * (y + top) + column + left)
      if (isHighlight(data[at], data[at + 1], data[at + 2])) pixels++
    }
    if (pixels > 20) lines.push(y)
  }
  const middle = (lines[0] + lines.at(-1)!) / 2
  return boxes.find(({ top, bottom }) => top <= middle && bottom > middle)?.id
}

async function step(label: string, key: string, wanted: number) {
  x(`key:${key}`)
  await sleep(900)
  const id = await readMatch(label)
  check(`${label}: ${wanted}`, id === wanted, { id })
}

for (const query of ["", "?wrap"]) {
  const mode = query ? "wrapped" : "cells"
  x("key:Escape")
  await page.goto(`${base}test/find/measured-rows.html${query}`)
  await page.waitForFunction(() => window.measured?.layer)
  await sleep(500)
  await page.bringToFront()
  x("click:300,500")
  x("key:ctrl+f", "sleep:200", "key:ctrl+a", "type:marigold", "sleep:900")
  const first = await readMatch(`${mode} type`)
  check(`${mode} type: 7`, first === 7, { first })
  await step(`${mode} down`, "Return", 2500)
  await step(`${mode} down near`, "Return", 2503)
  await step(`${mode} down to the end`, "Return", 4990)
  await step(`${mode} up`, "shift+Return", 2503)
  await step(`${mode} up near`, "shift+Return", 2500)
  await page.evaluate(() => {
    const { rows, setRows } = window.measured
    const added: Row[] = Array.from({ length: 30 }, (_, i) => ({
      id: rows.length + i,
      text: `Older ${i} ${"and more words ".repeat(i % 9)}`,
    }))
    setRows([...added, ...rows])
  })
  await sleep(500)
  await step(`${mode} after an insert`, "Return", 2503)
  await step(`${mode} after an insert, up`, "shift+Return", 2500)
  await page.evaluate(() => window.measured.setWidth(400))
  await sleep(500)
  await step(`${mode} after a resize`, "Return", 2503)
  await step(`${mode} after a resize, up`, "shift+Return", 2500)
  await step(`${mode} after a resize, up again`, "shift+Return", 7)
}

console.log(`${name} ${version}: ${failures} failed`)
await browser.close()
server.close()
process.exit(failures ? 1 : 0)
