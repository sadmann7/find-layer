import assert from "node:assert/strict"
import type { ChildProcess } from "node:child_process"
import { after, before, test } from "node:test"
import {
  chromium,
  type Browser,
  type BrowserContextOptions,
  type Page,
} from "playwright"
import { startServer } from "./server.ts"

const desktop = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/160.0.0.0"
const wide = { viewport: { width: 1440, height: 900 } }
const phone = {
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
}

const MAX_ANTIALIASED_VALUES = 12

interface Device extends BrowserContextOptions {
  platform: string
  shortcut: string
  steps: string
  hasUntilFound?: boolean
}

const devices: Record<string, Device> = {
  "a Mac": {
    ...wide,
    platform: "MacIntel",
    userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${desktop} Safari/537.36`,
    colorScheme: "dark",
    shortcut: "Make Cmd+F work",
    steps: "Press Cmd+F and paste it.",
  },
  Windows: {
    viewport: { width: 1100, height: 700 },
    platform: "Win32",
    userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${desktop} Safari/537.36`,
    colorScheme: "light",
    shortcut: "Make Ctrl+F work",
    steps: "Press Ctrl+F and paste it.",
  },
  "an Android phone": {
    ...phone,
    platform: "Linux armv81",
    userAgent: `Mozilla/5.0 (Linux; Android 10; K) ${desktop} Mobile Safari/537.36`,
    colorScheme: "dark",
    shortcut: "Make Find in page work",
    steps: "Copy it, open More , choose Find in page and paste it.",
  },
  "an iPhone": {
    ...phone,
    platform: "iPhone",
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
    colorScheme: "light",
    shortcut: "Make Find in page work",
    steps: "Copy it, open Page Menu, choose Find on Page and paste it.",
  },
  "an iPad": {
    viewport: { width: 820, height: 1180 },
    hasTouch: true,
    isMobile: true,
    platform: "MacIntel",
    userAgent:
      "Mozilla/5.0 (iPad; CPU OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/160.0.0.0 Mobile/15E148 Safari/604.1",
    colorScheme: "dark",
    shortcut: "Make Find in page work",
    steps: "Copy it, open More , choose Find in Page and paste it.",
  },
  "a browser without hidden=until-found": {
    ...wide,
    platform: "MacIntel",
    colorScheme: "light",
    hasUntilFound: false,
    shortcut: "Make Cmd+F work",
    steps: "This browser can only search the rows on screen",
  },
}

let browser: Browser, server: ChildProcess, url: string

before(async () => {
  ;({ server, url } = await startServer("start"))
  browser = await chromium.launch()
})

after(async () => {
  await browser?.close()
  server?.kill()
})

async function open(device: Device, { hasScripts }: { hasScripts: boolean }) {
  const { platform, hasUntilFound = true, ...options } = device
  const context = await browser.newContext(options)
  await context.route(/\.woff2$/, (route) => route.abort())
  if (!hasScripts)
    await context.route(/\/_next\/static\/.*\.js/, (route) => route.abort())
  await context.addInitScript(
    ({ platform, hasUntilFound }) => {
      Object.defineProperty(navigator, "platform", { get: () => platform })
      if (!hasUntilFound)
        delete (HTMLElement.prototype as Partial<HTMLElement>).onbeforematch
      const log = { texts: [] as string[], shift: 0 }
      Object.assign(window, { reloadLog: log })
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          log.shift += (entry as PerformanceEntry & { value: number }).value
      }).observe({ type: "layout-shift", buffered: true })
      function onFrame() {
        const feed = document.querySelector<HTMLElement>("[role=feed]")
        const text = document.body.innerText
          .replace(feed?.innerText ?? "", "")
          .replace(/\s+/g, " ")
        if (text !== log.texts.at(-1)) log.texts.push(text)
        requestAnimationFrame(onFrame)
      }
      addEventListener("DOMContentLoaded", onFrame)
    },
    { platform, hasUntilFound },
  )
  const page = await context.newPage()
  // Without its scripts, the page never finishes loading.
  await page.goto(url, { waitUntil: hasScripts ? "load" : "domcontentloaded" })
  if (!hasScripts) await stopLoadingText(page)
  return page
}

function stopLoadingText(page: Page) {
  return page.evaluate(() => {
    for (const animation of document.getAnimations()) animation.cancel()
  })
}

function getLog(page: Page) {
  return page.evaluate(
    () =>
      (window as unknown as { reloadLog: { texts: string[]; shift: number } })
        .reloadLog,
  )
}

