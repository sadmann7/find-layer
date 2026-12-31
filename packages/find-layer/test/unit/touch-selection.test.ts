// Which element a held touch lands on, in headless Chromium. Chrome's own
// long-press selection only runs on a device.
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import type { CDPSession, Page } from "playwright"
import { engines } from "./engines.ts"
import { serve } from "../../bench/lib.ts"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

interface Setup {
  selectable?: false
  userSelect?: string
  rowUserSelect?: string
  query?: string
}

async function open(page: Page, setup: Setup = {}) {
  await page.goto(`${base}test/unit/fixture.html${setup.query ?? ""}`)
  await page.waitForFunction(() => window.ready)
  await page.evaluate((setup) => {
    const container = document.getElementById("track")!
    const scroller = document.getElementById("scroller")!
    const log: string[] = []
    container.style.height = "20000px"
    container.style.userSelect = setup.userSelect ?? ""
    for (let i = 0; i < 40; i++) {
      const row = document.createElement("div")
      row.style.cssText = `position:absolute;top:${i * 20}px;height:20px;left:0;right:0`
      row.style.userSelect = setup.rowUserSelect ?? ""
      row.innerHTML = `<button style="position:absolute;left:450px;width:40px;height:20px"></button><span style="position:absolute;left:520px">own text</span><img style="position:absolute;left:350px;width:40px;height:20px">`
      row.addEventListener("click", () => log.push(`click ${i}`))
      row.addEventListener("contextmenu", (event) => {
        log.push(`menu ${i}`)
        event.preventDefault()
      })
      container.append(row)
    }
    window.lib.createTextLayer({
      container,
      scrollElement: scroller,
      count: 1000,
      getText: (i) => [`ID-${i}`, `Acme Corp${i}`, "note"],
      rowHeight: 20,
      columns: [0, 120, 240],
      selectable: setup.selectable,
    })
    Object.assign(window, { log })
  }, setup)
}

const log = (page: Page) =>
  page.evaluate(() => (window as unknown as { log: string[] }).log.splice(0))

const isOnText = (page: Page, x: number, y: number) =>
  page.evaluate(
    ([x, y]) => !!document.elementFromPoint(x, y)!.closest(".fl-layer"),
    [x, y],
  )

const touch = (
  cdp: CDPSession,
  type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
  x = 0,
  y = 0,
) =>
  cdp.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: /End|Cancel/.test(type) ? [] : [{ x, y }],
  })

const selectBlock = (page: Page) =>
  page.evaluate(() => {
    const block = document.querySelector(".fl-group:not(.fl-ruler)")!
    block.dispatchEvent(new Event("selectstart", { bubbles: true }))
    getSelection()!.selectAllChildren(block)
  })

const selectFirstText = (page: Page) =>
  page.evaluate(() => {
    const block = document.querySelector(".fl-group:not(.fl-ruler)")!
    const texts = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    const text = texts.nextNode() as Text
    getSelection()!.setBaseAndExtent(text, 0, text, text.length)
  })

const HELD_MS = 350

