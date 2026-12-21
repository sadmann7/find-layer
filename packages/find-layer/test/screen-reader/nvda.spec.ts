// Records what real NVDA says for each list pattern, with and without the
// layer. It checks only that NVDA spoke, so a run gives transcripts to compare.
import { nvdaTest as test, type NVDAPlaywright } from "@guidepup/playwright"
import {
  NVDAKeyCodeCommands as commands,
  WindowsKeyCodes,
  WindowsModifiers,
} from "@guidepup/guidepup"
import { expect, type Page } from "@playwright/test"
import fs from "node:fs"
import path from "node:path"
import type { Server } from "node:http"
import { serve } from "../../bench/lib.ts"

const patterns = {
  "grid, layer off": "pattern=grid&layer=0",
  "grid, layer on, labels only": "pattern=grid&layer=1",
  "grid, layer on, labels and CSS text": "pattern=grid&layer=1&label=1",
  "list, layer off": "pattern=list&layer=0",
  "list, layer on, no labels": "pattern=list&layer=1",
  "list, layer on, labels and CSS text": "pattern=list&layer=1&label=1",
  "chat, layer off": "pattern=chat&layer=0",
  "chat, layer on, rows matched": "pattern=chat&layer=1&match=1",
  "chat, layer on, one row extra": "pattern=chat&layer=1",
}

let server: Server
let base: string
test.beforeAll(async () => {
  ;({ server, base } = await serve(path.resolve(import.meta.dirname, "../..")))
})
test.afterAll(() => server.close())

function record(label: string, spoken: unknown) {
  const { project, title, outputDir } = test.info()
  const line = JSON.stringify({ browser: project.name, title, label, spoken })
  fs.mkdirSync(outputDir, { recursive: true })
  fs.appendFileSync(path.join(outputDir, "transcript.jsonl"), line + "\n")
  console.log(line)
}

async function open(page: Page, nvda: NVDAPlaywright, query: string) {
  await page.goto(`${base}test/screen-reader/page.html?${query}`)
  await page.waitForSelector("html[data-ready]")
  await nvda.navigateToWebContent()
  await nvda.clearSpokenPhraseLog()
}

async function listen(
  nvda: NVDAPlaywright,
  label: string,
  action: () => Promise<unknown>,
) {
  const { spokenPhrase } = await nvda.capture(action, { capture: true })
  record(label, spokenPhrase)
  return spokenPhrase
}

for (const [name, query] of Object.entries(patterns)) {
  test(`${name}: by line`, async ({ page, nvda }) => {
    await open(page, nvda, query)
    for (let k = 0; k < 30; k++) await nvda.next()
    const log = await nvda.spokenPhraseLog()
    record("next line", log)
    expect(log.length).toBeGreaterThan(5)
  })

  test(`${name}: by cell or item`, async ({ page, nvda }) => {
    await open(page, nvda, query)
    const isGrid = query.includes("grid")
    if (isGrid) await nvda.press("t")
    for (let k = 0; k < 6; k++) {
      if (!isGrid) await nvda.press(query.includes("chat") ? "h" : "i")
      else
        await nvda.perform(
          k === 2 ? commands.moveToNextRow : commands.moveToNextColumn,
        )
    }
    record(isGrid ? "table cells" : "items", await nvda.spokenPhraseLog())
  })

  test(`${name}: find`, async ({ page, nvda }) => {
    await open(page, nvda, query)
    const near = query.includes("chat")
      ? "Message 2"
      : query.includes("grid")
        ? "Customer 2"
        : "Name 2"
    await listen(nvda, `NVDA find: ${near}`, async () => {
      await nvda.perform({
        keyCode: [WindowsKeyCodes.Insert, WindowsKeyCodes.F],
        modifiers: [WindowsModifiers.Control],
      })
      await page.waitForTimeout(1500)
      await nvda.type(near)
      await nvda.press("Enter")
      await page.waitForTimeout(1500)
    })
    await nvda.perform(commands.readLine)
    record("line after NVDA find", await nvda.lastSpokenPhrase())
    // A miss leaves NVDA's own message box open.
    await nvda.press("Escape")

    const far = query.includes("layer=0") ? near : "mangotrio"
    await listen(nvda, `browser find: ${far}`, async () => {
      await nvda.perform({
        keyCode: [WindowsKeyCodes.F],
        modifiers: [WindowsModifiers.Control],
      })
      await page.waitForTimeout(800)
      await nvda.type(far)
      await nvda.press("Enter")
      await page.waitForTimeout(2000)
    })
    await listen(nvda, "browser find closed", async () => {
      await nvda.press("Escape")
      await page.waitForTimeout(1500)
    })
    await nvda.perform(commands.readLine)
    record("line after closing", await nvda.lastSpokenPhrase())
    await nvda.press("Tab")
    record("Tab after closing", {
      spoken: await nvda.lastSpokenPhrase(),
      focus: await page.evaluate(() => document.activeElement?.outerHTML),
    })
  })
}

for (const layer of [0, 1])
  for (const role of ["feed", "log"])
    test(`stream into a ${role}, layer ${layer}`, async ({ page, nvda }) => {
      await open(
        page,
        nvda,
        `pattern=chat&layer=${layer}&role=${role}&live=1&match=1`,
      )
      const spoken = await listen(nvda, "stream", async () => {
        await page.evaluate(() =>
          window.check.stream(["alpha", "bravo", "charlie", "delta"], 700),
        )
        await page.waitForTimeout(3000)
      })
      expect(spoken).toContain("Reply finished")
    })

declare global {
  interface Window {
    check: { stream(words: string[], every?: number): Promise<void> }
  }
}
