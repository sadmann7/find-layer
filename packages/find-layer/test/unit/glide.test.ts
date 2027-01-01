// Find on phones glides to a match, simulated here with steps in headless
// Chromium. The list guesses its row heights too low.
import { test, type TestContext } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { build } from "esbuild"
import type { Browser, Page } from "playwright"
import { engines } from "./engines.ts"

const { outputFiles } = await build({
  entryPoints: [path.join(import.meta.dirname, "glide-page.ts")],
  bundle: true,
  format: "esm",
  write: false,
  define: { "process.env.NODE_ENV": '"production"' },
})
const html = `<!doctype html><meta charset="utf-8"><style>
  body { margin: 0; font: 14px/18px sans-serif }
  #scroller { position: relative; width: 600px; height: 400px; overflow: auto }
  #track { position: relative }
</style><div id="scroller"><div id="track"></div></div>
<script type="module">${outputFiles[0].text.replaceAll("</script", "<\\/script")}</script>`

async function open(page: Page, query = "") {
  await page.route("http://glide.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: html }),
  )
  await page.goto(`http://glide.test/${query}`)
  await page.waitForFunction(() => window.glide)
}

async function openPhone(t: TestContext, browser: Browser) {
  const phone = await browser.newPage({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Mobile/15E148 Safari/604.1",
    hasTouch: true,
  })
  t.after(() => phone.close())
  await phone.addInitScript(() => {
    Object.defineProperty(navigator, "vendor", {
      value: "Apple Computer, Inc.",
    })
    Object.defineProperty(navigator, "maxTouchPoints", { value: 5 })
    Object.assign(window, { GestureEvent: Event })
  })
  return phone
}