for (const [name, engine] of engines) {
  const skip = name !== "chromium"
  test("a held touch reaches the text", { skip }, async (context) => {
    const browser = await engine.launch()
    const page = await browser.newPage({ hasTouch: true })
    const cdp = await page.context().newCDPSession(page)
    const hold = async (x: number, y: number) => {
      await touch(cdp, "touchStart", x, y)
      await page.waitForTimeout(HELD_MS)
      const isHeld = await isOnText(page, x, y)
      await touch(cdp, "touchEnd")
      return isHeld
    }

    await context.test("only while it's held", async () => {
      await open(page)
      assert.equal(await isOnText(page, 130, 30), false)
      assert.equal(await hold(130, 30), true)
      assert.equal(await isOnText(page, 130, 30), false)
    })
    await context.test("and a tap still clicks the row", async () => {
      await open(page)
      await page.touchscreen.tap(130, 30)
      assert.deepEqual(await log(page), ["click 1"])
    })
    await context.test("until the touch scrolls", async () => {
      await open(page)
      await selectBlock(page)
      await touch(cdp, "touchStart", 130, 200)
      for (let y = 180; y > 60; y -= 20) await touch(cdp, "touchMove", 130, y)
      await page.waitForTimeout(HELD_MS)
      assert.equal(await isOnText(page, 130, 60), false)
      await touch(cdp, "touchEnd")
    })
    await context.test(
      "but not over a button, an image or the row's text",
      async () => {
        await open(page)
        assert.equal(await hold(470, 30), false)
        assert.equal(await hold(540, 30), false)
        assert.equal(await hold(370, 30), false)
      },
    )
    await context.test("but not where selection is off", async () => {
      for (const setup of [
        { selectable: false },
        { userSelect: "none" },
        { rowUserSelect: "none" },
      ] as const) {
        await open(page, setup)
        assert.equal(await hold(130, 30), false, JSON.stringify(setup))
      }
    })
    await context.test("and the row still gets the menu event", async () => {
      await open(page)
      await touch(cdp, "touchStart", 130, 30)
      await page.waitForTimeout(HELD_MS)
      const isPrevented = await page.evaluate(
        () =>
          !document.elementFromPoint(130, 30)!.dispatchEvent(
            new PointerEvent("contextmenu", {
              pointerType: "touch",
              clientX: 130,
              clientY: 30,
              bubbles: true,
              cancelable: true,
            }),
          ),
      )
      await touch(cdp, "touchEnd")
      assert.equal(isPrevented, true)
      assert.deepEqual((await log(page)).slice(0, 1), ["menu 1"])
    })
    await context.test("and stays there for text it selected", async () => {
      await open(page)
      await touch(cdp, "touchStart", 130, 30)
      await page.waitForTimeout(HELD_MS)
      await selectBlock(page)
      await touch(cdp, "touchCancel")
      assert.equal(await isOnText(page, 130, 90), true)
      await page.touchscreen.tap(130, 70)
      assert.deepEqual((await log(page)).at(-1), "click 3")
      await page.evaluate(() => getSelection()!.removeAllRanges())
      await page.waitForTimeout(50)
      assert.equal(await isOnText(page, 130, 90), false)
    })
    await context.test("on an iPhone, which has no selectstart", async () => {
      await open(page, { query: "?apple" })
      await touch(cdp, "touchStart", 130, 30)
      await page.waitForTimeout(HELD_MS)
      assert.equal(await isOnText(page, 130, 30), true)
      await page.evaluate(() =>
        getSelection()!.selectAllChildren(
          document.querySelector(".fl-group:not(.fl-ruler)")!,
        ),
      )
      await page.waitForTimeout(50)
      await touch(cdp, "touchEnd")
      assert.equal(await isOnText(page, 130, 90), true)
      await page.touchscreen.tap(130, 70)
      assert.deepEqual((await log(page)).at(-1), "click 3")
    })
    await context.test(
      "on an iPhone, except for touches away from the selection",
      async () => {
        await open(page, { query: "?apple" })
        await touch(cdp, "touchStart", 130, 30)
        await page.waitForTimeout(HELD_MS)
        await selectFirstText(page)
        await page.waitForTimeout(50)
        await touch(cdp, "touchCancel")
        const isTextTouched = async (x: number, y: number, ms = 0) => {
          await touch(cdp, "touchStart", x, y)
          await page.waitForTimeout(ms)
          const isTouched = await isOnText(page, x, y)
          await touch(cdp, "touchCancel")
          return [isTouched, await isOnText(page, x, y)]
        }
        assert.deepEqual(await isTextTouched(10, 10), [true, true])
        assert.deepEqual(await isTextTouched(300, 10), [false, true])
        assert.deepEqual(await isTextTouched(10, 210), [false, true])
        assert.deepEqual(await isTextTouched(300, 210, HELD_MS), [true, true])
        assert.deepEqual(await isTextTouched(470, 10, HELD_MS), [false, true])
        await touch(cdp, "touchStart", 300, 210)
        await touch(cdp, "touchEnd")
        await selectFirstText(page)
        await page.evaluate(() => dispatchEvent(new Event("pointercancel")))
        assert.equal(await isOnText(page, 300, 210), false)
      },
    )
    await context.test(
      "on an iPhone from the moment it lands on a handle",
      async () => {
        await open(page, { query: "?apple" })
        await touch(cdp, "touchStart", 130, 30)
        await page.waitForTimeout(HELD_MS)
        await selectFirstText(page)
        await page.waitForTimeout(50)
        await touch(cdp, "touchCancel")
        // A real tap in Chromium clears the selection.
        const point = (type: string, x: number, y: number) =>
          page.evaluate(
            ([type, x, y]) =>
              document.elementFromPoint(x, y)!.dispatchEvent(
                new PointerEvent(type, {
                  pointerType: "touch",
                  isPrimary: true,
                  clientX: x,
                  clientY: y,
                  bubbles: true,
                }),
              ),
            [type, x, y] as const,
          )
        await point("pointerdown", 10, 10)
        await point("pointerup", 10, 90)
        assert.equal(await isOnText(page, 130, 210), true)
        await point("pointerdown", 300, 210)
        await point("pointerup", 300, 210)
        assert.equal(await isOnText(page, 130, 210), false)
        await point("pointerdown", 10, 10)
        assert.equal(await isOnText(page, 130, 210), true)
        await point("pointerup", 10, 10)
        assert.equal(await isOnText(page, 130, 210), false)
        await page.evaluate(() => getSelection()!.removeAllRanges())
        await page.waitForTimeout(50)
        assert.equal(await isOnText(page, 130, 210), false)
      },
    )
    await context.test(
      "on an iPhone, except for a second tap on a button by a handle",
      async () => {
        await open(page, { query: "?apple" })
        const isOnButton = () =>
          page.evaluate(() => {
            const button = document.querySelector<HTMLElement>("#track button")!
            button.style.left = "20px"
            const target = document.elementFromPoint(30, 10)!
            for (const type of ["pointerdown", "pointerup"])
              target.dispatchEvent(
                new PointerEvent(type, {
                  pointerType: "touch",
                  isPrimary: true,
                  clientX: 30,
                  clientY: 10,
                  bubbles: true,
                }),
              )
            return target === button
          })
        await touch(cdp, "touchStart", 130, 30)
        await page.waitForTimeout(HELD_MS)
        await selectFirstText(page)
        await page.waitForTimeout(50)
        await touch(cdp, "touchCancel")
        const taps = []
        for (let i = 0; i < 3; i++) taps.push(await isOnButton())
        assert.deepEqual(taps, [false, true, true])
      },
    )
    await context.test(
      "on an iPhone without moving a row Find reached before",
      async () => {
        await open(page, { query: "?apple" })
        const top = await page.evaluate(async () => {
          const scroller = document.getElementById("scroller")!
          scroller.scrollTop = 10
          await new Promise(requestAnimationFrame)
          document
            .querySelector(".fl-group:not(.fl-ruler)")!
            .dispatchEvent(new Event("beforematch", { bubbles: true }))
          await new Promise(requestAnimationFrame)
          return scroller.scrollTop
        })
        await touch(cdp, "touchStart", 130, 5)
        await page.waitForTimeout(HELD_MS)
        await selectFirstText(page)
        await page.waitForTimeout(100)
        await touch(cdp, "touchEnd")
        assert.equal(
          await page.evaluate(
            () => document.getElementById("scroller")!.scrollTop,
          ),
          top,
        )
      },
    )
    await context.test("and a mouse hits the rows again", async () => {
      await open(page)
      await touch(cdp, "touchStart", 130, 30)
      await page.waitForTimeout(HELD_MS)
      await selectBlock(page)
      await touch(cdp, "touchCancel")
      assert.equal(await isOnText(page, 130, 90), true)
      await page.mouse.move(130, 50)
      await page.mouse.click(130, 70)
      assert.deepEqual((await log(page)).at(-1), "click 3")
    })
    await browser.close()
  })
}
