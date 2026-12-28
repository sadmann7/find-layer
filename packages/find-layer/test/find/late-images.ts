// Jumps to a word with the real find bar while images without a set size are
// still loading above it, then checks that the word stays where Find put it.
//
// Usage: xvfb-run -a -s "-screen 0 1400x1000x24" node test/find/late-images.ts <chromium|firefox>.
import path from "node:path"
import { launch, serve, sleep, x } from "../../bench/lib.ts"

const [name = "chromium", only = ""] = process.argv.slice(2)
const WORD = "kiwifruit"
const COUNT = 300
const MIDDLE = 200
const image = (row: number, k: number) => `![](late/${row}-${k})`

interface Case {
  /** The message with the word. */
  row?: number
  text?: string
  overflowAnchor?: string
  /** A later message with the word too, which Enter goes to during the hold. */
  next?: number
  /** Runs 1.2 seconds after the jump, before the first image. */
  act?: () => Promise<unknown>
  /** Whether the word should move, as the person has moved on. */
  isReleased?: boolean
}

const { server, base } = await serve(
  path.resolve(import.meta.dirname, "../page"),
)
const { browser, page, version } = await launch(name)

const cases: Record<string, Case> = {
  "images in the messages above": {},
  "images above, with scroll anchoring": { overflowAnchor: "auto" },
  "images in the message, before the word": {
    text: `one\n\n${image(MIDDLE, 0)}\n\n${image(MIDDLE, 1)}\n\nsay ${WORD} now`,
  },
  "an image in the message, with scroll anchoring": {
    text: `one\n\n${image(MIDDLE, 0)}\n\n${image(MIDDLE, 1)}\n\nsay ${WORD} now`,
    overflowAnchor: "auto",
  },
  "an image in the message, after the word": {
    text: `one\n\nsay ${WORD} now\n\n${image(MIDDLE, 0)}`,
  },
  "images above, with the word in the last message": { row: COUNT - 1 },
  "an image after the word in the first message": {
    row: 0,
    text: `say ${WORD} now\n\n${image(MIDDLE, 0)}`,
  },
  "a reply that streams meanwhile": {
    act: () => page.evaluate(() => void window.__chat.stream(30)),
  },
  "Enter goes to a word further down": { next: MIDDLE + 60 },
  "the person scrolls meanwhile": {
    async act() {
      await page.mouse.move(400, 400)
      await page.mouse.wheel(0, -120)
    },
    isReleased: true,
  },
}

await page.route("**/late/**", async (route) => {
  const [row, k] = route.request().url().split("/late/")[1].split("-")
  await sleep([1500, 2200, 3000][Number(k)])
  if (Number(row) === MIDDLE - 4) return route.abort().catch(() => {})
  await route
    .fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="90"><rect width="200" height="90" fill="teal"/></svg>',
    })
    .catch(() => {})
})

const wordTop = (nth = 0) =>
  page.evaluate(
    ({ word, nth }) => {
      const walker = document.createTreeWalker(
        document.querySelector(".fl-layer")!,
        NodeFilter.SHOW_TEXT,
      )
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = (node as Text).data.indexOf(word)
        if (at < 0 || nth--) continue
        const range = document.createRange()
        range.setStart(node, at)
        range.setEnd(node, at + word.length)
        return Math.round(range.getBoundingClientRect().top)
      }
      throw new Error("Missing word")
    },
    { word: WORD, nth },
  )

// Chromium doesn't tell the page when Find goes to a word already in view.
if (name === "firefox")
  cases["Enter goes to a word in view"] = { next: MIDDLE + 1 }

let failures = 0
for (const [label, options] of Object.entries(cases)) {
  if (!label.includes(only)) continue
  const { row = MIDDLE, text } = options
  await page.goto(`${base}chat.html?n=${COUNT}`)
  await page.waitForFunction(() => document.documentElement.dataset.ready)
  await page.evaluate(
    ({ texts, overflowAnchor }) => {
      window.__chat.scroller().style.overflowAnchor = overflowAnchor
      window.__chat.edit((old) =>
        old.map((message, i) => ({ ...message, text: texts[i] })),
      )
    },
    {
      texts: Array.from({ length: COUNT }, (_, i) =>
        i === row
          ? (text ?? `say ${WORD} now`)
          : i === options.next
            ? `${image(i, 1)}\n\nsay ${WORD} now`
            : `message ${i} ${!text && i > row - 6 && i < row ? image(i, i % 3) : ""}`,
      ),
      overflowAnchor: options.overflowAnchor ?? "none",
    },
  )
  // Find has to jump, also to the first message.
  if (!row) await page.evaluate(() => window.__chat.scroller().scrollTo(0, 1e6))
  await page.bringToFront()
  x("key:ctrl+f", "sleep:200", "key:ctrl+a", `type:${WORD}`, "sleep:900")
  if (options.next) x("key:Return", "sleep:900")
  const nth = options.next ? 1 : 0
  const before = await wordTop(nth)
  await sleep(600)
  await options.act?.()
  const tops: number[] = []
  for (let i = 0; i < 25; i++) {
    await sleep(100)
    tops.push(await wordTop(nth))
  }
  const isInView = before > 0 && before < 640
  const drift = Math.max(...tops.map((top) => Math.abs(top - before)))
  const isPass =
    isInView && (options.isReleased ? tops.at(-1) !== before : drift <= 1)
  if (!isPass) failures++
  console.log(isPass ? "PASS" : "FAIL", label, {
    before,
    tops: tops.filter((top, i) => top !== tops[i - 1]).join(),
  })
  x("key:Escape")
}
console.log(`${name} ${version}: ${failures} failed`)
await browser.close()
server.close()
process.exit(failures ? 1 : 0)
