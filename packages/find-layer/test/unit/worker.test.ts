// App search's worker in real Chromium and Firefox: it must survive a
// consumer's bundler settings, and a failing worker must reject instead of
// leaving find() pending.
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { build } from "esbuild"
import { engines } from "./engines.ts"
import { serve } from "../../bench/lib.ts"

const root = path.resolve(import.meta.dirname, "../..")
const out = path.join(root, "bench/tmp/worker-test")
let server: import("node:http").Server, base: string

before(async () => {
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(
    path.join(out, "index.html"),
    '<!doctype html><meta charset="utf-8"><script type="module">window.workerLib = await import("./app.js"); window.ready = true</script>',
  )
  // Storybook, tsup and some Vite setups bundle with keepNames.
  await build({
    stdin: {
      contents: 'export * from "../../../dist/search/index.js"',
      resolveDir: out,
      loader: "js",
    },
    outfile: path.join(out, "app.js"),
    bundle: true,
    format: "esm",
    keepNames: true,
    minify: true,
    logLevel: "silent",
  })
  ;({ server, base } = await serve(root))
})
after(() => server?.close())

const rows = Array.from({ length: 1000 }, (_, i) => [
  `ID-${i}`,
  i % 10 === 3 ? "Tyrell corp" : "acme",
])

for (const [name, type] of engines) {
  test(name, async (t) => {
    const browser = await type.launch()
    const page = await browser.newPage()
    t.after(() => browser.close())
    await page.goto(`${base}bench/tmp/worker-test/index.html`)
    await page.waitForFunction(() => window.ready)

    await t.test(
      "destroy releases handlers before the worker stops",
      async () => {
        const released = await page.evaluate(() => {
          const terminate = Worker.prototype.terminate
          let detached = false
          Worker.prototype.terminate = function () {
            detached = !this.onmessage && !this.onerror && !this.onmessageerror
            terminate.call(this)
          }
          try {
            const source = window.workerLib.createLocalSource({
              count: 1,
              getText: () => "log",
            })
            source.destroy!()
            return detached
          } finally {
            Worker.prototype.terminate = terminate
          }
        })
        assert.equal(released, true)
      },
    )

    await t.test("two rapid Next clicks advance exactly twice", async () => {
      const site = await browser.newPage()
      try {
        await site.goto(`${base}test/page/index.html?n=10000`)
        await site.waitForFunction(() => window.__test)
        await site.locator("#as-q").fill("mangotrio")
        await site.waitForFunction(
          () => window.__test.appSearch().state.count === 3,
        )
        const landed = await site.evaluate(async () => {
          const search = window.__test.appSearch()
          const pending: ReturnType<typeof search.next>[] = []
          const next = search.next
          search.next = () => {
            const step = next()
            pending.push(step)
            return step
          }
          const button = document.getElementById("as-next")!
          button.click()
          button.click()
          return (await Promise.all(pending)).map((match) => match?.row)
        })
        assert.deepEqual(landed, [3050, 6100])
      } finally {
        await site.close()
      }
    })

    await t.test("counts in a worker when bundled with keepNames", async () => {
      const workers: string[] = []
      page.on("worker", (worker) => workers.push(worker.url()))
      const result = await page.evaluate(async (data) => {
        const source = window.workerLib.createLocalSource({
          count: data.length,
          getText: (i) => data[i],
        })
        const search = window.workerLib.createAppSearch({
          source,
          scrollToRow() {},
        })
        const timeout = new Promise((r) => setTimeout(() => r("timeout"), 5000))
        const outcome = await Promise.race([
          search.find("tyrell").then(
            () => search.state.count,
            (e) => "rejected: " + e.message,
          ),
          timeout,
        ])
        search.destroy()
        return outcome
      }, rows)
      assert.equal(workers.length, 1)
      assert.match(workers[0], /^blob:/)
      assert.equal(result, 100)
    })

    await t.test(
      "search runs on the main thread when the page blocks its worker",
      async () => {
        const blocked = await browser.newPage()
        try {
          await blocked.route("**/worker-test/index.html", async (route) => {
            const response = await route.fetch()
            await route.fulfill({
              response,
              headers: {
                ...response.headers(),
                "content-security-policy": "worker-src 'none'",
              },
            })
          })
          await blocked.goto(`${base}bench/tmp/worker-test/index.html`)
          await blocked.waitForFunction(() => window.ready)
          const { count, done } = await blocked.evaluate(async (data) => {
            const search = window.workerLib.createAppSearch({
              source: window.workerLib.createLocalSource({
                count: data.length,
                getText: (i) => data[i],
              }),
              scrollToRow() {},
            })
            await search.find("tyrell")
            return search.state
          }, rows)
          assert.deepEqual([count, done], [100, true])
        } finally {
          await blocked.close()
        }
      },
    )

    await t.test(
      "a failing worker rejects search, then search falls back to the main thread",
      async () => {
        const result = await page.evaluate(async (data) => {
          const workerUrl = URL.createObjectURL(
            new Blob(['throw new Error("boom")'], { type: "text/javascript" }),
          )
          const source = window.workerLib.createLocalSource({
            count: data.length,
            getText: (i) => data[i],
            workerUrl,
          })
          const search = window.workerLib.createAppSearch({
            source,
            scrollToRow() {},
          })
          const timeout = (ms: number) =>
            new Promise((r) => setTimeout(() => r("timeout"), ms))
          const first = await Promise.race([
            search.find("tyrell").then(
              () => "resolved",
              () => (search.state.done ? "rejected" : "still searching"),
            ),
            timeout(5000),
          ])
          const second = await Promise.race([
            search.find("tyrell").then(
              () => search.state.count,
              () => "rejected",
            ),
            timeout(5000),
          ])
          search.destroy()
          return { first, second }
        }, rows)
        assert.deepEqual(result, { first: "rejected", second: 100 })
      },
    )
  })
}
