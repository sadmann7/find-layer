// useTanstackTextLayer with rows that arrive after mount, in real Chromium
// and Firefox. React's scheduler is slowed so passive effects run after the
// next frame, which is when TanStack's ResizeObserver reports the new count.
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { build } from "esbuild"
import { engines } from "./engines.ts"
import { addLayerReaders } from "./layer-dom.ts"
import { PNG } from "pngjs"
import { serve } from "../../bench/lib.ts"

const root = path.resolve(import.meta.dirname, "../..")
const out = path.join(root, "bench/tmp/react-test")
let server: import("node:http").Server, base: string

before(async () => {
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(
    path.join(out, "index.html"),
    '<!doctype html><meta charset="utf-8"><body style="margin:0"><div id="root"></div><script type="module" src="app.js"></script>',
  )
  await build({
    entryPoints: [path.join(root, "test/unit/react-app.tsx")],
    outfile: path.join(out, "app.js"),
    bundle: true,
    format: "esm",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  })
  ;({ server, base } = await serve(root))
})
after(() => server?.close())

function slowScheduler() {
  const Native = window.MessageChannel
  window.MessageChannel = new Proxy(Native, {
    construct() {
      const channel = new Native()
      const post = channel.port2.postMessage.bind(channel.port2)
      channel.port2.postMessage = (message: unknown) => {
        setTimeout(() => post(message), 40)
      }
      return channel
    },
  })
}

const drawnCells = () =>
  Array.from(document.querySelectorAll(".own-row > span"), (cell) => {
    const copy = cell.cloneNode(true) as Element
    for (const text of copy.querySelectorAll("fl-text:not([inert])"))
      text.replaceWith(text.getAttribute("data-text")!)
    return copy.textContent!
  })

