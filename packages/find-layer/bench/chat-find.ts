// Drives the browser's own find bar over a chat and compares the highlight's
// pixels with the box of the same word in the app's text. Exits 1 when the
// highlight isn't on the word.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node bench/chat-find.ts <chromium|firefox> <out-dir> <flow>...
// Flows: steps, tall, known, stream (the React chat), and main, wrap, main-tall
// or wrap-tall (the same plain chat on the build in lib-base and on this one).
// RECORD=1 also saves a video of each flow.
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { PNG } from "pngjs"
import { capture, launch, serve, sleep, x } from "./lib.ts"

const isPlain = (flow: string) => /^(main|wrap)/.test(flow)
const [name = "chromium", out = ".", ...flows] = process.argv.slice(2)
const root = join(import.meta.dirname, "..")
mkdirSync(out, { recursive: true })
const { server, base } = await serve(root)

// CHAT points the React flows at another build of the chat page.
const chat = process.env.CHAT ?? "site/chat.html"
const plain = "bench/fixtures/chat.html?n=10000"
const pages: Record<string, string> = {
  steps: `${chat}?n=10000`,
  tall: `${chat}?n=10000&tall=1`,
  known: `${chat}?n=10000&tall=1&heights=known`,
  stream: `${chat}?n=10000`,
  main: `${plain}&variant=main`,
  wrap: `${plain}&variant=wrap`,
  "main-tall": `${plain}&variant=main&tall=1`,
  "wrap-tall": `${plain}&variant=wrap&tall=1`,
}

// The pages style Chromium's current match magenta. Firefox paints its own green.
function isHighlight(r: number, g: number, b: number) {
  return name === "chromium"
    ? r > 235 && g < 40 && b > 235
    : g > 190 && g - r > 70 && g - b > 50 && r < 140
}

function highlightBox(file: string) {
  const { width, height, data } = PNG.sync.read(readFileSync(file))
  let [left, top, right, bottom] = [Infinity, Infinity, -1, -1]
  for (let row = 0; row < height; row++)
    for (let column = 0; column < width; column++) {
      const at = 4 * (width * row + column)
      if (!isHighlight(data[at], data[at + 1], data[at + 2])) continue
      left = Math.min(left, column)
      right = Math.max(right, column + 1)
      top = Math.min(top, row)
      bottom = Math.max(bottom, row + 1)
    }
  return right < 0 ? undefined : { left, top, right, bottom }
}

let failures = 0
for (const flow of flows) {
  const { browser, page, version } = await launch(name)
  page.on("pageerror", (error) => console.error(flow, error.message))
  await page.goto(base + pages[flow])
  await page.waitForFunction(() => document.documentElement.dataset.ready)
  await sleep(800)
  const prefix = join(out, `${flow}-${name}`)
  const size = name === "firefox" ? "1260x900" : "1400x1000"
  const recorder = process.env.RECORD
    ? spawn(
        "ffmpeg",
        `-y -loglevel error -f x11grab -video_size ${size} -framerate 25 -i ${process.env.DISPLAY} -c:v libx264 -crf 23 -preset fast -pix_fmt yuv420p -movflags +faststart ${prefix}.mp4`.split(
          " ",
        ),
        { stdio: ["pipe", "ignore", "inherit"] },
      )
    : undefined
  if (recorder) await sleep(700)

  const check = async (step: string, match: number) => {
    const seen = highlightBox(capture(`${prefix}-${step}.png`))
    const truth = await page.evaluate((match) => {
      const word = window.__chat
        ? window.__chat.truth(
            window.__chat.matches[match] ?? window.__chat.messages.length - 1,
          )
        : window.__chatBench.truth(match)
      if (!word) return null
      const ratio = devicePixelRatio
      const { mozInnerScreenX, mozInnerScreenY } = window
      const left = mozInnerScreenX ? mozInnerScreenX * ratio : screenX
      const top = mozInnerScreenY
        ? mozInnerScreenY * ratio
        : screenY + outerHeight - Math.round(innerHeight * ratio)
      return {
        isInView: word.isInView,
        left: left + word.x * ratio,
        top: top + word.y * ratio,
        right: left + (word.x + word.width) * ratio,
        bottom: top + (word.y + word.height) * ratio,
      }
    }, match)
    const off =
      seen &&
      truth &&
      (["left", "top", "right", "bottom"] as const).map(
        (side) => Math.round((seen[side] - truth[side]) * 10) / 10,
      )
    // The painted highlight and the range's box differ by a pixel or two of line box.
    const isOn = !!off && !!truth.isInView && off.every((n) => Math.abs(n) <= 4)
    if (!isOn) failures++
    console.log(
      `${name} ${version} ${flow} ${step}: ${isOn ? "on the word" : "NOT on the word"}`,
      JSON.stringify({ off, isInView: truth?.isInView }),
    )
  }
  const press = async (...keys: string[]) => {
    x(...keys)
    await sleep(1500)
  }
  const find = () =>
    press("move:1150,700", "key:ctrl+f", "sleep:400", "type:mangotrio")

  if (flow === "stream") {
    await page.evaluate(() => {
      void window.__chat.stream(60)
    })
    await sleep(1500)
    await find()
    await check("1-first", 0)
    await press("key:shift+Return")
    await check("2-reply", 3)
    await sleep(2000)
    await check("3-growing", 3)
    await page.waitForFunction(() =>
      window.__chat.messages.at(-1)!.text.endsWith("change."),
    )
    await sleep(500)
    await check("4-done", 3)
    const costs = await page.evaluate(() =>
      window.__chat.updates.toSorted((a, b) => a - b),
    )
    console.log(
      `${name} stream: ${costs.length} updates, median ${costs[costs.length >> 1].toFixed(1)} ms, longest ${costs.at(-1)!.toFixed(1)} ms`,
    )
  } else {
    await find()
    await sleep(1000)
    await check("1-first", 0)
    await press("key:Return")
    await check("2-next", 1)
    if (!isPlain(flow)) {
      await page.evaluate(() => {
        void window.__chat.resize(430)
      })
      await sleep(1000)
      if (flow === "steps") await check("3-narrowed", 1)
    }
    await press("key:Return")
    await check("4-next", 2)
    await press("key:Return")
    await check("5-wrapped", 0)
    await press("key:shift+Return")
    await check("6-back", 2)
    if (!isPlain(flow)) {
      x("key:ctrl+equal", "key:ctrl+equal", "key:ctrl+equal")
      await sleep(1500)
      await press("key:Return")
      await check("7-zoomed", 0)
    }
  }
  if (recorder) {
    recorder.stdin!.write("q")
    await once(recorder, "exit")
  }
  await browser.close()
}
server.close()
process.exitCode = failures ? 1 : 0

declare global {
  interface Window {
    mozInnerScreenX?: number
    mozInnerScreenY?: number
  }
}
