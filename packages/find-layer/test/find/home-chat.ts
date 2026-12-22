// Drives the browser's own find bar over the AI chat on the docs home page:
// a search reaches a message that isn't drawn, the match stays put while a
// reply streams, and the same search finds nothing with find-layer off.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node test/find/home-chat.ts <chromium|firefox> [url]
// RECORD=1 also saves a video.
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { PNG } from "pngjs"
import { capture, launch, sleep, x } from "../../bench/lib.ts"

const [name = "chromium", url = "http://localhost:3000"] = process.argv.slice(2)
const out = resolve(import.meta.dirname, "../../results/home-chat")
mkdirSync(out, { recursive: true })

const TERM = "blue heron"
const MATCH = 1_182
const MESSAGES = 4_000

const { browser, context, page, version } = await launch(name)
const errors: string[] = []
page.on("pageerror", (error) => errors.push(error.message))
page.on("console", (message) => {
  if (message.text().includes("find-layer:")) errors.push(message.text())
})
await page.goto(url)
await page.getByRole("feed").getByRole("article").first().waitFor()
await sleep(1000)

const isFirefox = name === "firefox"
const prefix = join(out, name)
const recorder = process.env.RECORD
  ? spawn(
      "ffmpeg",
      `-y -loglevel error -f x11grab -video_size ${isFirefox ? "1260x900" : "1400x1000"} -framerate 30 -i ${process.env.DISPLAY} -c:v libx264 -crf 23 -preset fast -pix_fmt yuv420p -movflags +faststart ${prefix}.mp4`.split(
        " ",
      ),
      { stdio: ["pipe", "ignore", "inherit"] },
    )
  : undefined
if (recorder) await sleep(1500)

let failures = 0
function check(what: string, isPass: boolean, detail: unknown = "") {
  if (!isPass) failures++
  console.log(isPass ? "PASS" : "FAIL", what, isPass ? "" : detail)
}

// Chromium paints the current match orange. Firefox paints it green, then keeps
// it as a blue selection once the page is clicked.
function isHighlight(r: number, g: number, b: number) {
  return isFirefox
    ? (g > 190 && g - r > 70 && g - b > 50 && r < 140) ||
        (b > 240 && r < 80 && g > 130 && g < 170)
    : r > 240 && g > 130 && g < 165 && b < 80
}

function readPage() {
  return page.evaluate((match) => {
    const feed = document.querySelector('[role="feed"]')!
    const own = document.querySelector(`[data-index="${match}"]`)
    const view = feed.getBoundingClientRect()
    const box = own?.getBoundingClientRect()
    const { mozInnerScreenX, mozInnerScreenY } = window as unknown as {
      mozInnerScreenX?: number
      mozInnerScreenY?: number
    }
    return {
      status: feed.closest("section")!.querySelector('[role="status"]')!
        .textContent,
      scrollTop: feed.scrollTop,
      isAtEnd: feed.scrollHeight - feed.scrollTop - feed.clientHeight < 2,
      count: Number(feed.querySelector("[aria-setsize]")?.ariaSetSize),
      top: box?.top,
      isInView: !!box && box.top >= view.top && box.bottom <= view.bottom,
      box: box && [box.left, box.top, box.right, box.bottom],
      origin: [
        mozInnerScreenX ?? screenX,
        mozInnerScreenY ?? screenY + outerHeight - innerHeight,
      ],
      view: [view.left, view.top, view.right, view.bottom],
    }
  }, MATCH)
}

function countHighlight(file: string, area: number[], origin: number[]) {
  const { width, data } = PNG.sync.read(readFileSync(file))
  const [left, top, right, bottom] = area.map((value, i) =>
    Math.round(value + origin[i % 2]),
  )
  let pixels = 0
  for (let row = top; row < bottom; row++)
    for (let column = left; column < right; column++) {
      const at = 4 * (width * row + column)
      if (isHighlight(data[at], data[at + 1], data[at + 2])) pixels++
    }
  return pixels
}

async function click(target: ReturnType<typeof page.getByRole>) {
  const box = (await target.boundingBox())!
  const { origin } = await readPage()
  const at = [box.x + box.width / 2, box.y + box.height / 2].map((value, i) =>
    Math.round(value + origin[i]),
  )
  x(`click:${at.join(",")}`)
}

async function search() {
  x("key:ctrl+f", "sleep:400", "key:ctrl+a", `type:${TERM}`, "sleep:300")
  x("key:Return")
  await sleep(1500)
}

async function expectMatch(step: string) {
  const now = await readPage()
  const file = capture(`${prefix}-${step}.png`)
  const pixels = now.box ? countHighlight(file, now.box, now.origin) : 0
  check(`${step}: the message is in view`, now.isInView, now)
  check(`${step}: the match is highlighted`, pixels > 500, pixels)
  return now
}

const start = await readPage()
check("the chat opens on its newest message", start.isAtEnd, start)
check("the match isn't drawn yet", start.top === undefined, start)

await search()
const found = await expectMatch("found")
check("the page says where it went", /1,183/.test(found.status ?? ""), found)

await click(page.getByRole("button", { name: "Stream a sample reply" }))
await page.getByRole("button", { name: "Stop" }).waitFor()
const tops = new Set<number>()
while (await page.getByRole("button", { name: "Stop" }).isVisible()) {
  const { top } = await readPage()
  tops.add(Math.round(top ?? NaN))
  await sleep(250)
}
check("the match stays put while streaming", tops.size === 1, [...tops])
const streamed = await expectMatch("streamed")
check("the reply was added", streamed.count === MESSAGES + 2, streamed.count)

await click(page.getByRole("switch"))
await sleep(1000)
check("off: the chat opens at the end", (await readPage()).isAtEnd)
await search()
const off = await readPage()
const offPixels = countHighlight(
  capture(`${prefix}-off.png`),
  off.view,
  off.origin,
)
check("off: Find highlights nothing", offPixels === 0, offPixels)
check("off: the message isn't drawn", off.top === undefined, off)

await click(page.getByRole("switch"))
await sleep(1000)
await search()
await expectMatch("on-again")

check("no page errors or layer warnings", errors.length === 0, errors)

if (recorder) {
  await sleep(1000)
  recorder.stdin!.write("q")
  await once(recorder, "exit")
}
await context.close()
await browser.close()
console.log(`${name} ${version}: ${failures} failed`)
process.exit(failures ? 1 : 0)