for (const [name, type] of engines) {
  test(name, async (t) => {
    const browser = await type.launch()
    const page = await browser.newPage({
      viewport: { width: 600, height: 400 },
    })
    await addLayerReaders(page)
    const errors: string[] = []
    page.on("pageerror", (e) => errors.push(e.message))
    t.after(() => browser.close())

    for (const mode of ["delayed", "shadow"])
      await t.test(
        `a missing ref waits without rerendering (${mode})`,
        async () => {
          await page.goto(`${base}bench/tmp/react-test/index.html?${mode}`)
          await page.waitForFunction(() => document.body.dataset.commits)
          const commits = await page.evaluate(async () => {
            for (let i = 0; i < 8; i++)
              await new Promise<number>((resolve) =>
                requestAnimationFrame(resolve),
              )
            return Number(document.body.dataset.commits)
          })
          assert.equal(commits, 1)
          await page.getByRole("button", { name: "Mount list" }).click()
          const first = await page.waitForSelector(".fl-layer", {
            timeout: 3000,
          })
          await page.getByRole("button", { name: "Replace list" }).click()
          await page.waitForSelector(".fl-layer", { timeout: 3000 })
          assert.equal(
            await first.evaluate((el) => el.parentNode === null),
            true,
          )
          assert.deepEqual(
            await page
              .locator(".fl-layer")
              .evaluateAll((layers) => layers.map((el) => textOf(el))),
            ["ready"],
          )
        },
      )

    await t.test(
      "react-window can supply its element a render later",
      async () => {
        await page.goto(`${base}test/page/index.html?n=10000&list=react-window`)
        await page.waitForFunction(() => window.__test?.layer, undefined, {
          timeout: 5000,
        })
        assert.equal(
          await page.evaluate(() => window.__test.layer.count),
          10000,
        )
      },
    )

    await t.test("React keeps updating text that appText draws", async () => {
      await page.goto(`${base}bench/tmp/react-test/index.html?own-text`)
      const next = page.getByRole("button", { name: "Next" })
      const expected = [
        ["Name 0", "0 items", "Name 1", "1 items"],
        ["Name 0 edited", "0 items in 1", "Name 1 edited", "1 items in 1"],
        ["Name 0 edited", "0 items in 2", "Name 1 edited", "1 items in 2"],
      ]
      await page.waitForSelector(".fl-app")
      // The second round mounts the list again after it was removed.
      for (let round = 0; round < 2; round++) {
        for (const cells of expected) {
          await page.waitForTimeout(150)
          assert.deepEqual((await page.evaluate(drawnCells)).slice(0, 4), cells)
          await next.click()
        }
        assert.equal(await page.locator("fl-text, .fl-layer").count(), 0)
        await next.click()
      }
    })

    for (const [label, buttons] of [
      ["under one layer", ["Change text"]],
      ["before a new layer", ["Change text", "Replace layer"]],
      ["after a new layer", ["Replace layer", "Change text"]],
      ["along with a new layer", ["Change both"]],
    ] as const)
      await t.test(`a cell changes, empties and fills ${label}`, async () => {
        await page.goto(`${base}bench/tmp/react-test/index.html?changing-cells`)
        await page.waitForSelector("fl-text")
        for (const [step, text] of ["a", "b", "", "a"].entries()) {
          if (step)
            for (const name of buttons) {
              await page.getByRole("button", { name }).click()
              await page.waitForTimeout(100)
            }
          assert.deepEqual(await page.evaluate(drawnCells), [
            text,
            text,
            `${text} items`,
          ])
          assert.equal(await page.locator(".fl-layer").count(), 1)
        }
        await page.getByRole("button", { name: "Remove layer" }).click()
        assert.equal(await page.locator("fl-text, .fl-layer").count(), 0)
        assert.deepEqual(
          await page.locator(".own-row > span").allTextContents(),
          ["a", "a", "a items"],
        )
      })

    // Without appText the late rows hydrate as they are, so the error is its doing.
    for (const [label, search, errors] of [
      ["after the layer took their text", "hydrate-late", 1],
      ["after a layer without appText", "hydrate-late-plain", 0],
      ["along with the layer", "hydrate-together", 0],
    ] as const)
      await t.test(`server rows hydrate ${label}`, async () => {
        await page.goto(`${base}bench/tmp/react-test/index.html?${search}`)
        const layer = page.locator(".fl-layer")
        if (search !== "hydrate-together")
          await layer.waitFor({ state: "attached" })
        assert.equal(
          (await page.locator("fl-text").count()) > 0,
          search === "hydrate-late",
        )
        await page.evaluate(() => window.hydration!.loadRows())
        await layer.waitFor({ state: "attached" })
        await page.waitForTimeout(200)
        for (const clicks of [0, 1]) {
          assert.deepEqual(
            await page.evaluate(drawnCells),
            Array.from({ length: 5 }, (_, i) => [
              `Name ${i}`,
              `${i} items, ${clicks} clicks`,
            ]).flat(),
          )
          await page.locator(".own-row").first().dispatchEvent("click")
          await page.waitForTimeout(100)
        }
        assert.equal(
          await page.evaluate(() => window.hydration!.errors.length),
          errors,
        )
      })

    await t.test("variable heights follow appended rows", async () => {
      await page.goto(`${base}bench/tmp/react-test/index.html?variable`)
      const lists = page.locator(".fl-layer")
      await lists.nth(1).waitFor({ state: "attached" })
      const layers = await lists.elementHandles()
      for (const [text, height] of [
        ["first", 24],
        ["first\nsecond", 64],
      ] as const) {
        await page.getByRole("button", { name: "Append" }).click()
        await page.waitForFunction(
          (expected) =>
            !document.querySelector(".fl-layer") ||
            Array.from(document.querySelectorAll(".fl-layer")).every(
              (el) => textOf(el) === expected,
            ),
          text,
        )
        assert.equal(layers.length, 2)
        for (const layer of layers) {
          assert.deepEqual(
            await layer.evaluate((el) => [
              el.isConnected,
              textOf(el as Element),
              el instanceof Element && el.clientHeight,
            ]),
            [true, text, height],
          )
        }
      }
    })

    await t.test("variable heights follow a shorter result set", async () => {
      await page.goto(`${base}bench/tmp/react-test/index.html?shrink`)
      const lists = page.locator(".fl-layer")
      await lists.nth(1).waitFor({ state: "attached" })
      const layers = await lists.elementHandles()
      await page.locator(".results").evaluateAll((lists) => {
        for (const list of lists) list.scrollTop = list.scrollHeight
      })
      await page.getByRole("button", { name: "Shrink" }).click()
      await page.waitForFunction(() =>
        Array.from(document.querySelectorAll(".fl-layer")).every(
          (el) => textOf(el) === "0\n1\n2",
        ),
      )
      assert.deepEqual(errors, [])
      assert.equal(layers.length, 2)
      for (const layer of layers)
        assert.deepEqual(
          await layer.evaluate((el) => [
            el.isConnected,
            el instanceof Element && el.clientHeight,
          ]),
          [true, 88],
        )
    })

    await t.test("rows that arrive after mount are in the layer", async () => {
      await page.addInitScript(slowScheduler)
      for (let load = 0; load < 3; load++) {
        await page.goto(`${base}bench/tmp/react-test/index.html`)
        await page.waitForFunction(
          () =>
            window.app?.rows === 5000 &&
            window.app.layer?.count === 5000 &&
            textOf(window.app.layer.element).includes("ID-4999\tname4999"),
          undefined,
          { timeout: 5000 },
        )
      }
    })

    await t.test("columns line up under a group header", async () => {
      await page.goto(`${base}bench/tmp/react-test/index.html?grouped`)
      await page.waitForFunction(
        () =>
          window.app?.layer &&
          textOf(window.app.layer.element).includes("ID-4999\tname4999"),
        undefined,
        { timeout: 5000 },
      )
      const left = await page.evaluate(() => {
        const { layer } = window.app
        const cell = layer!.select(3, 1, 0, 5)!.getBoundingClientRect()
        return cell.left - layer!.element.getBoundingClientRect().left
      })
      assert.equal(Math.round(left), 120)
      await page.goto(`${base}bench/tmp/react-test/index.html`)
      await page.waitForFunction(() => window.app?.layer?.count === 5000)
    })

    await t.test("text paints over a striped row background", async () => {
      const png = PNG.sync.read(
        await page.screenshot({
          clip: { x: 0, y: 20, width: 120, height: 20 },
        }),
      )
      let dark = 0
      for (let i = 0; i < png.data.length; i += 4)
        if (png.data[i] < 100 && png.data[i + 1] < 100 && png.data[i + 2] < 100)
          dark++
      assert.ok(dark > 20, `row 1 shows ${dark} dark pixels`)
    })

    await t.test("a chat causes no resize loop", async () => {
      await page.goto(`${base}test/page/chat.html`)
      await page.waitForFunction(() => document.documentElement.dataset.ready)
      const loops = await page.evaluate(async () => {
        const errors: string[] = []
        addEventListener("error", ({ message }) => errors.push(message))
        const { edit, frame, prepend, resize, scroller, stream } = window.__chat
        const scroll = async () => {
          for (const top of [5000, 90000, 400000, 1000, 1e9]) {
            scroller().scrollTop = top
            await frame()
            await frame()
          }
        }
        await scroll()
        await resize(430)
        await scroll()
        await stream(5)
        prepend(20)
        await scroll()
        edit((old) => old.slice(50))
        await scroll()
        return errors
      })
      assert.deepEqual(loops, [])
    })

    await t.test("no page errors", () => assert.deepEqual(errors, []))
  })
}