function getHeight(page: Page) {
  return page.evaluate(() => document.documentElement.scrollHeight)
}

function countChangedPixels(page: Page, shots: Buffer[]) {
  return page.evaluate(
    async (urls) => {
      const [first, settled] = await Promise.all(
        urls.map(async (url) => {
          const image = new Image()
          image.src = url
          await image.decode()
          const canvas = new OffscreenCanvas(image.width, image.height)
          const context = canvas.getContext("2d")!
          context.drawImage(image, 0, 0)
          return context.getImageData(0, 0, image.width, image.height).data
        }),
      )
      const isVisibleChange = (value: number, i: number) =>
        Math.abs(value - settled[i]) > 16
      return first.filter(isVisibleChange).length
    },
    shots.map((shot) => `data:image/png;base64,${shot.toString("base64")}`),
  )
}

for (const [name, device] of Object.entries(devices)) {
  test(`the home page doesn't move or change on ${name}`, async () => {
    const first = await open(device, { hasScripts: false })
    const settled = await open(device, { hasScripts: true })
    await settled.locator("[role=feed] [aria-posinset='4000']").waitFor()
    await settled.waitForTimeout(500)

    const { texts, shift } = await getLog(settled)
    assert.deepEqual(texts, [(await getLog(first)).texts.at(-1)])
    assert.equal(shift, 0)
    assert.ok(texts[0].includes(device.shortcut), texts[0])
    assert.ok(texts[0].includes(device.steps), texts[0])

    const shots = [await first.screenshot(), await settled.screenshot()]
    const changed = await countChangedPixels(settled, shots)
    assert.ok(
      changed <= MAX_ANTIALIASED_VALUES,
      `${changed} color values changed`,
    )
    await first.context().close()
    await settled.context().close()
  })
}

test("a slow home page says it's loading until Find reaches the chat", async () => {
  const context = await browser.newContext(wide)
  let release!: () => void
  const scripts = new Promise<void>((resolve) => (release = resolve))
  await context.route(/\/_next\/static\/.*\.js/, async (route) => {
    await scripts
    await route.continue()
  })
  const page = await context.newPage()
  await page.goto(url, { waitUntil: "domcontentloaded" })
  const claim = page.getByText("Find reaches all 4,000 messages")
  const loading = page.getByText("Loading 4,000 messages…")

  assert.ok(await claim.isVisible())
  await loading.waitFor()
  assert.ok(await claim.isHidden())
  release()
  await claim.waitFor()
  assert.ok(await loading.isHidden())
  await context.close()
})

test("the home page gets shorter again in a narrower window", async () => {
  const narrow = { width: 800, height: 600 }
  const lastMessage = "[role=feed] [aria-posinset='4000']"

  const fresh = await browser.newPage({ viewport: narrow })
  await fresh.goto(url)
  await fresh.locator(lastMessage).waitFor()

  const resized = await browser.newPage(wide)
  await resized.goto(url)
  await resized.locator(lastMessage).waitFor()
  await resized.setViewportSize(narrow)
  await resized.waitForTimeout(500)

  assert.equal(await getHeight(resized), await getHeight(fresh))
  await fresh.close()
  await resized.close()
})

test("late fonts don't replace the ones already painted", async () => {
  const page = await browser.newPage()
  await page.goto(url)
  const late = await page.evaluate(() =>
    Array.from(document.fonts)
      .filter(({ family }) => !family.includes("Fallback"))
      .map(({ display }) => display),
  )
  assert.ok(late.length > 0)
  assert.ok(
    late.every((display) => display === "optional"),
    late.join(),
  )
  await page.close()
})

// Only React's development build reports these errors.
test("moving between the docs and the home page logs no errors", async () => {
  const dev = await startServer("dev")
  try {
    const page = await browser.newPage(wide)
    const errors: string[] = []
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text())
    })
    page.on("pageerror", (error) => errors.push(error.message))
    const lastMessage = page.locator("[role=feed] [aria-posinset='4000']")

    await page.goto(dev.url)
    await lastMessage.waitFor()
    await page.getByRole("link", { name: "Docs", exact: true }).click()
    await page.waitForURL("**/docs")
    await page.goBack()
    await lastMessage.waitFor()

    await page.goto(`${dev.url}docs`)
    await page.locator("a[href='/']:visible").first().click()
    await lastMessage.waitFor()
    assert.deepEqual(errors, [])
    await page.close()
  } finally {
    dev.server.kill()
  }
})
