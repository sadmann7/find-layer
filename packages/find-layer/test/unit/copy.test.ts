import assert from "node:assert/strict"
import path from "node:path"
import { after, before, test } from "node:test"
import type { Page } from "playwright"
import { serve } from "../../bench/lib.ts"
import type { TextLayer } from "../../src/core/text-layer.ts"
import { engines } from "./engines.ts"

declare global {
  interface Window {
    copyLayer: TextLayer
    pasted?: { text: string; html: string }
  }
}

type Point = [row: number, cell: number] | string

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

async function open(
  page: Page,
  setup: { count?: number; isShadow?: boolean; isGrid?: boolean } = {},
) {
  await page.goto(`${base}test/unit/fixture.html`)
  await page.waitForFunction(() => window.ready)
  await page.evaluate(({ count = 300, isShadow, isGrid }) => {
    const scroller = document.getElementById("scroller")!
    if (isShadow) {
      const host = document.createElement("div")
      scroller.before(host)
      const style = document.querySelector("style")!.cloneNode(true)
      host.attachShadow({ mode: "open" }).append(style, scroller)
    }
    const track = scroller.firstElementChild as HTMLElement
    track.style.height = `${count * 20}px`
    document.body.insertAdjacentHTML("afterbegin", "<p id=above>above</p>")
    document.body.insertAdjacentHTML("beforeend", "<p id=below>below</p>")
    window.copyLayer = window.lib.createTextLayer({
      container: track,
      scrollElement: scroller,
      count,
      getText: (i) => [`ID-${i}`, `a\u00a0name ${i}`, `note ${i}`],
      rowHeight: 20,
      columns: [0, 120, 240],
      groupSize: 5,
      ariaHidden: isGrid,
    })
  }, setup)
}

async function select(page: Page, from: Point, to: Point) {
  await page.evaluate(
    (points) => {
      const [start, end] = points.map((point, i) => {
        if (typeof point === "string")
          return [document.getElementById(point)!.firstChild!, 2] as const
        const at = i ? 99 : 0
        const range = window.copyLayer.select(...point, at, at)!
        return range.cloneRange()
      })
      const ends = [start, end].map((end) =>
        end instanceof Range
          ? ([end.startContainer, end.startOffset] as const)
          : end,
      )
      getSelection()!.setBaseAndExtent(...ends[0], ...ends[1])
    },
    [from, to],
  )
}

async function clipboard(page: Page, key = "C") {
  await page.keyboard.press(`ControlOrMeta+${key}`)
  await page.evaluate(() => {
    const field = document.createElement("textarea")
    field.style.cssText = "position:fixed;top:0"
    document.body.append(field)
    field.focus({ preventScroll: true })
    window.pasted = undefined
    field.addEventListener("paste", (event) => {
      window.pasted = {
        text: event.clipboardData!.getData("text/plain"),
        html: event.clipboardData!.getData("text/html"),
      }
      field.remove()
    })
  })
  await page.keyboard.press("ControlOrMeta+V")
  await page.waitForFunction(() => window.pasted)
  return page.evaluate(() => window.pasted!)
}

const line = (i: number) => `ID-${i}\ta name ${i}\tnote ${i}`

