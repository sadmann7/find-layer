// Times native Find in grids that style their own cells or allow selection.
// Usage: node bench/styled.ts <out.jsonl> <rounds> <chromium|firefox> <parts> <label=page params>...
// Parts are any of rare, idle, dense and common, joined with commas. Each time
// has two ends: the frame with the row in view, and the page being free again.
import { appendFileSync, mkdirSync, readFileSync, unlinkSync } from "node:fs"
import { dirname, join } from "node:path"
import { PNG } from "pngjs"
import { capture, launch, rssOfTree, serve, sleep, x } from "./lib.ts"

declare global {
  interface Window {
    b: {
      rows: string[][]
      layer?: import("find-layer").TextLayer
      scroller: HTMLElement
      drawn: Map<number, HTMLElement>
      revealed: number[]
      buildMs: number
      ROW: number
      ready?: boolean
    }
  }
}
type Page = import("playwright").Page

const [out, rounds, name, parts, ...arms] = process.argv.slice(2)
mkdirSync(dirname(out), { recursive: true })
const { server, base } = await serve()
process.env.XK_DELAY_MS = "0"

const contentMiB = () =>
  Math.round(
    Math.max(
      0,
      ...rssOfTree(process.pid)
        .filter(
          (p) =>
            /--type=renderer|-isForBrowser|tab/.test(p.cmd) &&
            !/extension/.test(p.cmd),
        )
        .map((p) => p.rssKB),
    ) / 1024,
  )

