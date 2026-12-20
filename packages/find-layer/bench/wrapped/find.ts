// Drives the browser's own find bar over the chat and checks where the highlight lands.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node bench/wrapped/find.ts <chromium|firefox> <out-dir> <label=query>...
// The highlight's pixels are read from a screen capture and compared with the
// box of the same word in the app's own text. RECORD=1 also saves a video.
import { spawn } from "node:child_process"
import { once } from "node:events"
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { PNG } from "pngjs"
import { capture, launch, serve, sleep, x } from "../lib.ts"

const [name = "chromium", out = ".", ...cases] = process.argv.slice(2)
const { server, base } = await serve(join(import.meta.dirname, ".."))

interface Box {
  x: number
  y: number
  width: number
  height: number
  isInView: boolean
  offCenter: number
}

// Chromium's current match is styled magenta by the page. Firefox paints its own green.
const isHighlight =
  name === "chromium"
    ? (r: number, g: number, b: number) => r > 235 && g < 40 && b > 235
    : (r: number, g: number, b: number) =>
        g > 190 && g - r > 70 && g - b > 50 && r < 140

function highlightBox(file: string) {
  const image = PNG.sync.read(readFileSync(file))
  let [left, top, right, bottom, count] = [1e9, 1e9, -1, -1, 0]
  for (let y = 0; y < image.height; y++)
    for (let x = 0; x < image.width; x++) {
      const at = 4 * (image.width * y + x)
      if (!isHighlight(image.data[at], image.data[at + 1], image.data[at + 2]))
        continue
      left = Math.min(left, x)
      right = Math.max(right, x + 1)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y + 1)
      count++
    }
  return count ? { left, top, right, bottom, count } : null
}

const results: unknown[] = []
for (const c of cases) {
  const at = c.indexOf("=")
  const label = c.slice(0, at)
  const { browser, page, version } = await launch(name)
  page.on("pageerror", (error) => console.error(label, error))
  await page.goto(`${base}wrapped/chat.html?${c.slice(at + 1)}`)
  await page.waitForFunction(
    () => document.documentElement.dataset.ready,
    null,
    { timeout: 120000 },
  )
  await sleep(500)
  const prefix = `${out}/find-${name}-${label}`
  const recorder = process.env.RECORD
    ? spawn(
        "ffmpeg",
        `-y -loglevel error -f x11grab -video_size 1260x900 -framerate 20 -i ${process.env.DISPLAY} -c:v libx264 -crf 24 -preset fast -pix_fmt yuv420p -movflags +faststart ${prefix}.mp4`.split(
          " ",
        ),
        { stdio: ["pipe", "ignore", "inherit"] },
      )
    : undefined
  const check = async (step: string, index: number) => {
    const file = capture(`${prefix}-${step}.png`)
    const { box, origin, ratio, shown } = await page.evaluate(
      (index) => ({
        box: window.__chat.truth(index),
        shown: window.__chat.log.at(-1),
        origin: window.__chat.origin(),
        ratio: devicePixelRatio,
      }),
      index,
    )
    const seen = highlightBox(file)
    const truth = box && {
      left: origin.x + box.x * ratio,
      top: origin.y + box.y * ratio,
      right: origin.x + (box.x + box.width) * ratio,
      bottom: origin.y + (box.y + box.height) * ratio,
    }
    const off =
      seen && truth
        ? (["left", "top", "right", "bottom"] as const).map((side) =>
            Math.round((seen[side] - truth[side]) * 10) / 10,
          )
        : null
    const entry = { name, version, label, step, off, isInView: box?.isInView, offCenter: box?.offCenter, ratio, reveal: shown?.shown && Math.round(shown.shown - shown.at) }
    results.push(entry)
    console.log(JSON.stringify(entry))
  }
  const wait = Number(process.env.WAIT ?? 1500)
  x("move:1150,700", "key:ctrl+f", "sleep:400", "type:mangotrio")
  await sleep(wait * 1.5)
  await check("1-first", 0)
  x("key:Return")
  await sleep(wait)
  await check("2-next", 1)
  await page.evaluate(() => window.__chat.resize(430))
  await sleep(wait)
  await check("3-narrowed", 1)
  x("key:Return")
  await sleep(wait)
  await check("4-next", 2)
  x("key:Return")
  await sleep(wait)
  await check("5-wrapped", 0)
  x("key:shift+Return")
  await sleep(wait)
  await check("6-back", 2)
  x("key:ctrl+equal", "key:ctrl+equal", "key:ctrl+equal")
  await sleep(wait)
  x("key:Return")
  await sleep(wait)
  await check("7-zoomed", 0)
  if (recorder) {
    recorder.stdin.write("q")
    await once(recorder, "exit")
  }
  await browser.close()
}
writeFileSync(`${out}/find-${name}.json`, JSON.stringify(results, null, 1))
server.close()
