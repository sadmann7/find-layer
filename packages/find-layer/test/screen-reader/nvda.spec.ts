import { nvdaTest as test } from "@guidepup/playwright"
import {
  NVDAKeyCodeCommands as commands,
  WindowsKeyCodes,
  WindowsModifiers,
} from "@guidepup/guidepup"
import { expect } from "@playwright/test"
import fs from "node:fs"
import path from "node:path"
import type { Server } from "node:http"
import { serve } from "../../bench/lib.ts"

const patterns = {
  "grid-off": "pattern=grid&layer=0",
  "grid-on-label": "pattern=grid&layer=1",
  "grid-on-css": "pattern=grid&layer=1&label=1",
  "list-off": "pattern=list&layer=0",
  "list-on-css": "pattern=list&layer=1&label=1",
  "list-on": "pattern=list&layer=1",
  "chat-off": "pattern=chat&layer=0",
  "chat-on": "pattern=chat&layer=1&match=1",
  "log-off": "pattern=chat&layer=0&role=log&live=1",
  "log-on": "pattern=chat&layer=1&role=log&live=1&match=1",
}

test.use({
  nvdaStartOptions: {
    capture: "initial",
    settings: { development: { enableScratchpadDir: true } },
  },
})

let server: Server
let base: string
let plugin: string
test.beforeAll(async () => {
  ;({ server, base } = await serve(path.resolve(import.meta.dirname, "../..")))
  const { resolveGuidepupUserConfigPath } =
    await import("@guidepup/guidepup/lib/windows/NVDA/config/resolveGuidepupUserConfigPath.js")
  plugin = path.join(
    resolveGuidepupUserConfigPath(),
    "scratchpad",
    "globalPlugins",
    "findLayerAudio.py",
  )
  fs.mkdirSync(path.dirname(plugin), { recursive: true })
  fs.copyFileSync(path.join(import.meta.dirname, "findLayerAudio.py"), plugin)
})
test.afterAll(() => {
  server?.close()
  if (plugin) fs.rmSync(plugin, { force: true })
})

test.beforeEach(({ browserName }, info) => {
  fs.mkdirSync(info.project.outputDir, { recursive: true })
  process.env.NVDA_CAPTURE = path.join(
    info.project.outputDir,
    (browserName === "chromium" ? "chrome" : browserName) + "-" + info.title,
  )
})

for (const [name, query] of Object.entries(patterns)) {
  test(name, async ({ page, nvda, browser }) => {
    function record(action: string, value: unknown = null) {
      const line = JSON.stringify({ ms: Date.now(), action, value })
      fs.appendFileSync(process.env.NVDA_CAPTURE + ".jsonl", line + "\n")
      console.log(name, line)
    }
    const wait = (ms: number) => page.waitForTimeout(ms)
    await page.goto(`${base}test/screen-reader/page.html?${query}`)
    await page.waitForSelector("html[data-ready]")
    record("browser", browser.version())
    await nvda.navigateToWebContent()
    expect.soft(fs.existsSync(process.env.NVDA_CAPTURE + ".wav")).toBe(true)
    await nvda.clearSpokenPhraseLog()
    const quiet = { capture: false } as const
    if (name.startsWith("log")) {
      record("stream")
      const { spokenPhrase } = await nvda.capture(
        async () => {
          await page.evaluate(() =>
            window.check.stream(["alpha", "bravo", "charlie", "delta"], 700),
          )
          await wait(16500)
        },
        { capture: true },
      )
      record("live", spokenPhrase)
      expect(spokenPhrase).toContain("Reply finished")
      return
    }
    const grid = name.startsWith("grid")
    const chat = name.startsWith("chat")
    for (let i = 0; i < (chat ? 7 : 4); i++) {
      record("Down")
      await nvda.next({ capture: true })
      record("line", await nvda.lastSpokenPhrase())
      if (i === 0) expect.soft(await nvda.lastSpokenPhrase()).toBeTruthy()
      await wait(i === 0 || grid ? 2450 : 900)
    }
    if (grid) {
      for (const key of [commands.moveToNextColumn, commands.moveToNextRow]) {
        record(key.representation)
        await nvda.perform(key, { capture: true })
        record("cell", await nvda.lastSpokenPhrase())
        await wait(900)
      }
    }
    if (!["chat-on", "chat-off", "grid-on-css", "list-on"].includes(name))
      return
    for (const own of [true, false]) {
      const term = name === "chat-off" ? "message 2" : "mangotrio"
      record(own ? "NVDA find" : "Ctrl+F", term)
      await nvda.perform(
        own
          ? commands.find
          : {
              keyCode: [WindowsKeyCodes.F],
              modifiers: [WindowsModifiers.Control],
            },
        quiet,
      )
      await wait(1200)
      await nvda.type(term, quiet)
      await wait(1000)
      record("Enter")
      await nvda.press("Enter", { capture: true })
      await wait(2200)
      record("Escape")
      await nvda.press("Escape", { capture: true })
      await wait(own ? 2400 : 8500)
      record(
        "position",
        await page.locator("#scroller").evaluate((el) => el.scrollTop),
      )
      if (!own && chat) break
      record("read line")
      await nvda.perform(commands.readLine, { capture: true })
      await wait(1600)
    }
    record("Tab")
    await nvda.press("Tab", { capture: true })
    await wait(1500)
    record(
      "focus",
      await page.evaluate(
        () =>
          document.activeElement?.closest("article")?.textContent ??
          document.activeElement?.outerHTML.slice(0, 150),
      ),
    )
    record("find log", await nvda.spokenPhraseLog())
  })
}
declare global {
  interface Window {
    check: { stream(words: string[], every?: number): Promise<void> }
  }
}
