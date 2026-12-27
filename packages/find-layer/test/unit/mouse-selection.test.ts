// Real mouse input over a list whose rows have click handlers, links and
// buttons, in headless Chromium and Firefox.
import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { build } from "esbuild"
import { engines, knownIssue } from "./engines.ts"
import { addLayerReaders } from "./layer-dom.ts"
import type { Page } from "playwright"
import { serve } from "../../bench/lib.ts"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
let fixture: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

async function open(page: Page, selectable: boolean) {
  await page.goto(`${base}test/unit/${fixture}`)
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
      row.addEventListener("click", () => log.push(`row ${i}`))
      row
        .querySelector("a")!
        .addEventListener("click", () => log.push(`link ${i}`))
      row
        .querySelector("button")!
        .addEventListener("click", () => log.push(`button ${i}`))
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
      selectable: selectable ? window.mouseSelection : undefined,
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

test("a text layer without mouse selection doesn't bundle it", async () => {
  const bundle = async (contents: string) => {
    const { metafile } = await build({
      stdin: { contents, resolveDir: root },
      bundle: true,
      format: "esm",
      write: false,
      metafile: true,
    })
    const [{ inputs }] = Object.values(metafile.outputs)
    return Object.keys(inputs).some((file) => file.includes("mouse-selection"))
  }
  const core = 'export { createTextLayer } from "find-layer"\n'
  const select = 'export { mouseSelection } from "find-layer/mouse-selection"'
  assert.equal(await bundle(core), false)
  assert.equal(await bundle(core + select), true)
})

test("a drag that selects nothing warns once", async (context) => {
  for (const [name, engine] of engines)
    await context.test(name, async () => {
      const browser = await engine.launch()
      const page = await browser.newPage()
      const warnings: string[] = []
      page.on("console", (message) => {
        if (message.text().startsWith("find-layer:"))
          warnings.push(message.text())
      })
      const drag = async (selectable: boolean, setup = "") => {
        await open(page, selectable)
        await page.evaluate(setup)
        await page.mouse.click(125, 30)
        for (let i = 0; i < 2; i++) {
          await page.mouse.move(2, 10)
          await page.mouse.down()
          await page.mouse.move(60, 70, { steps: 4 })
          await page.mouse.up()
        }
        return warnings.splice(0).length
      }
      fixture = "fixture.html"
      assert.equal(await drag(false), 1)
      assert.equal(await drag(true), 0)
      const style = "document.body.style"
      assert.equal(
        await drag(
          false,
          `${style}.userSelect = ${style}.webkitUserSelect = "none"`,
        ),
        0,
      )
      const prevent =
        'document.addEventListener("mousedown", (e) => e.preventDefault())'
      assert.equal(await drag(false, prevent), 0)
      const handle =
        'document.querySelectorAll("#track > div").forEach((row) => row.setAttribute("role", "button"))'
      assert.equal(await drag(false, handle), 0)
      fixture = "fixture.html?apptext"
      assert.equal(await drag(false), 0)
      await browser.close()
    })
})

test("mouse selection", { concurrency: false }, async (context) => {
  // Chromium keeps blocks uncut in lists hidden from screen readers.
  const runs = engines.flatMap(([name, engine]) => [
    { name, engine, label: name, file: "fixture.html" },
    { name, engine, label: `${name} app text`, file: "fixture.html?apptext" },
    ...(name === "chromium"
      ? [{ name, engine, label: "uncut", file: "fixture.html?ariahidden" }]
      : []),
  ])
  for (const { name, engine, label, file } of runs) {
    fixture = file
    const browser = await engine.launch()
    const page = await browser.newPage()
    await addLayerReaders(page)
    await context.test(`${label}: off by default`, async () => {
      await open(page, false)
      await page.mouse.move(2, 10)
      await page.mouse.down()
      await page.mouse.move(60, 70, { steps: 4 })
      await page.mouse.up()
      assert.equal((await selection(page)).trim(), "")
    })
    await context.test(`${label}: a drag follows a scaled page`, async () => {
      await open(page, true)
      await page.evaluate(async () => {
        document.body.style.cssText =
          "transform: scale(0.5); transform-origin: 0 0"
        document.getElementById("scroller")!.scrollTop = 500 * 20
        await new Promise((r) => setTimeout(r, 100))
      })
      await page.mouse.move(1, 5)
      await page.mouse.down()
      await page.mouse.move(190, 25, { steps: 5 })
      await page.mouse.up()
      assert.equal(
        await copied(page),
        [500, 501, 502].map((i) => `ID-${i}\tAcme Corp${i}\tnote`).join("\n"),
      )
    })
    const selectRows = async (on = page, x = 300) => {
      await open(on, true)
      await on.mouse.move(1, 10)
      await on.mouse.down()
      await on.mouse.move(x, 70, { steps: 4 })
      await on.mouse.up()
      return copied(on)
    }
    for (const [input, press] of [
      ["right click", () => page.mouse.click(20, 30, { button: "right" })],
      [
        "right click between cells",
        () => page.mouse.click(90, 30, { button: "right" }),
      ],
      ["menu key", () => page.keyboard.press("ContextMenu")],
    ] as [string, () => Promise<void>][]) {
      if (input === "menu key" && name !== "chromium") continue
      await context.test(
        `${label}: a ${input} opens the menu on the selected text`,
        async () => {
          const text = await selectRows()
          assert.match(text, /^ID-0\t/)
          await page.evaluate(() => {
            window.addEventListener("contextmenu", (event) => {
              const { clientX, clientY } = event
              const shadowRoots = Array.from(
                document.querySelectorAll(".fl-layer > *"),
              ).flatMap((el) => el.shadowRoot ?? [])
              const caret = document.caretPositionFromPoint(clientX, clientY, {
                shadowRoots,
              })!
              const [selected] = getSelection()!.getComposedRanges({
                shadowRoots,
              })
              const range = document.createRange()
              range.setStart(selected.startContainer, selected.startOffset)
              range.setEnd(selected.endContainer, selected.endOffset)
              window.menu = [
                !(event.target as Element).closest(".fl-layer"),
                range.isPointInRange(caret.offsetNode, caret.offset),
              ]
            })
          })
          await press()
          const menu = await page.evaluate(() => window.menu)
          assert.deepEqual(menu, [true, true])
          assert.equal(await copied(page), text)
          await page.evaluate(() => new Promise(requestAnimationFrame))
          await page.mouse.click(20, 30)
          assert.deepEqual(await log(page), ["row 1"])
        },
      )
    }
    if (name === "chromium")
      await context.test(
        `${label}: the menu key on a focused link opens the link's menu`,
        async () => {
          await selectRows()
          await page.evaluate(() => {
            const link = document.createElement("a")
            link.href = "#link"
            link.textContent = "Link"
            link.style.cssText = "position: absolute; left: 400px; top: 120px"
            document.querySelector(".fl-layer")!.parentElement!.append(link)
            link.focus()
            window.addEventListener("contextmenu", ({ clientX, clientY }) => {
              window.menu = [
                document.elementFromPoint(clientX, clientY) === link,
              ]
            })
          })
          await page.keyboard.press("ContextMenu")
          assert.deepEqual(await page.evaluate(() => window.menu), [true])
        },
      )
    await context.test(
      `${label}: a right click keeps the selection without caretPositionFromPoint`,
      async () => {
        const text = await selectRows()
        await page.evaluate(() => {
          Object.defineProperty(document, "caretPositionFromPoint", {
            value: undefined,
            configurable: true,
          })
        })
        await page.mouse.click(20, 30, { button: "right" })
        assert.equal(await copied(page), text)
        await page.evaluate(() => {
          delete (document as Partial<Document>).caretPositionFromPoint
        })
      },
    )
    await context.test(
      `${label}: a right click outside the selection acts as on page text`,
      async () => {
        await selectRows()
        await page.mouse.click(20, 150, { button: "right" })
        assert.equal(!(await selection(page)), name !== "firefox")
        await selectRows(page, 200)
        await page.mouse.click(215, 70, { button: "right" })
        assert.equal(!(await selection(page)), name !== "firefox")
      },
    )
    await context.test(
      `${label}: a right click on rows from two shadow roots`,
      async () => {
        await open(page, true)
        await page.evaluate(() => {
          document.getElementById("scroller")!.scrollTop = 490 * 20
        })
        await page.waitForTimeout(100)
        await page.mouse.move(1, 110)
        await page.mouse.down()
        await page.mouse.move(300, 250, { steps: 4 })
        await page.mouse.up()
        const text = await copied(page)
        assert.equal(text.split("\n").length, 8)
        await page.evaluate(() => {
          window.menu = []
          window.addEventListener("mousedown", (event) =>
            window.menu!.push(event.defaultPrevented),
          )
        })
        for (const y of [130, 230]) {
          await page.mouse.click(20, y, { button: "right" })
          await page.evaluate(() => new Promise(requestAnimationFrame))
        }
        assert.equal(await copied(page), text)
        for (const y of [90, 290])
          await page.mouse.click(20, y, { button: "right" })
        assert.deepEqual(await page.evaluate(() => window.menu), [
          true,
          true,
          false,
          false,
        ])
      },
    )
    await context.test(
      `${label}: Ctrl+click keeps the selection on a Mac`,
      async () => {
        const mac = await browser.newPage()
        await mac.addInitScript(() =>
          Object.defineProperty(navigator, "platform", { value: "MacIntel" }),
        )
        const text = await selectRows(mac)
        await mac.keyboard.down("Control")
        await mac.mouse.click(20, 30)
        await mac.keyboard.up("Control")
        assert.equal(await copied(mac), text)
        await mac.close()
      },
    )
    await context.test(`${label}: a drag selects and copies rows`, async () => {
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
      await page.keyboard.press("ControlOrMeta+C")
      await page.focus("textarea")
      await page.keyboard.press("ControlOrMeta+V")
      assert.equal(await page.inputValue("textarea"), text)
      await page.mouse.click(300, 150)
      assert.equal(await selection(page), "")
      assert.equal(
        await page.evaluate(() => document.activeElement?.tagName),
        "BODY",
      )
    })
    await context.test(`${label}: rows can keep the mouse`, async () => {
      await open(page, true)
      await page.evaluate(() => {
        const row = document.querySelector<HTMLElement>("#track > div")!
        row.addEventListener("mousedown", (event) => event.preventDefault())
        row.nextElementSibling!.setAttribute("tabindex", "-1")
      })
      await page.mouse.move(1, 10)
      await page.mouse.down()
      await page.mouse.move(380, 50, { steps: 5 })
      await page.mouse.up()
      assert.equal(await selection(page), "")
      await page.mouse.click(125, 30)
      assert.equal(
        await page.evaluate(() =>
          document.activeElement?.getAttribute("tabindex"),
        ),
        "-1",
      )
    })
    await context.test(`${label}: double and triple clicks`, async () => {
      await open(page, true)
      await page.mouse.dblclick(125, 30)
      assert.equal(await selection(page), "Acme")
      await page.mouse.click(300, 250)
      await page.waitForTimeout(600)
      await page.mouse.click(125, 50, { clickCount: 3 })
      assert.equal(await selection(page), "ID-2\tAcme Corp2\tnote")
    })
    if (!file.includes("apptext"))
      await context.test(
        `${label}: wrapped rows use the line under the mouse`,
        async () => {
          await page.goto(`${base}test/unit/${fixture}`)
          await page.waitForFunction(() => window.ready)
          await page.addStyleTag({
            content: ".fl-layer .fl-group { white-space: normal }",
          })
          const words = await page.evaluate(() => {
            const container = document.getElementById("track")!
            container.style.cssText = "height:8000px;width:200px"
            const layer = window.lib.createTextLayer({
              container,
              scrollElement: document.getElementById("scroller")!,
              count: 100,
              getText: () =>
                "alpha bravo  charlie delta echo foxtrot golf (hotel) india",
              groupSize: 1,
              getRowStart: (i) => i * 80,
              getRowSize: () => 80,
              selectable: window.mouseSelection,
            })
            const node = document
              .createTreeWalker(
                layer.element.querySelector(".fl-group:not(.fl-ruler)")!,
                NodeFilter.SHOW_TEXT,
              )
              .nextNode() as Text
            return node.data.match(/\w+/g)!.map((word) => {
              const range = document.createRange()
              range.setStart(node, node.data.indexOf(word))
              range.setEnd(node, node.data.indexOf(word) + word.length)
              const { left, right, top, bottom } = range.getBoundingClientRect()
              return { word, left, right, y: (top + bottom) / 2 }
            })
          })
          assert.ok(new Set(words.map((word) => word.y)).size > 1)
          for (const { word, left, right, y } of words) {
            await page.mouse.dblclick((left + right) / 2, y)
            assert.equal(await selection(page), word)
            await page.mouse.move(left + 1, y)
            await page.mouse.down()
            await page.mouse.move(right - 1, y, { steps: 4 })
            await page.mouse.up()
            assert.equal(await selection(page), word)
          }
        },
      )
    await context.test(`${label}: a reset ends the drag`, async () => {
      await open(page, true)
      await page.mouse.move(1, 110)
      await page.mouse.down()
      await page.mouse.move(100, 150, { steps: 4 })
      await page.evaluate(() =>
        (
          window as unknown as { list: { layer: { reset(): void } } }
        ).list.layer.reset(),
      )
      await page.mouse.move(100, 170, { steps: 4 })
      await page.mouse.up()
      assert.equal((await selection(page)).trim(), "")
      await page.keyboard.down("Shift")
      await page.mouse.click(1, 30)
      await page.mouse.click(380, 50)
      await page.keyboard.up("Shift")
      assert.equal(
        await selection(page),
        "ID-1\tAcme Corp1\tnote\nID-2\tAcme Corp2\tnote",
      )
    })
    await context.test(`${label}: clicks still reach the rows`, async () => {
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
        // Safari doesn't focus a clicked button.
        name === "webkit" ? "BODY" : "BUTTON",
      )
    })
    await context.test(`${label}: respects user-select`, async () => {
      for (const [list, row] of [
        ["none", ""],
        ["text", "none"],
        ["none", "text"],
      ]) {
        await open(page, true)
        await page.evaluate(
          ([list, row]) => {
            const set = (el: HTMLElement, value: string) => {
              el.style.setProperty("-webkit-user-select", value)
              el.style.setProperty("user-select", value)
            }
            set(document.getElementById("scroller")!, list)
            set(document.querySelectorAll<HTMLElement>("#track > div")[1], row)
          },
          [list, row],
        )
        await page.mouse.move(1, 30)
        await page.mouse.down()
        await page.mouse.move(380, 30, { steps: 5 })
        await page.mouse.up()
        const text = (await copied(page)).trim()
        // The layer's own text doesn't depend on what the rows allow.
        const isOwn = list === "text" && !file.includes("apptext")
        assert.equal(text, isOwn ? "ID-1\tAcme Corp1\tnote" : "", list + row)
      }
    })
    await context.test(`${label}: a drag across blocks`, async () => {
      const line = (i: number) => `ID-${i}\tAcme Corp${i}\tnote`
      const rows = (from: number, to: number) =>
        Array.from({ length: to - from + 1 }, (_, i) => line(from + i)).join(
          "\n",
        )
      await open(page, true)
      const scrollTo = (row: number) =>
        page.evaluate(async (top) => {
          document.getElementById("scroller")!.scrollTop = top
          await new Promise((resolve) => setTimeout(resolve, 100))
        }, row * 20)
      await scrollTo(495)
      await page.mouse.move(1, 10)
      await page.mouse.down()
      await page.mouse.move(380, 210, { steps: 5 })
      await page.mouse.up()
      assert.equal(await copied(page), rows(495, 505))
      await page.mouse.move(380, 210)
      await page.mouse.down()
      await page.mouse.move(1, 10, { steps: 5 })
      await page.mouse.up()
      assert.equal(await copied(page), rows(495, 505))
      await scrollTo(480)
      await page.keyboard.down("Shift")
      await page.mouse.click(1, 10)
      await page.keyboard.up("Shift")
      assert.equal(await copied(page), rows(480, 505))
      await scrollTo(0)
      assert.equal(await copied(page), rows(480, 505))
    })
    await context.test(`${label}: a drag past the edge scrolls`, async () => {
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
    await context.test(
      `${label}: a drag keeps whole words and rows`,
      async () => {
        await open(page, true)
        await page.mouse.move(165, 30)
        await page.mouse.down()
        await page.mouse.up()
        await page.mouse.down({ clickCount: 2 })
        assert.equal(await selection(page), "Corp1")
        await page.mouse.move(130, 30, { steps: 3 })
        assert.equal(await selection(page), "Acme Corp1")
        await page.mouse.up()
        await page.waitForTimeout(600)
        await page.mouse.move(125, 50)
        for (const clickCount of [1, 2, 3]) {
          await page.mouse.down({ clickCount })
          if (clickCount < 3) await page.mouse.up({ clickCount })
        }
        await page.mouse.move(125, 70, { steps: 3 })
        assert.equal(
          await selection(page),
          "ID-2\tAcme Corp2\tnote\nID-3\tAcme Corp3\tnote",
        )
        await page.mouse.up()
      },
    )
    await context.test(`${label}: shift-click extends a click`, async () => {
      await open(page, true)
      await page.mouse.click(1, 30)
      assert.equal(await selection(page), "")
      await page.keyboard.down("Shift")
      await page.mouse.click(380, 50)
      await page.keyboard.up("Shift")
      assert.equal(
        await selection(page),
        "ID-1\tAcme Corp1\tnote\nID-2\tAcme Corp2\tnote",
      )
    })
    for (const mode of ["open", "closed"] as const) {
      await context.test(
        `${label}: copies in ${mode} shadow roots`,
        knownIssue(
          name,
          "webkit",
          "WebKit's document selection doesn't reach into a shadow root",
        ),
        async () => {
          await page.goto(`${base}test/unit/${fixture}`)
          await page.waitForFunction(() => window.ready)
          await page.evaluate((mode) => {
            document.getElementById("scroller")!.remove()
            const host = document.createElement("div")
            document.body.append(host)
            const container = document.createElement("div")
            container.style.cssText =
              "position:relative;height:200px;width:300px;overflow:auto"
            host.attachShadow({ mode }).append(container)
            window.lib.createTextLayer({
              container,
              scrollElement: container,
              count: 1000,
              getText: (i) => `row ${i}`,
              rowHeight: 20,
              groupSize: 50,
              selectable: window.mouseSelection,
            })
          }, mode)
          await page.mouse.move(1, 10)
          await page.mouse.down()
          await page.mouse.move(100, 320, { steps: 5 })
          await page.waitForTimeout(2500)
          await page.mouse.up()
          await page.evaluate(() =>
            document.body.append(document.createElement("textarea")),
          )
          await page.keyboard.press("ControlOrMeta+C")
          await page.focus("textarea")
          await page.keyboard.press("ControlOrMeta+V")
          const lines = (await page.inputValue("textarea")).split("\n")
          assert.ok(lines.length > 105, String(lines.length))
          lines
            .slice(0, -1)
            .forEach((line, i) => assert.equal(line, `row ${i}`))
        },
      )
    }
    await context.test(
      `${label}: a press clears other selections`,
      async () => {
        await open(page, true)
        await page.evaluate(() => {
          const p = document.createElement("p")
          p.textContent = "elsewhere"
          document.body.append(p)
          getSelection()!.selectAllChildren(p)
        })
        assert.equal(await selection(page), "elsewhere")
        await page.mouse.click(300, 150)
        assert.equal(await selection(page), "")
      },
    )
    await context.test(`${label}: a field copies its own text`, async () => {
      await open(page, true)
      await page.mouse.move(1, 10)
      await page.mouse.down()
      await page.mouse.move(380, 50, { steps: 5 })
      await page.mouse.up()
      const isLeftAlone = await page.evaluate(() => {
        const input = document.createElement("input")
        document.body.append(input)
        getSelection()!.selectAllChildren(
          document.querySelector(".fl-group:not(.fl-ruler)")!,
        )
        return input.dispatchEvent(
          new ClipboardEvent("copy", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          }),
        )
      })
      assert.ok(isLeftAlone)
    })
    await context.test(`${label}: a blur handler can edit rows`, async () => {
      await open(page, true)
      await page.evaluate(() => {
        const { layer } = (
          window as unknown as {
            list: { layer: { update(i: number): void; reset(): void } }
          }
        ).list
        const input = document.createElement("input")
        document.body.append(input)
        input.focus({ preventScroll: true })
        input.addEventListener("blur", () => layer.reset())
      })
      await page.mouse.move(1, 10)
      await page.mouse.down()
      await page.mouse.move(380, 10, { steps: 3 })
      await page.mouse.up()
      assert.equal(await selection(page), "ID-0\tAcme Corp0\tnote")
    })
    await context.test(`${label}: icons, nested lists and roots`, async () => {
      await open(page, true)
      const result = await page.evaluate(() => {
        const press = (el: Element) => {
          const { left, top } = el.getBoundingClientRect()
          return el.dispatchEvent(
            new MouseEvent("mousedown", {
              bubbles: true,
              cancelable: true,
              composed: true,
              detail: 1,
              clientX: left + 2,
              clientY: top + 5,
            }),
          )
        }
        const list = (root: ParentNode, selectable: boolean) => {
          const container = document.createElement("div")
          container.style.cssText =
            "position:relative;height:100px;width:300px;overflow:auto"
          root.append(container)
          window.lib.createTextLayer({
            container,
            scrollElement: container,
            count: 100,
            getText: (i) => `inner ${i}`,
            rowHeight: 20,
            selectable: selectable ? window.mouseSelection : undefined,
          })
          return container
        }
        const rows = document.querySelectorAll<HTMLElement>("#track > div")
        const icon = document.createElement("span")
        rows[1].querySelector("button")!.append(icon)
        const svg = document.createElement("i")
        icon.attachShadow({ mode: "open" }).append(svg)
        const host = document.createElement("div")
        document.body.append(host)
        const closed = list(host.attachShadow({ mode: "closed" }), true)
        return {
          icon: press(svg),
          nested: press(list(rows[2], false)),
          closed: press(closed),
        }
      })
      assert.deepEqual(result, { icon: true, nested: true, closed: false })
    })
    await context.test(`${label}: a list that scrolls itself`, async () => {
      await page.goto(`${base}test/unit/${fixture}`)
      await page.waitForFunction(() => window.ready)
      await page.evaluate(() => {
        const container = document.getElementById("scroller")!
        const track = document.getElementById("track")!
        track.style.height = "20000px"
        window.lib.createTextLayer({
          container,
          scrollElement: container,
          count: 1000,
          getText: (i) => (i === 303 ? "שלום עולם" : `row ${i}`),
          rowHeight: 20,
          groupSize: 50,
          selectable: window.mouseSelection,
        })
        container.scrollTop = 6000
      })
      await page.waitForTimeout(100)
      await page.mouse.move(1, 10)
      await page.mouse.down()
      await page.mouse.move(200, 30, { steps: 4 })
      await page.mouse.up()
      assert.equal(await selection(page), "row 300\nrow 301")
      const box = await page.evaluate(() => {
        for (const node of textNodesOf(document.querySelector(".fl-layer")!)) {
          const at = node.data.indexOf("שלום")
          if (at < 0) continue
          const range = document.createRange()
          range.setStart(node, at)
          range.setEnd(node, at + 4)
          const { left, right } = range.getBoundingClientRect()
          return { left, right }
        }
      })
      await page.mouse.move(box!.right - 1, 70)
      await page.mouse.down()
      await page.mouse.move(box!.left + 1, 70, { steps: 4 })
      await page.mouse.up()
      assert.equal(await selection(page), "שלום")
      const top = () =>
        page.evaluate(() => document.getElementById("scroller")!.scrollTop)
      const before = await top()
      await page.keyboard.press("PageDown")
      await page.waitForTimeout(500)
      assert.ok((await top()) > before, "PageDown scrolls the pressed list")
    })
    await context.test(`${label}: rows added to the selected end`, async () => {
      await open(page, true)
      const text = await page.evaluate(async () => {
        const { layer, scroller } = (
          window as unknown as {
            list: {
              layer: {
                insert(index: number, count: number): void
                remove(index: number, count: number): void
              }
              scroller: HTMLElement
            }
          }
        ).list
        const groups = blocksOf(document.querySelector(".fl-layer")!)
        const last = groups[2].lastChild as Text
        getSelection()!.setBaseAndExtent(
          groups[0].firstChild!,
          0,
          last,
          last.length,
        )
        scroller.scrollTop = 15000
        await new Promise((r) => setTimeout(r, 100))
        layer.insert(120, 120)
        await new Promise((r) => setTimeout(r, 100))
        const isKept = groups[2].isConnected
        layer.remove(100, 170)
        const event = new ClipboardEvent("copy", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        })
        document.dispatchEvent(event)
        return {
          isKept,
          lines: event.clipboardData!.getData("text/plain").split("\n").length,
        }
      })
      assert.deepEqual(text, { isKept: true, lines: 100 })
    })
    await context.test(`${label}: the blocks' markup is the same`, async () => {
      const read = () =>
        page.evaluate(() =>
          blocksOf(document.querySelector(".fl-layer")!).map(
            (el) => el.outerHTML,
          ),
        )
      // Chromium cuts the remaining rows in idle time.
      await page.addInitScript(() => {
        window.requestIdleCallback = () => 0
      })
      await open(page, false)
      const off = await read()
      await open(page, true)
      assert.deepEqual(await read(), off)
    })
    await browser.close()
  }
})
