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
    const { find } = window as unknown as { find(text: string): boolean }
    if (!find.call(window, term)) return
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
