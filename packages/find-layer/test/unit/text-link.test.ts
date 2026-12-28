// A link to text in a React list that mounts while the page loads. The page's
// load event waits for an image, and React's passive effects and the page's
// timers run after it.
import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { build } from "esbuild"
import { serve } from "../../bench/lib.ts"
import { engines } from "./engines.ts"

const root = path.resolve(import.meta.dirname, "../..")
const out = path.join(root, "bench/tmp/text-link")
const LOAD_MS = 300
const LATE_MS = 800

let server: import("node:http").Server, base: string
before(async () => {
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(
    path.join(out, "index.html"),
    '<!doctype html><meta charset="utf-8"><div id="root"></div><img src="slow.png" alt=""><script type="module" src="app.js"></script>',
  )
  await build({
    absWorkingDir: root,
    entryPoints: ["test/unit/text-link.tsx"],
    outfile: path.join(out, "app.js"),
    bundle: true,
    format: "esm",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
  })
  ;({ server, base } = await serve(out))
})
after(() => server?.close())

function delayLateWork(ms: number) {
  const isLate = () => !!document.documentElement.dataset.committed
  const nativeTimeout = window.setTimeout
  window.setTimeout = ((run: TimerHandler, delay = 0, ...args: unknown[]) =>
    nativeTimeout(
      run,
      isLate() ? delay + ms : delay,
      ...args,
    )) as typeof setTimeout
  const Native = window.MessageChannel
  window.MessageChannel = new Proxy(Native, {
    construct() {
      const channel = new Native()
      const post = channel.port2.postMessage.bind(channel.port2)
      channel.port2.postMessage = (message: unknown) => {
        if (isLate()) nativeTimeout(() => post(message), ms)
        else post(message)
      }
      return channel
    },
  })
}

// A file without tests never closes its server, so other browsers skip this one.
for (const [name, engine] of engines)
  test(
    `${name} follows a link to text in a React list`,
    { skip: name !== "firefox" },
    async (t) => {
      const browser = await engine.launch()
      t.after(() => browser.close())
      for (const list of ["own", "react-window"])
        await t.test(list, async () => {
          const page = await browser.newPage()
          await page.addInitScript(delayLateWork, LATE_MS)
          await page.route("**/slow.png", async (route) => {
            await new Promise((resolve) => setTimeout(resolve, LOAD_MS))
            await route.fulfill({ status: 404 })
          })
          await page.goto(`${base}index.html?${list}#:~:text=zebracrossing`)
          await page.waitForSelector(".fl-layer", { state: "attached" })
          await new Promise((resolve) => setTimeout(resolve, 200))
          const top = await page.evaluate(
            () =>
              document
                .querySelector(".fl-layer")!
                .closest('[style*="height: 300px"]')!.scrollTop,
          )
          const isInView = top <= 137 * 20 && top >= 138 * 20 - 300
          assert.ok(isInView, `row 137 is out of view at ${top}`)
          await page.close()
        })
    },
  )
