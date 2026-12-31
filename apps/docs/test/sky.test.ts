import assert from "node:assert/strict"
import { after, before, test } from "node:test"
import type { ChildProcess } from "node:child_process"
import { chromium, type Browser, type Page } from "playwright"
import { startServer } from "./server.ts"

const bigDipper = [
  "Alkaid",
  "Mizar",
  "Alioth",
  "Megrez",
  "Phecda",
  "Merak",
  "Dubhe",
]

let browser: Browser, server: ChildProcess, url: string

before(async () => {
  ;({ server, url } = await startServer("start"))
  browser = await chromium.launch()
})

after(async () => {
  await browser?.close()
  server?.kill()
})

// Headless Chromium has no find bar, and window.find() selects a match without scrolling to it.
function findNext(page: Page, term: string) {
  return page.evaluate((term) => {
    const { find } = window as unknown as {
      find(
        text: string,
        isCaseSensitive: boolean,
        isBackward: boolean,
        isWrapping: boolean,
      ): boolean
    }
    if (!find.call(window, term, false, false, true)) return false
    const { startContainer, startOffset } = getSelection()!.getRangeAt(0)
    const scroller = document.querySelector("[data-finder]")!
    const range = document.createRange()
    range.setStart(startContainer, startOffset)
    range.setEnd(startContainer, startOffset + term.length)
    const match = range.getBoundingClientRect()
    const view = scroller.getBoundingClientRect()
    scroller.scrollBy(
      0,
      (match.top + match.bottom - view.top - view.bottom) / 2,
    )
    return true
  }, term)
}

function readLabel(page: Page) {
  return page.evaluate(() => {
    const { left, top, height } = document
      .querySelector("[data-finder]")!
      .getBoundingClientRect()
    const { startContainer, startOffset } = getSelection()!.getRangeAt(0)
    const row = startContainer.textContent!.slice(0, startOffset)
    return {
      star: row.split("\n").at(-1)!.trim(),
      x: left,
      y: top + height / 2,
    }
  })
}

function countYellow(page: Page, x: number, y: number, size: number) {
  return page.evaluate(
    ([x, y, size]) => {
      const canvas = document.querySelector("canvas")!
      const { data } = canvas
        .getContext("2d")!
        .getImageData(x - size / 2, y - size / 2, size, size)
      return Array.from({ length: size * size }, (_, i) =>
        data.slice(i * 4, i * 4 + 3),
      ).filter(([r, g, b]) => r > 200 && g > 160 && b < 150).length
    },
    [x, y, size],
  )
}

test("each search for Big Dipper lands on its next star", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  await page.goto(`${url}sky`)
  await page.locator("div.opacity-100").waitFor()

  for (const expected of bigDipper) {
    await findNext(page, "Big Dipper")
    await page.waitForTimeout(1600)
    const { star, x, y } = await readLabel(page)
    assert.equal(star, expected)
    assert.ok(Math.hypot(x - 640, y - 400) < 300, `${star} is at ${x}, ${y}`)
    assert.ok(
      (await countYellow(page, x - 26, y, 40)) > 60,
      `${star} has no ring beside its label`,
    )
  }
  await page.close()
})

test("a common name lands on its first star", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  await page.goto(`${url}sky`)
  await page.locator("div.opacity-100").waitFor()

  for (const [term, before] of [
    ["Little Dipper", "Polaris  North Star"],
    ["Orion's Belt", "Mintaka"],
    ["Orion’s Belt", "Mintaka"],
    ["Summer Triangle", "Vega"],
  ]) {
    await page.evaluate(() => getSelection()!.removeAllRanges())
    await findNext(page, term)
    await page.waitForTimeout(1600)
    assert.equal((await readLabel(page)).star, before, term)
  }
  await page.close()
})

test("a slow map says it's loading until Find reaches the stars", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  let release!: () => void
  const stars = new Promise<void>((resolve) => (release = resolve))
  await page.route("**/stars.json", async (route) => {
    await stars
    await route.continue()
  })
  await page.goto(`${url}sky`, { waitUntil: "domcontentloaded" })
  const loading = page.getByText("Loading the stars…")
  const steps = page.getByText("and search for").first()

  await loading.waitFor()
  assert.ok(await steps.isHidden())
  release()
  await steps.waitFor()
  assert.ok(await loading.isHidden())
  assert.ok(await findNext(page, "Big Dipper"))
  await page.close()
})

