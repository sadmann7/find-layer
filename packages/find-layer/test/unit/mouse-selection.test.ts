// Real mouse input over a list whose rows have click handlers, links and
// buttons, in headless Chromium and Firefox.
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { engines } from "./engines.ts"
import type { Page } from "playwright"
import { serve } from "../../bench/lib.ts"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

async function open(page: Page, selectable: boolean) {
  await page.goto(`${base}test/unit/fixture.html`)
  await page.waitForFunction(() => window.ready)
  await page.evaluate((selectable) => {
    const container = document.getElementById("track")!
    const scroller = document.getElementById("scroller")!
    const log: string[] = []
    container.style.height = "20000px"
    for (let i = 0; i < 1000; i++) {
      const row = document.createElement("div")
      row.style.cssText = `position:absolute;top:${i * 20}px;height:20px;left:0;right:0`
      row.innerHTML = `<a href="#row-${i}" style="position:absolute;left:400px;width:40px;height:20px"></a><button style="position:absolute;left:450px;width:40px;height:20px"></button>`
      row.onclick = () => log.push(`row ${i}`)
      row.querySelector("a")!.onclick = () => log.push(`link ${i}`)
      row.querySelector("button")!.onclick = () => log.push(`button ${i}`)
      container.append(row)
    }
    const layer = window.lib.createTextLayer({
      container,
      scrollElement: scroller,
      count: 1000,
      getText: (i) => [`ID-${i}`, `Acme Corp${i}`, "note"],
      rowHeight: 20,
      columns: [0, 120, 240],
      groupSize: 50,
      selectable,
    })
    Object.assign(window, { list: { layer, scroller, log } })
  }, selectable)
}

const selection = (page: Page) => page.evaluate(() => String(getSelection()))
const log = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { list: { log: string[] } }).list.log.splice(0),
  )

async function copied(page: Page) {
  return page.evaluate(() => {
    const event = new ClipboardEvent("copy", {
      bubbles: true,
      cancelable: true,
      clipboardData: new DataTransfer(),
    })
    document.dispatchEvent(event)
    return event.clipboardData!.getData("text/plain")
  })
}

test("mouse selection", { concurrency: false }, async (context) => {
  for (const [name, engine] of engines) {
    const browser = await engine.launch()
    const page = await browser.newPage()
    await context.test(`${name}: off by default`, async () => {
      await open(page, false)
      await page.mouse.move(2, 10)
      await page.mouse.down()
      await page.mouse.move(60, 70, { steps: 4 })
      await page.mouse.up()
      assert.equal((await selection(page)).trim(), "")
    })
    await context.test(`${name}: a drag selects and copies rows`, async () => {
      await open(page, true)
      await page.mouse.move(1, 10)
      await page.mouse.down()
      await page.mouse.move(380, 50, { steps: 5 })
      await page.mouse.up()
      const text =
        "ID-0\tAcme Corp0\tnote\nID-1\tAcme Corp1\tnote\nID-2\tAcme Corp2\tnote"
      assert.equal(await selection(page), text)
      assert.equal(await copied(page), text)
      await page.evaluate(() =>
        document.body.append(document.createElement("textarea")),
      )
      await page.keyboard.press("Control+C")
      await page.focus("textarea")
      await page.keyboard.press("Control+V")
      assert.equal(await page.inputValue("textarea"), text)
      await page.mouse.click(300, 150)
      assert.equal(await selection(page), "")
      assert.equal(
        await page.evaluate(() => document.activeElement?.tagName),
        "BODY",
      )
    })
    await context.test(`${name}: rows can keep the mouse`, async () => {
      await open(page, true)
      await page.evaluate(() => {
        const row = document.querySelector<HTMLElement>("#track > div")!
        row.onmousedown = (event) => event.preventDefault()
        row.nextElementSibling!.setAttribute("tabindex", "-1")
      })
      await page.mouse.move(1, 10)
      await page.mouse.down()
      await page.mouse.move(380, 50, { steps: 5 })
      await page.mouse.up()
      assert.equal(await selection(page), "")
      await page.mouse.click(125, 30)
      assert.equal(
        await page.evaluate(() => document.activeElement?.tabIndex),
        -1,
      )
    })
    await context.test(`${name}: double and triple clicks`, async () => {
      await open(page, true)
      await page.mouse.dblclick(125, 30)
      assert.equal(await selection(page), "Acme")
      await page.mouse.click(300, 250)
      await page.waitForTimeout(600)
      await page.mouse.click(125, 50, { clickCount: 3 })
      assert.equal(await selection(page), "ID-2\tAcme Corp2\tnote")
    })
    await context.test(`${name}: clicks still reach the rows`, async () => {
      await open(page, true)
      await page.mouse.click(125, 30)
      assert.deepEqual(await log(page), ["row 1"])
      await page.mouse.click(420, 30)
      assert.deepEqual(await log(page), ["link 1", "row 1"])
      assert.ok(page.url().endsWith("#row-1"))
      await page.mouse.click(470, 50)
      assert.deepEqual(await log(page), ["button 2", "row 2"])
      assert.equal(
        await page.evaluate(() => document.activeElement?.tagName),
        "BUTTON",
      )
    })
    await context.test(`${name}: a drag past the edge scrolls`, async () => {
      await open(page, true)
      await page.mouse.move(1, 10)
      await page.mouse.down()
      await page.mouse.move(100, 420, { steps: 5 })
      await page.waitForFunction(
        () => document.getElementById("scroller")!.scrollTop > 2500,
      )
      await page.mouse.up()
      const lines = (await copied(page)).split("\n")
      assert.ok(lines.length > 125, String(lines.length))
      lines
        .slice(0, -1)
        .forEach((line, i) =>
          assert.equal(line, `ID-${i}\tAcme Corp${i}\tnote`),
        )
    })
    await context.test(`${name}: the layer's markup is the same`, async () => {
      const read = () =>
        page.evaluate(() => document.querySelector(".fl-layer")!.outerHTML)
      await open(page, false)
      const off = await read()
      await open(page, true)
      assert.equal(await read(), off)
    })
    await browser.close()
  }
})