for (const [name, type] of engines) {
  test(name, async (context) => {
    const browser = await type.launch()
    const page = await browser.newPage()
    const errors: string[] = []
    page.on("pageerror", (e) => errors.push(e.message))
    context.after(() => browser.close())

    const plain: [string, Point, Point, string][] = [
      ["rows", [1, 0], [3, 2], [1, 2, 3].map(line).join("\n")],
      ["rows in two blocks", [4, 0], [5, 2], [4, 5].map(line).join("\n")],
      ["cells of one row", [2, 1], [2, 2], "a name 2\tnote 2"],
      ["parts of rows", [2, 2], [3, 0], "note 2\nID-3"],
    ]
    for (const isGrid of [false, true])
      for (const [what, from, to, text] of plain)
        await context.test(
          `${what} copy as plain text only${isGrid ? " with ariaHidden" : ""}`,
          async () => {
            await open(page, { isGrid })
            if (isGrid && name === "chromium")
              assert.ok(await page.locator(".fl-grid").count())
            await select(page, from, to)
            assert.deepEqual(await clipboard(page), { text, html: "" })
          },
        )

    if (name !== "webkit")
      await context.test("rows in a shadow root do too", async () => {
        await open(page, { isShadow: true })
        await select(page, [1, 0], [2, 2])
        const text = [1, 2].map(line).join("\n")
        assert.deepEqual(await clipboard(page), { text, html: "" })
      })

    if (name !== "webkit")
      await context.test(
        "text above a shadow root copies with it",
        async () => {
          await open(page, { isShadow: true, isGrid: true })
          await select(page, "above", [1, 2])
          const { text } = await clipboard(page)
          assert.match(
            text,
            /^ove\s+ID-0\ta name 0\tnote 0\nID-1\ta name 1\tnote 1$/,
          )
        },
      )

    const styled = {
      "text styled as capitals": "text-transform: uppercase",
      "text that can't be selected": "user-select: none",
      "hidden text": "visibility: hidden",
      "a selection over many blocks": "",
    }
    for (const [what, css] of Object.entries(styled))
      await context.test(`${what} copies the browser's text`, async () => {
        await open(page, { count: 3000 })
        await page.addStyleTag({ content: `#scroller { ${css} }` })
        const last = css ? 2 : 2500
        await select(page, [1, 0], [last, 2])
        await page.evaluate(() =>
          document.addEventListener("copy", (e) => e.stopPropagation(), {
            once: true,
          }),
        )
        const native = await clipboard(page)
        await select(page, [1, 0], [last, 2])
        const { text, html } = await clipboard(page)
        assert.equal(text, native.text)
        if (/[\t\n]/.test(text)) assert.equal(html, "")
      })

    const native: [string, Point, Point, RegExp, RegExp][] = [
      ["text in one cell", [2, 1], [2, 1], /^a name 2$/, /name 2/],
      [
        "a selection that starts above",
        "above",
        [1, 2],
        /^ove\s+ID-0\t/,
        /class="fl-layer/,
      ],
      [
        "a selection that ends below",
        [1, 0],
        "below",
        /^ID-1\t[^]*\sbe$/,
        /class="fl-layer/,
      ],
    ]
    for (const [what, from, to, text, html] of native)
      await context.test(`${what} keeps its HTML`, async () => {
        await open(page)
        await select(page, from, to)
        const copy = await clipboard(page)
        assert.match(copy.text, text)
        assert.match(copy.html, html)
      })

    await context.test("select all keeps its HTML", async () => {
      await open(page)
      await page.keyboard.press("ControlOrMeta+A")
      const { text, html } = await clipboard(page)
      assert.match(text, /^above\s+ID-0\t[^]*\sbelow\s*$/)
      assert.match(html, /<p[^>]*>below/)
    })

    for (const kind of ["input", "editor"])
      await context.test(`text in a row's ${kind} copies itself`, async () => {
        await open(page)
        await select(page, [1, 0], [2, 2])
        await page.evaluate((kind) => {
          const field = document.createElement(
            kind === "input" ? "input" : "div",
          )
          field.style.cssText = "position:absolute;top:60px"
          document.getElementById("track")!.append(field)
          if (field instanceof HTMLInputElement) {
            field.value = "typed"
            field.select()
          } else {
            field.contentEditable = "true"
            field.innerHTML = "<b>typed</b>"
            field.focus()
            getSelection()!.selectAllChildren(field)
          }
        }, kind)
        const { text, html } = await clipboard(page)
        assert.equal(text, "typed")
        assert.equal(html.includes("<b"), kind === "editor")
      })

    if (name === "firefox")
      await context.test("a second range outside keeps its HTML", async () => {
        await open(page)
        await select(page, [1, 0], [2, 2])
        await page.evaluate(() => {
          const range = document.createRange()
          range.selectNodeContents(document.getElementById("below")!)
          getSelection()!.addRange(range)
        })
        const { text, html } = await clipboard(page)
        assert.match(text, /ID-1[^]*below/)
        assert.match(html, /below/)
      })

    for (const target of ["document", "window"] as const)
      await context.test(`a copy handler on ${target} wins`, async () => {
        await open(page)
        await select(page, [1, 0], [2, 2])
        await page.evaluate((target) => {
          window[target].addEventListener("copy", (e) => {
            const event = e as ClipboardEvent
            if (event.defaultPrevented) return
            event.clipboardData!.setData("text/plain", "from the app")
            event.clipboardData!.setData("text/html", "<table></table>")
            event.preventDefault()
          })
        }, target)
        // The second copy finds the layer's handler already added.
        for (let i = 0; i < 2; i++) {
          await select(page, [1, 0], [2, 2])
          const { text, html } = await clipboard(page)
          assert.equal(text, "from the app")
          assert.match(html, /<table>/)
        }
      })

    await context.test(
      "a drag that selects no text keeps the clipboard",
      async () => {
        await open(page)
        await select(page, [1, 0], [2, 2])
        const before = await clipboard(page)
        const selectRows = (html: string) =>
          page.evaluate((html) => {
            const track = document.getElementById("track")!
            for (const row of track.querySelectorAll(".row")) row.remove()
            for (let i = 0; i < 6; i++) {
              const row = document.createElement("div")
              row.className = "row"
              row.style.cssText = `position:absolute;top:${i * 20}px;height:20px;width:100%`
              row.setHTMLUnsafe(html)
              track.append(row)
            }
            const rows = track.querySelectorAll(".row")
            getSelection()!.setBaseAndExtent(rows[1], 0, rows[4], 1)
          }, html)
        for (const html of [
          "<i></i>",
          "\n  <i></i>\n",
          "<input type=hidden value=a>",
          "<input type=checkbox><svg><path d='M0 0h9v9z' /></svg>",
        ]) {
          await selectRows(html)
          assert.deepEqual(await clipboard(page), before, html)
        }
        for (const html of [
          "<img alt=''>",
          "<input value=a>",
          "<pre>  </pre>",
          "<div><template shadowrootmode=open>a</template></div>",
          "<x-cell><template shadowrootmode=closed>a</template></x-cell>",
        ]) {
          await selectRows(html)
          const isCopied = await page.evaluate(() =>
            document.dispatchEvent(
              new ClipboardEvent("copy", {
                bubbles: true,
                cancelable: true,
                clipboardData: new DataTransfer(),
              }),
            ),
          )
          assert.ok(isCopied, html)
        }
      },
    )

    await context.test("cut leaves it alone", async () => {
      await open(page)
      await select(page, [1, 0], [1, 1])
      const before = await clipboard(page)
      await select(page, [2, 0], [3, 2])
      assert.deepEqual(await clipboard(page, "X"), before)
    })

    await context.test("a destroyed layer stops listening", async () => {
      await page.goto(`${base}test/unit/fixture.html`)
      await page.waitForFunction(() => window.ready)
      const counts = await page.evaluate(() => {
        const listeners = new Set<unknown>()
        const { addEventListener, removeEventListener } = window
        window.addEventListener = (type: string, ...rest: [any, any?]) => {
          if (type === "copy") {
            listeners.add(rest[0])
            rest[1]?.signal?.addEventListener("abort", () =>
              listeners.delete(rest[0]),
            )
          }
          addEventListener.call(window, type, ...rest)
        }
        window.removeEventListener = (type: string, ...rest: [any, any?]) => {
          if (type === "copy") listeners.delete(rest[0])
          removeEventListener.call(window, type, ...rest)
        }
        const scroller = document.getElementById("scroller")!
        const layer = window.lib.createTextLayer({
          container: scroller.firstElementChild as HTMLElement,
          scrollElement: scroller,
          count: 3,
          getText: (i) => `Row ${i}`,
          rowHeight: 20,
        })
        document.dispatchEvent(new ClipboardEvent("copy", { bubbles: true }))
        const live = listeners.size
        layer.destroy()
        return [live, listeners.size]
      })
      assert.deepEqual(counts, [2, 0])
    })

    await context.test("messages in a chat keep their markup", async () => {
      await page.goto(`${base}test/unit/wrap.html`)
      await page.waitForFunction(() => window.ready)
      await page.evaluate(async () => {
        const rows = ["<b>one</b>", '<a href="/two">two</a>', "<p>three</p>"]
        const { layer } = w.makeList(rows.map((row) => w.html(row)))
        await w.frame()
        const from = w.rangeOn(layer.element, "one")
        const to = w.rangeOn(layer.element, "three")
        getSelection()!.setBaseAndExtent(
          from.startContainer,
          from.startOffset,
          to.endContainer,
          to.endOffset,
        )
      })
      const { text, html } = await clipboard(page)
      assert.match(text, /one\s+two\s+three/)
      assert.match(html, /<b[^>]*>one<\/b>[^]*<a[^>]*>two<\/a>[^]*<p/)
    })

    assert.deepEqual(errors, [])
  })
}