test("a star's name isn't painted before its label moves to it", async () => {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
  })
  await page.addInitScript(() => {
    addEventListener(
      "scroll",
      (event) => {
        if ("isHeld" in window) event.stopImmediatePropagation()
      },
      true,
    )
  })
  await page.goto(`${url}sky`)
  await page.locator("div.opacity-100").waitFor()
  await page.waitForTimeout(1000)

  const setVisibility = (visibility: string) =>
    page.evaluate((visibility) => {
      document.querySelector<HTMLElement>("[data-finder]")!.style.visibility =
        visibility
    }, visibility)

  for (const before of ["the first match", "the next match"]) {
    await page.evaluate(() => {
      Object.assign(window, { isHeld: true })
      const selection = getSelection()!
      if (selection.rangeCount) selection.collapseToEnd()
      document.querySelector("[data-finder]")!.scrollTop = 0
    })
    const blank = await page.screenshot()
    await findNext(page, "Big Dipper")
    const held = await page.screenshot()
    assert.ok(blank.equals(held), `the name shows too early on ${before}`)
    await page.evaluate(() => {
      Reflect.deleteProperty(window, "isHeld")
      document
        .querySelector("[data-finder]")!
        .dispatchEvent(new Event("scroll"))
    })
    await page.waitForTimeout(1600)
    const moved = await page.screenshot()
    await setVisibility("hidden")
    assert.ok(!moved.equals(await page.screenshot()), "the name never shows")
    await setVisibility("")
  }
  await page.close()
})

test("switching find-layer off hides the stars from Find until it's back on", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  let downloads = 0
  page.on("request", (request) => {
    if (request.url().endsWith("stars.json")) downloads++
  })
  await page.goto(`${url}sky`)
  await page.locator("div.opacity-100").waitFor()
  const layerSwitch = page.getByRole("switch", { name: "find-layer" })
  const offHint = page.getByText("is off, so Find can’t see the stars")
  const captureSky = () =>
    page.screenshot({ clip: { x: 0, y: 100, width: 300, height: 400 } })

  await findNext(page, "Big Dipper")
  await page.waitForTimeout(1600)
  const sky = await captureSky()

  await layerSwitch.press("Space")
  await offHint.waitFor()
  await page.waitForTimeout(500)
  for (const term of ["Big Dipper", "Orion", "Alkaid"])
    assert.equal(await findNext(page, term), false, `Find still sees ${term}`)
  assert.equal(await countYellow(page, 640, 400, 800), 0)
  assert.ok(sky.equals(await captureSky()), "the view moved")

  for (let i = 0; i < 5; i++) await layerSwitch.click()
  await offHint.waitFor({ state: "hidden" })
  assert.ok(sky.equals(await captureSky()), "the view moved")
  assert.equal(await page.locator(".fl-layer").count(), 1)
  await findNext(page, "Big Dipper")
  await page.waitForTimeout(1600)
  assert.equal((await readLabel(page)).star, "Alkaid")
  assert.equal(downloads, 1)
  await page.close()
})

test("X's in-app browser gets a preview of the Big Dipper instead of Find steps", async () => {
  for (const app of ["Twitter for iPhone/12.26", "TwitterAndroid/12.28.0"]) {
    const page = await browser.newPage({
      viewport: { width: 320, height: 568 },
      hasTouch: true,
      isMobile: true,
      userAgent: `Mozilla/5.0 AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/24A437 ${app}`,
    })
    await page.goto(`${url}sky`)
    await page.locator("div.opacity-100").waitFor()
    const openHint = page.getByText("X may not have Find").first()
    await openHint.waitFor()
    assert.equal(
      await page.getByRole("button", { name: "Copy Big Dipper" }).count(),
      0,
    )

    const rows = await page.evaluateHandle(() => {
      const finder = document.querySelector("[data-finder]")!
      const seen = new Set<number>()
      finder.addEventListener("scroll", () => {
        seen.add(Math.round(finder.scrollTop / 32))
      })
      return seen
    })
    const lowest = await page.evaluateHandle(() => {
      const finder = document.querySelector("[data-finder]")!
      const lowest = { label: 0 }
      function measure() {
        const { bottom } = finder.getBoundingClientRect()
        if (finder.scrollTop > 32) lowest.label = Math.max(lowest.label, bottom)
        requestAnimationFrame(measure)
      }
      measure()
      return lowest
    })
    const previewHint = page.getByText("This is a preview")
    await page.getByRole("button", { name: "Play a preview" }).click()
    await previewHint.waitFor()
    await page.getByRole("button", { name: "Play a preview" }).waitFor()
    await openHint.waitFor()
    assert.deepEqual(
      await rows.evaluate((seen) => [...seen]),
      [1, 2, 3, 4, 5, 6, 7],
    )
    assert.ok(
      (await lowest.evaluate(({ label }) => label)) <
        (await previewHint.boundingBox())!.y,
      "a star's name covers the hint",
    )

    await page.getByRole("button", { name: "Play a preview" }).click()
    await page.getByRole("button", { name: "Stop preview" }).click()
    await openHint.waitFor()

    await page.getByRole("button", { name: "Play a preview" }).click()
    await page.getByRole("switch", { name: "find-layer" }).click()
    await page.getByText("is off, so Find can’t see the stars").waitFor()
    assert.ok(
      await page.getByRole("button", { name: "Play a preview" }).isDisabled(),
    )
    await page.close()
  }
})

test("the Enter hint goes away once the page has the focus again", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  await page.goto(`${url}sky`)
  await page.locator("div.opacity-100").waitFor()
  await findNext(page, "Big Dipper")
  const nextHint = page.getByText("for the next star").first()
  await nextHint.waitFor()
  await page.evaluate(() => dispatchEvent(new Event("focus")))
  await nextHint.waitFor({ state: "hidden" })
  await page.close()
})
