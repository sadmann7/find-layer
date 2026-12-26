// Drives the browser's own find bar over a chat and compares the highlight's
// pixels with the box of the same word in the app's text. Exits 1 when the
// highlight isn't on the word.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node bench/chat-find.ts <chromium|firefox> <out-dir> <flow>...
// Flows: the keys of `pages`. main, wrap, main-tall and wrap-tall compare the
// same plain chat on the build in lib-base and on this one. The rest use the
// React chat. RECORD=1 also saves a video of each flow.
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { PNG } from "pngjs"
import { capture, launch, serve, sleep, x } from "./lib.ts"

const isFixture = (flow: string) => /^(main|wrap)/.test(flow)
const LAST = -1
const [name = "chromium", out = ".", ...flows] = process.argv.slice(2)
const root = join(import.meta.dirname, "..")
mkdirSync(out, { recursive: true })
const { server, base } = await serve(root)

// CHAT points the React flows at another build of the chat page.
const chat = process.env.CHAT ?? "test/page/chat.html"
const plain = "bench/fixtures/chat.html?n=10000"
const pages: Record<string, string> = {
  steps: `${chat}?n=10000`,
  tall: `${chat}?n=10000&tall=1`,
  known: `${chat}?n=10000&tall=1&heights=known`,
  stream: `${chat}?n=10000`,
  "plain-steps": `${chat}?n=10000&plain=1&breaks=0`,
  "plain-tall": `${chat}?n=10000&plain=1&breaks=0&tall=1`,
  grow: `${chat}?n=10000&plain=1&breaks=0`,
  window: `${chat}?n=10000&plain=1&breaks=0`,
  font: `${chat}?n=10000&plain=1&breaks=0&font=late`,
  bn: `${chat}?n=10000&script=bn`,
  ar: `${chat}?n=10000&script=ar`,
  ja: `${chat}?n=10000&script=ja`,
  mixed: `${chat}?n=10000&script=mixed`,
  paragraphs: `${chat}?n=10000&script=paragraphs`,
  prepend: `${chat}?n=10000&plain=1&breaks=0`,
  select: `${chat}?n=10000&plain=1&breaks=0`,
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

  const matches = await page.evaluate(() =>
    window.__chat ? window.__chat.matches : [0, 1, 2],
  )
  const query = await page.evaluate(() => window.__chat?.word ?? "mangotrio")

  const measure = async (file: string, message: number) => {
    const seen = highlightBox(capture(file))
    const truth = await page.evaluate((message) => {
      const chat = window.__chat
      const word = chat
        ? chat.truth(
            message < 0
              ? chat.messages.length + message
              : chat.indexOf(String(message)),
          )
        : window.__chatBench.truth(message)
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
    }, message)
    const off =
      seen &&
      truth &&
      (["left", "top", "right", "bottom"] as const).map(
        (side) => Math.round((seen[side] - truth[side]) * 10) / 10,
      )
    // The painted highlight and the range's box differ by a pixel or two of line box.
    const isOn = !!off && !!truth.isInView && off.every((n) => Math.abs(n) <= 4)
    return { isOn, off, truth, seen }
  }
  // A busy page can need a moment to settle, so a miss counts after 3 tries.
  const check = async (step: string, message: number) => {
    const file = `${prefix}-${step}.png`
    let result = await measure(file, message)
    let waited = 0
    while (!result.isOn && waited < 2000) {
      await sleep(1000)
      waited += 1000
      result = await measure(file, message)
    }
    const { isOn, off, truth, seen } = result
    if (!isOn) failures++
    console.log(
      `${name} ${version} ${flow} ${step}: ${isOn ? "on the word" : "NOT on the word"}${isOn && waited ? ` after ${waited} ms` : ""}`,
      JSON.stringify({
        off,
        isInView: truth?.isInView,
        isDrawn: !!truth,
        isPainted: !!seen,
      }),
    )
    return truth
  }
  const press = async (...keys: string[]) => {
    x(...keys)
    await sleep(1500)
  }
  const find = async () => {
    if (/^[\x20-\x7e]+$/.test(query)) {
      await press("move:1150,700", "key:ctrl+f", "sleep:400", `type:${query}`)
      return
    }
    // XTEST types ASCII only, so other scripts are pasted.
    await page.evaluate((query) => {
      const input = document.createElement("textarea")
      input.id = "copy"
      input.value = query
      document.body.append(input)
      input.select()
    }, query)
    await page.keyboard.press("Control+c")
    await page.evaluate(() => document.getElementById("copy")!.remove())
    await press("move:1150,700", "key:ctrl+f", "sleep:400", "key:ctrl+v")
  }
  const step = async (label: string, key: string, message: number) => {
    await press(key)
    return check(label, message)
  }

  if (flow === "stream") {
    await page.evaluate(() => {
      void window.__chat.stream(60)
    })
    await sleep(1500)
    await find()
    await check("1-first", matches[0])
    await step("2-reply", "key:shift+Return", LAST)
    await sleep(2000)
    await check("3-growing", LAST)
    await page.waitForFunction(() =>
      window.__chat.messages.at(-1)!.text.endsWith("change."),
    )
    await sleep(500)
    await check("4-done", LAST)
    const costs = await page.evaluate(() =>
      window.__chat.updates.toSorted((a, b) => a - b),
    )
    console.log(
      `${name} stream: ${costs.length} updates, median ${costs[costs.length >> 1].toFixed(1)} ms, longest ${costs.at(-1)!.toFixed(1)} ms`,
    )
  } else if (flow === "grow") {
    await page.evaluate(() => {
      window.__chat.say("1000", () => "Here the mangotrio reply starts")
      window.__chat.say("1001", () => "And a mangotrio note sits below it")
    })
    const grow = (words: number) =>
      page.evaluate(async (words) => {
        for (let k = 0; k < words; k++) {
          window.__chat.say("1000", (old) => `${old} and one more word`)
          await new Promise((done) => setTimeout(done, 50))
        }
      }, words)
    await find()
    await check("1-inside", 1000)
    await grow(20)
    await check("2-inside-grown", 1000)
    await step("3-below", "key:Return", 1001)
    await grow(20)
    await check("4-below-grown", 1001)
    await step("5-back-inside", "key:shift+Return", 1000)
  } else if (flow === "window") {
    const full = name === "firefox" ? "1260,900" : "1400,1000"
    await find()
    await check("1-first", matches[0])
    // Without a window manager, keys go to the window under the pointer.
    x("move:500,800")
    await step("2-narrow", "resize:620,900", matches[0])
    await step("3-next", "key:Return", matches[1])
    await step("4-wide", `resize:${full}`, matches[1])
    await step("5-next", "key:Return", matches[2])
  } else if (flow === "font") {
    await find()
    await check("1-first", matches[0])
    await page.evaluate(() => window.__chat.loadFont())
    await sleep(1000)
    await check("2-font-loaded", matches[0])
    await step("3-next", "key:Return", matches[1])
    await step("4-next", "key:Return", matches[2])
    await step("5-wrapped", "key:Return", matches[0])
  } else if (flow === "prepend") {
    await find()
    const before = await check("1-first", matches[0])
    await page.evaluate(() => window.__chat.prepend(50))
    await sleep(1000)
    const after = await check("2-prepended", matches[0])
    console.log(
      `${name} prepend: the word moved ${before && after ? Math.round(after.top - before.top) : "?"}px`,
    )
    await step("3-next", "key:Return", matches[1])
    await step("4-back", "key:shift+Return", matches[0])
  } else if (flow === "select") {
    const boxes = await page.evaluate(() => {
      const view = window.__chat.scroller().getBoundingClientRect()
      return [...document.querySelectorAll(".app-text")]
        .map((el) => {
          const { left, top, bottom, width } = el.getBoundingClientRect()
          return { left, top, bottom, width, text: el.textContent }
        })
        .filter((box) => box.top > view.top && box.bottom < view.bottom)
        .toSorted((a, b) => a.top - b.top)
        .slice(0, 2)
    })
    const [from, to] = boxes
    await page.mouse.move(from.left + 60, from.top + 18)
    await page.mouse.down()
    await page.mouse.move(to.left + to.width / 2, to.bottom - 18, { steps: 12 })
    await page.mouse.up()
    const selected = await page.evaluate(() => String(getSelection()))
    capture(`${prefix}.png`)
    await page.keyboard.press("Control+c")
    await page.evaluate(() => {
      const input = document.createElement("textarea")
      document.body.append(input)
      input.focus()
    })
    await page.keyboard.press("Control+v")
    const copied = await page.evaluate(
      () => document.querySelector<HTMLTextAreaElement>("textarea")!.value,
    )
    console.log(
      `${name} select:`,
      JSON.stringify({
        messages: boxes.map((box) => box.text),
        selected,
        copied,
      }),
    )
  } else {
    await find()
    await sleep(1000)
    await check("1-first", matches[0])
    await step("2-next", "key:Return", matches[1])
    if (!isFixture(flow)) {
      await page.evaluate(() => {
        void window.__chat.resize(430)
      })
      await sleep(1000)
      // The word can leave the view when a very tall message wraps again.
      if (!flow.endsWith("tall") && flow !== "known")
        await check("3-narrowed", matches[1])
    }
    await step("4-next", "key:Return", matches[2])
    await step("5-wrapped", "key:Return", matches[0])
    await step("6-back", "key:shift+Return", matches[2])
    if (!isFixture(flow)) {
      x("key:ctrl+equal", "key:ctrl+equal", "key:ctrl+equal")
      await sleep(1500)
      await step("7-zoomed", "key:Return", matches[0])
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