for (const [name, browserType] of engines) {
  if (name !== "firefox")
    test(`${name}: scroll adjustment after a glide on an iPhone`, async (t) => {
      const browser = await browserType.launch()
      t.after(() => browser.close())

      for (const end of ["touched", "destroyed"])
        await t.test(`a row in view grows once it is ${end}`, async (t) => {
          const phone = await openPhone(t, browser)
          await open(phone)
          const out = await phone.evaluate(async (end) => {
            const { find, destroy, scroller, virtualizer } = window.glide
            await find(3050, () => false)
            const isHeld =
              !!virtualizer.shouldAdjustScrollPositionOnItemSizeChange
            if (end === "destroyed") destroy()
            else scroller.dispatchEvent(new Event("pointerdown"))
            scroller.scrollTop = 15
            await new Promise((done) => setTimeout(done, 300))
            virtualizer.resizeItem(0, 80)
            await new Promise((done) => setTimeout(done, 300))
            return { isHeld, top: scroller.scrollTop }
          }, end)
          assert.deepEqual(out, { isHeld: true, top: 15 })
        })

      await t.test("the app's own comes back", async (t) => {
        const phone = await openPhone(t, browser)
        await open(phone, "?two")
        const out = await phone.evaluate(async () => {
          const { find, destroy, swap, scroller, virtualizer } = window.glide
          const before = () => false
          const during = () => false
          const set = (adjusts: typeof before) =>
            (virtualizer.shouldAdjustScrollPositionOnItemSizeChange = adjusts)
          const isSet = (adjusts: typeof before) =>
            virtualizer.shouldAdjustScrollPositionOnItemSizeChange === adjusts
          const touch = () => scroller.dispatchEvent(new Event("pointerdown"))
          const stop = () => false
          const seen: Record<string, boolean> = {}
          set(before)
          await find(3050, stop)
          seen["held in a glide"] = !isSet(before)
          await find(6100, stop)
          seen["held in the next glide"] = !isSet(before)
          touch()
          await Promise.resolve()
          seen["after two glides"] = isSet(before)
          await find(3050, stop)
          swap()
          await find(6100, stop)
          destroy()
          await Promise.resolve()
          seen["after both layers glide"] = isSet(before)
          swap()
          await find(9150, stop)
          set(during)
          touch()
          await Promise.resolve()
          seen["set in a glide"] = isSet(during)
          return seen
        })
        assert.deepEqual(
          Object.entries(out).filter(([, isRight]) => !isRight),
          [],
        )
      })
    })
  if (name !== "chromium") continue
  test("a glide in a list with guessed heights", async (t) => {
    const browser = await browserType.launch()
    t.after(() => browser.close())
    const page = await browser.newPage({
      userAgent: "Mozilla/5.0 (Linux; Android 10; K) Chrome/149.0.0.0 Mobile",
    })

    const matches = [3050, 6100, 9150, 9999, 5000, 9990, 20, 9997, 0]
    for (const [kind, query] of [
      ["low", ""],
      ["low, with one row a block", "?groupsize=1"],
      ["high", "?guess=140"],
      ["low, in Chrome without ::search-text", "?old"],
      ["low, in a scroller that scrolls smoothly", "?smooth"],
    ])
      await t.test(
        `ends on each match with heights guessed ${kind}`,
        async () => {
          await open(page, query)
          const seen = await page.evaluate(async (matches) => {
            const seen: unknown[] = []
            for (const index of matches) {
              await window.glide.find(index)
              seen.push({ index, ...window.glide.check(index) })
            }
            return seen
          }, matches)
          assert.deepEqual(
            seen,
            matches.map((index) => ({ index, isInView: true, isOnRow: true })),
          )
        },
      )

    for (const [kind, query] of [
      ["low", ""],
      ["high", "?guess=140"],
    ])
      await t.test(
        `ends on each match on an iPhone with heights guessed ${kind}`,
        async (t) => {
          const phone = await openPhone(t, browser)
          await open(phone, query)
          const seen = await phone.evaluate(async (matches) => {
            const seen: unknown[] = []
            for (const index of matches) {
              await window.glide.find(index)
              seen.push({ index, ...window.glide.check(index) })
            }
            return seen
          }, matches)
          assert.deepEqual(
            seen,
            matches.map((index) => ({ index, isInView: true, isOnRow: true })),
          )
        },
      )

    for (const [kind, query] of [
      ["guessed", ""],
      ["known", "?known"],
    ])
      await t.test(
        `leaves the next glide on an iPhone alone with ${kind} heights`,
        async (t) => {
          const phone = await openPhone(t, browser)
          await open(phone, query)
          const moved = await phone.evaluate(async () => {
            const { find, scroller } = window.glide
            const frame = () => new Promise(requestAnimationFrame)
            const landed = new Promise((done) =>
              scroller.addEventListener("scrollend", done, { once: true }),
            )
            const found = find(3050)
            await landed
            for (let i = 0; i < 5; i++) await frame()
            const top = scroller.scrollTop
            for (let i = 0; i < 25; i++) {
              scroller.scrollTop += 40
              await frame()
            }
            await found
            return scroller.scrollTop - top
          })
          assert.equal(moved, 1000)
        },
      )

    await t.test(
      "lets two layers share a virtualizer on an iPhone",
      async (t) => {
        const phone = await openPhone(t, browser)
        const errors: string[] = []
        phone.on("pageerror", (error) => errors.push(error.message))
        await open(phone, "?two")
        const gaps = await phone.evaluate(async () => {
          const { find, scroller, swap } = window.glide
          const frame = () => new Promise(requestAnimationFrame)
          for (let top = 0; top < 12_000; top += 300) {
            scroller.scrollTop = top
            await frame()
          }
          for (const index of [20, 150, 20]) {
            await find(index)
            swap()
          }
          scroller.scrollTop = 14_000
          for (let i = 0; i < 10; i++) {
            await frame()
            scroller.scrollTop += 300
          }
          await new Promise((done) => setTimeout(done, 300))
          const rows = [
            ...document.querySelectorAll<HTMLElement>("[data-index]"),
          ]
            .toSorted(
              (a, b) => Number(a.dataset.index) - Number(b.dataset.index),
            )
            .map((row) => row.getBoundingClientRect())
          return rows.slice(1).map((row, i) => row.top - rows[i].bottom)
        })
        assert.deepEqual(errors, [])
        assert.ok(
          gaps.length > 5 && gaps.every((gap) => Math.abs(gap) < 1),
          `${gaps}`,
        )
      },
    )

    await t.test(
      "keeps an app's own scroll adjustment on an iPhone",
      async (t) => {
        const phone = await openPhone(t, browser)
        await open(phone)
        const out = await phone.evaluate(async () => {
          const { find, scroller, virtualizer } = window.glide
          const calls: string[] = []
          type Adjusts =
            typeof virtualizer.shouldAdjustScrollPositionOnItemSizeChange
          const set = (adjusts: Adjusts) =>
            (virtualizer.shouldAdjustScrollPositionOnItemSizeChange = adjusts)
          const measure = async (top: number) => {
            calls.length = 0
            scroller.scrollTop = top
            await new Promise((done) => setTimeout(done, 200))
            return [...new Set(calls)]
          }
          const before: Adjusts = () => !calls.push("before")
          set(before)
          await find(3050)
          const kept = await measure(20_000)
          const isBack =
            virtualizer.shouldAdjustScrollPositionOnItemSizeChange === before

          let wrapper: Adjusts
          await find(6100, () => {
            const last = virtualizer.shouldAdjustScrollPositionOnItemSizeChange!
            wrapper = (...args) => {
              calls.push("during")
              return last(...args)
            }
            set(wrapper)
            return true
          })
          const wrapped = await measure(30_000)
          const isKept =
            virtualizer.shouldAdjustScrollPositionOnItemSizeChange === wrapper
          await find(9150)
          return { kept, isBack, wrapped, isKept, again: await measure(40_000) }
        })
        assert.deepEqual(out, {
          kept: ["before"],
          isBack: true,
          wrapped: ["during", "before"],
          isKept: true,
          again: ["during", "before"],
        })
      },
    )

    await t.test("puts the text back on its rows when touched", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        const { find, check, scroller } = window.glide
        await find(3050, () => {
          scroller.dispatchEvent(new Event("pointerdown"))
          return false
        })
        scroller.scrollTop = 0
        await new Promise((done) => setTimeout(done, 400))
        await find(20)
        return [check(20), scroller.scrollTop < 2000]
      })
      assert.deepEqual(out, [{ isInView: true, isOnRow: true }, true])
    })

    for (const [kind, query, rows] of [
      ["", "", [0, 1, 4]],
      [" under a header", "?header", [0, 3, 6]],
    ] as const)
      await t.test(
        `starts at the end and ends on the first rows${kind}`,
        async () => {
          await open(page, query)
          const seen = await page.evaluate(async (rows) => {
            const { find, check, scroller } = window.glide
            const seen: unknown[] = []
            for (const index of rows) {
              scroller.scrollTop = scroller.scrollHeight
              await new Promise((done) => setTimeout(done, 200))
              await find(index)
              seen.push(check(index))
            }
            return seen
          }, rows)
          assert.deepEqual(
            seen,
            rows.map(() => ({ isInView: true, isOnRow: true })),
          )
        },
      )

    await t.test("leaves Find alone in other browsers", async (t) => {
      const desktop = await browser.newPage()
      t.after(() => desktop.close())
      const heights: string[] = []
      for (const target of [page, desktop]) {
        await open(target)
        heights.push(
          await target.evaluate(async () => {
            let height = ""
            await window.glide.find(3050, () => {
              const layer = document.querySelector<HTMLElement>(".fl-layer")!
              height = layer.style.minHeight
              return false
            })
            return height
          }),
        )
      }
      assert.notEqual(heights[0], "")
      assert.equal(heights[1], "")
    })

    await t.test("leaves the next step to a match nearby alone", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        const { find, check } = window.glide
        await find(3050)
        await find(3055)
        return check(3055)
      })
      assert.deepEqual(out, { isInView: true, isOnRow: true })
    })

    await t.test("leaves an app's small scroll after it alone", async () => {
      await open(page)
      const moved = await page.evaluate(async () => {
        const { find, scroller } = window.glide
        await find(3050)
        const top = scroller.scrollTop
        scroller.scrollTop = top - 60
        await new Promise((done) => setTimeout(done, 400))
        return scroller.scrollTop - top
      })
      assert.equal(moved, -60)
    })

    await t.test("leaves an app's scroll after it alone", async () => {
      await open(page)
      const top = await page.evaluate(async () => {
        const { find, scroller } = window.glide
        await find(3050)
        scroller.scrollTop = 0
        await new Promise((done) => setTimeout(done, 400))
        return scroller.scrollTop
      })
      assert.equal(top, 0)
    })
  })
}
