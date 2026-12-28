// A link to text in a React list that mounts while the page loads. The page's
// load event waits for an image, and React's passive effects and the page's
// timers run after it. React's development build repeats effects in StrictMode
// and reports hydration mismatches.
import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { build, type BuildOptions } from "esbuild"
import type { Browser } from "playwright"
import { serve } from "../../bench/lib.ts"
import { engines } from "./engines.ts"

const root = path.resolve(import.meta.dirname, "../..")
const out = path.join(root, "bench/tmp/text-link")
const LOAD_MS = 300
const LATE_MS = 800

let server: import("node:http").Server, base: string
let render: (search: string) => string
before(async () => {
  fs.mkdirSync(out, { recursive: true })
  const options: BuildOptions = {
    absWorkingDir: root,
    bundle: true,
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"development"' },
  }
  await build({
    ...options,
    entryPoints: ["test/unit/text-link.tsx"],
    outfile: path.join(out, "app.js"),
    format: "esm",
  })
  const serverFile = path.join(out, "server.cjs")
  await build({
    ...options,
    stdin: {
      resolveDir: path.join(root, "test/unit"),
      loader: "tsx",
      contents: `
        import { renderToString } from "react-dom/server"
        import { App } from "./text-link.tsx"
        export const render = (search) => renderToString(<App search={search} />)
      `,
    },
    outfile: serverFile,
    platform: "node",
    format: "cjs",
  })
  const { default: bundle } = await import(pathToFileURL(serverFile).href)
  render = bundle.render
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

async function openLink(
  browser: Browser,
  list: string,
  mode: string,
  words = "zebracrossing",
) {
  const search = `?list=${list}&mode=${mode}`
  const content = mode.startsWith("hydrate") ? render(search) : ""
  fs.writeFileSync(
    path.join(out, "index.html"),
    `<!doctype html><meta charset="utf-8"><div id="root">${content}</div><img src="slow.png" alt=""><script type="module" src="app.js"></script>`,
  )
  const page = await browser.newPage()
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  page.on("console", (message) => {
    const isImage = message.location().url.endsWith("slow.png")
    if (message.type() === "error" && !isImage) errors.push(message.text())
  })
  await page.addInitScript(delayLateWork, LATE_MS)
  await page.route("**/slow.png", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, LOAD_MS))
    await route.fulfill({ status: 404 })
  })
  await page.goto(`${base}index.html${search}#:~:text=${words}`)
  await page.waitForTimeout(LATE_MS + 300)
  const state = await page.evaluate(() => ({
    ...window.layerCounts,
    problems: window.problems,
    shown: document.querySelectorAll(".fl-layer").length,
    top: document.querySelector(".scroller")?.scrollTop,
  }))
  const rowTop = state.shown ? await page.evaluate(() => window.rowTop(3)) : 0
  await page.close()
  assert.deepEqual([...errors, ...state.problems], [])
  assert.equal(state.staleReads, 0, "getText ran for a destroyed layer")
  assert.equal(state.created - state.destroyed, state.shown)
  return { ...state, rowTop }
}

// A file without tests never closes its server, so other browsers skip this one.
for (const [name, engine] of engines)
  test(
    `${name} follows a link to text in a React list`,
    { skip: name !== "firefox" },
    async (t) => {
      const browser = await engine.launch()
      t.after(() => browser.close())
      for (const list of ["own", "virtua", "react-window"]) {
        for (const mode of ["plain", "strict", "hydrate", "hydrate-strict"])
          await t.test(`${list}, ${mode}`, async () => {
            const { shown, top = 0 } = await openLink(browser, list, mode)
            assert.equal(shown, 1)
            const isInView = top <= 137 * 20 && top >= 138 * 20 - 300
            assert.ok(isInView, `row 137 is out of view at ${top}`)
          })
        await t.test(`${list}, unmounted at once`, async () => {
          const { shown } = await openLink(browser, list, "unmount-strict")
          assert.equal(shown, 0)
        })
      }
      await t.test("rows from a child's passive effect", async () => {
        const { created, shown } = await openLink(browser, "late-rows", "plain")
        assert.deepEqual({ created, shown }, { created: 1, shown: 1 })
      })
      await t.test("row positions from a child's passive effect", async () => {
        const { rowTop } = await openLink(browser, "late-sizes", "plain", "-")
        const isOnRow = rowTop! >= 3 * 40 && rowTop! < 4 * 40
        assert.ok(isOnRow, `row 3's text is at ${rowTop}`)
      })
      await t.test("StrictMode repeats effects", async () => {
        const { created } = await openLink(browser, "own", "strict")
        assert.equal(created, 2)
      })
    },
  )