async function timeTo(page: Page, action: string, row: number) {
  await page.evaluate((i) => {
    Object.assign(window, { seenAt: 0, frameAt: 0 })
    const frame = () => {
      const el = window.b.drawn.get(i)?.getBoundingClientRect()
      const box = window.b.scroller.getBoundingClientRect()
      if (el && el.top >= box.top && el.bottom <= box.bottom) {
        Object.assign(window, { frameAt: Date.now() })
        setTimeout(() => Object.assign(window, { seenAt: Date.now() }))
      } else requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }, row)
  const at = Number(x(action, "stamp")) - 20
  const seen = await page.waitForFunction(
    () => (window as unknown as { seenAt: number }).seenAt,
    undefined,
    { timeout: 90000 },
  )
  const frameAt = await page.evaluate(
    () => (window as unknown as { frameAt: number }).frameAt,
  )
  return { frame: frameAt - at, free: (await seen.jsonValue()) - at }
}

async function jumps(page: Page) {
  return page.evaluate(async () => {
    const s = window.b.scroller
    const frame = () =>
      new Promise((r) => requestAnimationFrame(() => setTimeout(r)))
    const jump: number[] = []
    for (const f of [0.25, 0.75, 0.5, 0.9, 0.1]) {
      const t = performance.now()
      s.scrollTop = s.scrollHeight * f
      await frame()
      await frame()
      jump.push(performance.now() - t)
      await new Promise((r) => setTimeout(r, 700))
    }
    const wheel: number[] = []
    s.scrollTop = s.scrollHeight * 0.3
    await new Promise((r) => setTimeout(r, 1000))
    let prev = performance.now()
    const end = prev + 2000
    while (performance.now() < end) {
      s.scrollTop += 80
      await new Promise((r) => requestAnimationFrame(r))
      const n = performance.now()
      wheel.push(n - prev)
      prev = n
    }
    const at = (list: number[], f: number) =>
      Math.round(
        list.toSorted((a, b) => a - b)[Math.floor(list.length * f)] * 10,
      ) / 10
    return {
      jump: at(jump, 0.5),
      wheel: at(wheel, 0.5),
      wheel95: at(wheel, 0.95),
    }
  })
}

async function rare(page: Page) {
  const readyMiB = contentMiB()
  const { n, token } = await page.evaluate(() => {
    window.b.scroller.scrollTop = 0
    const { rows } = window.b
    return {
      n: rows.length,
      token: rows[0].length === 5 ? "lindqvist" : "mangotrio",
    }
  })
  x("move:300,420", "key:ctrl+f", "sleep:300", "key:ctrl+a", "key:BackSpace")
  await sleep(300)
  const first = await timeTo(page, "type:" + token, Math.floor(n * 0.305))
  await sleep(Math.max(500, n / 400))
  const next = await timeTo(page, "key:Return", Math.floor(n * 0.61))
  await sleep(200)
  return {
    firstFrame: first.frame,
    first: first.free,
    nextFrame: next.frame,
    next: next.free,
    readyMiB,
    mib: contentMiB(),
  }
}

async function idle(page: Page) {
  const { jump, wheel, wheel95 } = await jumps(page)
  const { first, firstFrame } = await rare(page)
  return {
    jump,
    wheel,
    wheel95,
    firstAfterScroll: first,
    firstFrameAfterScroll: firstFrame,
  }
}

const [w, h, x0, y0] =
  name === "firefox" ? [500, 40, 560, 856] : [100, 40, 1120, 85]
function bar(): Buffer {
  const file = join(import.meta.dirname, `tmp/bar-${process.pid}.png`)
  capture(file)
  const crop = new PNG({ width: w, height: h })
  PNG.bitblt(PNG.sync.read(readFileSync(file)), crop, x0, y0, w, h, 0, 0)
  unlinkSync(file)
  return crop.data
}

async function countTime(word: string, quiet = 2500) {
  x("key:ctrl+a", "key:BackSpace", "sleep:500")
  const start = Number(x("type:" + word, "stamp"))
  let last = bar()
  let changed = start
  while (Date.now() - changed < quiet && Date.now() - start < 60000) {
    const next = bar()
    if (!next.equals(last)) changed = Date.now()
    last = next
  }
  return changed - start
}

async function dense(page: Page) {
  x("move:300,420", "key:ctrl+f", "sleep:300")
  const count = await countTime("inv-", 3000)
  const open = await jumps(page)
  const step = async (key: string) => {
    const p = page.evaluate(
      () =>
        new Promise<number>((r) => {
          window.b.scroller.addEventListener(
            "scroll",
            () => requestAnimationFrame(() => setTimeout(() => r(Date.now()))),
            { once: true },
          )
          setTimeout(() => r(-1), 20000)
        }),
    )
    await sleep(50)
    const at = Number(x(key, "stamp")) - 20
    const t = await p
    await sleep(700)
    return t < 0 ? -1 : t - at
  }
  const next = await step("key:Return")
  x("key:shift+Return")
  await sleep(700)
  const prev = await step("key:shift+Return")
  return {
    count,
    denseJump: open.jump,
    denseWheel: open.wheel,
    denseWheel95: open.wheel95,
    denseNext: next,
    densePrev: prev,
    denseMib: contentMiB(),
  }
}

async function common() {
  x("move:300,420", "key:ctrl+f", "sleep:300")
  return { a: await countTime("a"), e: await countTime("e") }
}

const runs = { rare, idle, dense, common }
const [from, to] = rounds.split("-").map(Number)
for (let round = to ? from : 1; round <= (to ?? from); round++)
  for (const part of parts.split(",") as (keyof typeof runs)[])
    for (const arm of round % 2 ? arms : arms.toReversed()) {
      const at = arm.indexOf("=")
      const { browser, page, version } = await launch(name)
      const errors: string[] = []
      page.on("pageerror", (e) => errors.push(e.message))
      try {
        await page.goto(`${base}styled.html?${arm.slice(at + 1)}`)
        await page.waitForFunction(() => window.b?.ready)
        await sleep(400)
        const { buildMs, grids } = await page.evaluate(() => ({
          buildMs: Math.round(window.b.buildMs),
          grids: document.querySelectorAll(".fl-grid").length,
        }))
        const result = {
          at: new Date().toISOString(),
          round,
          name,
          version,
          part,
          label: arm.slice(0, at),
          params: arm.slice(at + 1),
          buildMs,
          grids,
          ...(await runs[part](page)),
          ...(errors.length ? { errors } : {}),
        }
        appendFileSync(out, JSON.stringify(result) + "\n")
        console.log(JSON.stringify(result))
      } catch (error) {
        console.log("FAILED", arm, part, String(error).slice(0, 300), errors)
      } finally {
        await browser.close()
      }
    }
server.close()
