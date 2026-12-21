// The wrapped text layer in real browsers, headless. The fixture's list guesses
// each height until it draws the row, as a virtualizer does.
import assert from "node:assert/strict"
import path from "node:path"
import { after, before, test } from "node:test"
import { build } from "esbuild"
import type { Page } from "playwright"
import { engines } from "./engines.ts"
import { serve } from "../../bench/lib.ts"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

async function open(page: Page, suffix = "") {
  await page.goto(`${base}test/unit/wrap.html${suffix}`)
  await page.waitForFunction(() => window.ready)
}

async function bundle(entry: string, mode: string) {
  const { outputFiles, metafile } = await build({
    entryPoints: [path.join(root, entry)],
    bundle: true,
    format: "esm",
    minify: true,
    write: false,
    metafile: true,
    define: { "process.env.NODE_ENV": JSON.stringify(mode) },
  })
  return { code: outputFiles[0].text, inputs: Object.keys(metafile.inputs) }
}

test("apps that don't import the wrap entry don't bundle it", async () => {
  const { inputs } = await bundle("dist/adapters/react.js", "production")
  assert.deepEqual(
    inputs.filter((file) => file.includes("wrap")),
    [],
  )
})

test("the height check stays out of production bundles", async () => {
  const warning = "tall in the list but"
  const entry = "dist/wrap/index.js"
  assert.ok((await bundle(entry, "development")).code.includes(warning))
  assert.ok(!(await bundle(entry, "production")).code.includes(warning))
})

for (const [name, type] of engines) {
  test(name, async (t) => {
    const browser = await type.launch()
    const page = await browser.newPage({
      viewport: { width: 800, height: 600 },
    })
    const errors: string[] = []
    const warnings: string[] = []
    page.on("pageerror", (e) => errors.push(e.message))
    page.on("console", (message) => {
      if (message.type() === "warning") warnings.push(message.text())
    })
    t.after(() => browser.close())

    await t.test("every letter lines up with the app's text", async () => {
      await open(page)
      const worst = await page.evaluate(async () => {
        const words =
          "wrapping lines of text keep every word beside its own copy "
        const list = w.makeList([
          words.repeat(6),
          w.html(
            `<p>${words} <strong>bold words</strong> and <code>pnpm build</code> ${words}</p><ul><li>${words.repeat(2)}</li><li>short</li></ul>`,
          ),
          "line one\nline two\n\n  indented    and   spaced " + words,
          "مرحبا بالعالم هذا نص طويل يلتف على عدة أسطر ".repeat(5),
          "日本語の長い文章はどこでも折り返すことができます。".repeat(6),
          "averyveryverylongwordwithoutanybreaks".repeat(6),
          "a 👩‍👩‍👧‍👦 family and 🇧🇩 a flag " + words.repeat(2),
        ])
        const out = []
        for (let width = 240; width <= 640; width += 37) {
          w.scroller.style.width = width + "px"
          await w.frame()
          for (const top of [0, 200, 500]) {
            w.scroller.scrollTop = top
            await w.frame()
            list.draw()
            out.push({ width, top, ...w.drift(list) })
          }
        }
        return out.toSorted((a, b) => b.max - a.max)[0]
      })
      assert.ok(worst.count > 100, JSON.stringify(worst))
      assert.ok(worst.max < 0.1, JSON.stringify(worst))
    })

    await t.test(
      "a hidden block keeps its rows out of wrapping and positioning",
      async () => {
        await open(page)
        const styles = await page.evaluate(() => {
          const list = w.makeList(
            Array.from({ length: 300 }, (_, i) =>
              i % 2 ? `row ${i}` : w.html(`<p class="pre">row ${i}</p>`),
            ),
            { rowClass: "box text pre" },
          )
          const read = (selector: string) => {
            const row = list.layer.element.querySelector(selector)!
            const { position, textWrapMode } = getComputedStyle(row)
            const inner = getComputedStyle(row.firstElementChild!)
            return [position, textWrapMode, inner.textWrapMode]
          }
          return {
            shown: read(".fl-block:not([hidden]) > .fl-row"),
            hidden: read(".fl-block[hidden] > .fl-row"),
            spaces: getComputedStyle(
              list.layer.element.querySelector(".fl-block[hidden] > .fl-row")!,
            ).whiteSpaceCollapse,
          }
        })
        assert.deepEqual(styles, {
          shown: ["absolute", "wrap", "wrap"],
          hidden: ["static", "nowrap", "nowrap"],
          spaces: "preserve",
        })
      },
    )

    await t.test("nodes are copied and strings aren't parsed", async () => {
      await open(page)
      const out = await page.evaluate(() => {
        const own = document.createElement("p")
        own.textContent = "still on the page"
        document.body.append(own)
        const cached = w.html("<b>cached</b> fragment")
        const rows = [own, cached, "<img src=x onerror=alert(1)> & <b>text</b>"]
        const list = w.makeList(rows)
        list.layer.update(1)
        const texts = Array.from(
          list.layer.element.querySelectorAll(".fl-row"),
          (row) => row.textContent,
        )
        return {
          texts,
          parent: own.parentNode === document.body,
          images: list.layer.element.querySelectorAll("img").length,
        }
      })
      assert.deepEqual(out, {
        texts: [
          "still on the page",
          "cached fragment",
          "<img src=x onerror=alert(1)> & <b>text</b>",
        ],
        parent: true,
        images: 0,
      })
    })

    await t.test("a node without the wrap option is an error", async () => {
      await open(page)
      const message = await page.evaluate(() => {
        try {
          w.createTextLayer({
            container: w.track,
            scrollElement: w.scroller,
            count: 1,
            getText: () => document.createElement("p"),
          })
        } catch (error) {
          return String(error)
        }
      })
      assert.match(message!, /wrap option/)
    })

    await t.test("a match keeps its word while a reply streams", async () => {
      await open(page)
      const out = await page.evaluate(() => {
        const reply = [
          "The mango",
          " export **fa",
          "ils** because `the",
          " worker` closes.",
          "\n\nA second paragraph",
          " with the end.",
        ]
        const render = (text: string) =>
          w.html(
            text
              .split("\n\n")
              .map(
                (part) =>
                  `<p>${part
                    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
                    .replace(/`(.+?)`/g, "<code>$1</code>")}</p>`,
              )
              .join(""),
          )
        const list = w.makeList(["first", render(reply[0])])
        const range = w.rangeOn(list.layer.element, "mango")
        const seen: string[] = []
        for (let n = 2; n <= reply.length; n++) {
          list.rows[1] = render(reply.slice(0, n).join(""))
          list.layer.update(1)
          list.draw()
          seen.push(range.toString())
        }
        const host = document.createElement("div")
        host.append(list.rows[1] as Node)
        return {
          seen,
          same:
            list.layer.element.querySelectorAll(".fl-row")[1].innerHTML ===
            host.innerHTML,
          drift: w.drift(list).max,
        }
      })
      assert.deepEqual(out.seen, Array(5).fill("mango"))
      assert.ok(out.same)
      assert.ok(out.drift < 0.1, String(out.drift))
    })

    await t.test(
      "an edit above a match moves it without replacing its text",
      async () => {
        await open(page)
        const out = await page.evaluate(() => {
          const list = w.makeList([
            w.html("<p class=a>one</p><p>two mango</p><p>three</p>"),
          ])
          const range = w.rangeOn(list.layer.element, "mango")
          list.rows[0] = w.html(
            "<h2>new</h2><p class=b>one</p><p>two mango</p><p>three</p>",
          )
          list.layer.update(0)
          const html =
            list.layer.element.querySelector<HTMLElement>(".fl-row")!.innerHTML
          return { text: range.toString(), html }
        })
        assert.equal(out.text, "mango")
        assert.equal(
          out.html,
          '<h2>new</h2><p class="b">one</p><p>two mango</p><p>three</p>',
        )
      },
    )

    await t.test(
      "a match survives rows added and removed around it",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          const rows = Array.from({ length: 450 }, (_, i) => `message ${i}`)
          rows[230] = "the mango message"
          const list = w.makeList(rows)
          const range = w.rangeOn(list.layer.element, "mango")
          const row = range.startContainer.parentElement!
          w.reveal(row.parentElement!)
          const add = (at: number, n: number, tag: string) => {
            const added = Array.from({ length: n }, (_, i) => `${tag} ${i}`)
            list.rows.splice(at, 0, ...added)
            list.sizes.splice(at, 0, ...added.map(() => 40))
            list.place()
            list.layer.insert(at, n)
            list.draw()
          }
          const cut = (at: number, n: number) => {
            list.rows.splice(at, n)
            list.sizes.splice(at, n)
            list.place()
            list.layer.remove(at, n)
            list.draw()
          }
          const check = () => ({
            text: range.toString(),
            index: list.layer.rowOf(range.startContainer),
            isConnected: row.isConnected,
            rows:
              Array.from(
                list.layer.element.querySelectorAll(".fl-row"),
                (el) => el.textContent,
              ).join() === list.rows.join(),
          })
          const out = []
          add(0, 3, "early")
          out.push(check())
          add(0, 150, "history")
          out.push(check())
          add(370, 2, "middle")
          out.push(check())
          add(382, 900, "pasted")
          out.push(check())
          cut(383, 1)
          out.push(check())
          cut(300, 80)
          out.push(check())
          cut(0, 250)
          out.push(check())
          add(list.rows.length, 5, "late")
          out.push(check())
          const held = list.layer.stats().groups
          const expected = list.rows.indexOf("the mango message")
          // Once Find moves on and the block is out of view, it can be split.
          w.reveal(list.layer.element.querySelector(".fl-block")!)
          await new Promise((done) => setTimeout(done, 1600))
          w.scroller.scrollTop = 0
          await w.frame()
          const split = list.layer.stats().groups
          return { out, expected, held, split, rows: check().rows }
        })
        for (const step of out.out) {
          assert.equal(step.text, "mango", JSON.stringify(out))
          assert.ok(step.rows && step.isConnected, JSON.stringify(out))
        }
        assert.equal(out.out.at(-1)!.index, out.expected)
        assert.ok(out.rows, "the split keeps every row in order")
        assert.ok(out.split >= out.held + 8, `${out.held} to ${out.split}`)
      },
    )

    await t.test(
      "a match deep in a message taller than the window stays in view",
      async () => {
        await open(page)
        const out = await page.evaluate(async () => {
          const filler = "a long message goes on and on for many lines "
          const rows = Array.from({ length: 400 }, (_, i) => `message ${i}`)
          rows[250] = filler.repeat(120) + "the mango word " + filler.repeat(30)
          const list = w.makeList(rows)
          const range = w.rangeOn(list.layer.element, "mango")
          const block = range.startContainer.parentElement!.parentElement!
          w.reveal(block)
          const measured = list.sizes[250]
          w.select(range)
          const box = range.getBoundingClientRect()
          w.scroller.scrollTop += box.top - 150
          await w.frame()
          await w.frame()
          const row = list.drawn.get(250)
          const own = row && w.rangeOn(row, "mango").getBoundingClientRect()
          const { x, y } = range.getBoundingClientRect()
          return {
            measured,
            isInView: w.isInView(range),
            off: own && Math.max(Math.abs(own.x - x), Math.abs(own.y - y)),
          }
        })
        assert.ok(out.measured > 2000, JSON.stringify(out))
        assert.ok(out.isInView, JSON.stringify(out))
        assert.ok(out.off! < 0.1, JSON.stringify(out))
      },
    )

    await t.test(
      "a match the browser leaves out of view is centered",
      async () => {
        for (const suffix of ["", "?apple"]) {
          await open(page, suffix)
          const isInView = await page.evaluate(async () => {
            const filler = "a long message goes on and on for many lines "
            const rows = Array.from({ length: 300 }, (_, i) => `message ${i}`)
            rows[250] = filler.repeat(120) + "the mango word " + filler
            const list = w.makeList(rows)
            const range = w.rangeOn(list.layer.element, "mango")
            w.select(range)
            w.reveal(range.startContainer.parentElement!.parentElement!)
            await w.frame()
            await w.frame()
            return w.isInView(range)
          })
          assert.ok(isInView, suffix)
        }
      },
    )

    await t.test("app search lands on a match in a tall message", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        const filler = "words ".repeat(2000)
        const list = w.makeList([
          "first",
          w.html(`<p>${filler}<b>man</b>go ${filler}</p>`),
        ])
        w.scroller.scrollTop = 100
        await w.frame()
        const start = filler.length
        const range = list.layer.select(1, 0, start, start + 5)!
        await w.frame()
        const { row } = { row: list.layer.rowOfSelection() }
        const before = getSelection()!.toString()
        list.layer.focusRow(1)
        return {
          text: range.toString(),
          startsIn: range.startContainer.parentElement!.localName,
          row,
          before,
          after: getSelection()!.toString(),
          isInView: w.isInView(range),
          hasFocus: document.activeElement!.className,
        }
      })
      assert.deepEqual(out, {
        text: "mango",
        startsIn: "b",
        row: 1,
        before: "mango",
        after: name === "webkit" ? "" : "mango",
        isInView: true,
        hasFocus: "fl-block",
      })
    })

    await t.test(
      "text can be selected, and a class can let clicks through",
      async () => {
        await open(page)
        await page.evaluate(() => {
          w.makeList([
            "select these words",
            w.html('<a href="#there">a link</a>'),
            "third message",
          ])
        })
        const at = async (word: string) =>
          page.evaluate((word) => {
            const { x, y, width, height } = w
              .rangeOn(document.querySelector(".fl-layer")!, word)
              .getBoundingClientRect()
            return [x + width / 2, y + height / 2] as const
          }, word)
        await page.mouse.dblclick(...(await at("these")))
        assert.equal(
          await page.evaluate(() => getSelection()!.toString().trim()),
          "these",
        )
        await page.mouse.click(...(await at("link")))
        assert.equal(await page.evaluate(() => location.hash), "#there")
        await page.addStyleTag({
          content: "@layer app { .text { pointer-events: none } }",
        })
        const target = await page.evaluate(
          ([x, y]) => document.elementFromPoint(x, y)!.className,
          await at("third"),
        )
        assert.equal(target, "app-row")
      },
    )

    await t.test("copy includes skipped rows in either direction", async () => {
      await open(page)
      const failures = await page.evaluate(() => {
        const rows = Array.from({ length: 10000 }, (_, i) => `message ${i}.`)
        const { layer } = w.makeList(rows, { overscan: 0 })
        const all = layer.element.querySelectorAll(".fl-row")
        const selection = getSelection()!
        const failures = []
        for (const n of [10, 499, 500, 501, 502, 700, 1000, 10000]) {
          const first = all[0].firstChild!
          const last = all[n - 1].firstChild!
          const expected = rows.slice(0, n).join("\n").slice(2, -1)
          for (const backward of [false, true]) {
            if (backward)
              selection.setBaseAndExtent(last, rows[n - 1].length - 1, first, 2)
            else
              selection.setBaseAndExtent(first, 2, last, rows[n - 1].length - 1)
            layer.sync()
            const event = new ClipboardEvent("copy", {
              bubbles: true,
              cancelable: true,
              clipboardData: new DataTransfer(),
            })
            document.body.dispatchEvent(event)
            if (
              !event.defaultPrevented ||
              event.clipboardData?.getData("text/plain") !== expected
            )
              failures.push([n, backward])
          }
        }
        return failures
      })
      assert.deepEqual(failures, [])
    })

    await t.test(
      "copy keeps Markdown breaks and escapes plain text",
      async () => {
        await open(page)
        const out = await page.evaluate(() => {
          const rows: (string | Node)[] = Array(20).fill("middle")
          rows[0] = w.html("<strong>first</strong>")
          rows[1] = "<em>literal</em>"
          rows[2] = w.html("<p>one<br>two</p><p>three</p>")
          const { layer } = w.makeList(rows)
          const range = w.rangeOn(layer.element, "irst")
          range.setEnd(
            layer.element.querySelectorAll(".fl-row")[19].firstChild!,
            3,
          )
          w.select(range)
          const event = new ClipboardEvent("copy", {
            cancelable: true,
            clipboardData: new DataTransfer(),
          })
          document.dispatchEvent(event)
          return [
            event.clipboardData?.getData("text/plain"),
            event.clipboardData?.getData("text/html"),
          ]
        })
        assert.equal(
          out[0],
          "irst\n<em>literal</em>\none\ntwo\n\nthree\n" +
            "middle\n".repeat(16) +
            "mid",
        )
        assert.match(out[1]!, /<strong[^>]*>irst<\/strong>/)
        assert.ok(out[1]?.includes("&lt;em&gt;literal&lt;/em&gt;"))
      },
    )

    await t.test(
      "Select All from a row reaches the last hidden block",
      async () => {
        await open(page)
        await page.evaluate(() => {
          const { layer } = w.makeList(
            Array.from({ length: 700 }, (_, i) => `row ${i}`),
          )
          layer.focusRow(0)
          getSelection()!.collapse(
            layer.element.querySelector(".fl-row")!.firstChild,
            1,
          )
        })
        await page.keyboard.press("ControlOrMeta+a")
        const text = await page.evaluate(() => {
          const event = new ClipboardEvent("copy", {
            cancelable: true,
            clipboardData: new DataTransfer(),
          })
          document.dispatchEvent(event)
          return event.clipboardData?.getData("text/plain")
        })
        assert.equal(
          text,
          Array.from({ length: 700 }, (_, i) => `row ${i}`).join("\n"),
        )
      },
    )

    await t.test(
      "copy leaves visible, mixed, handled and field selections alone",
      async () => {
        await open(page)
        const results = await page.evaluate(() => {
          const { layer } = w.makeList(Array(200).fill("text"))
          const all = layer.element.querySelectorAll(".fl-row")
          function copy(end: Node, handled = false) {
            getSelection()!.setBaseAndExtent(all[0].firstChild!, 1, end, 2)
            const event = new ClipboardEvent("copy", {
              cancelable: true,
              clipboardData: new DataTransfer(),
            })
            if (handled) event.preventDefault()
            document.dispatchEvent(event)
            return [event.defaultPrevented, event.clipboardData?.types.length]
          }
          const outside = document.createTextNode("outside")
          document.body.append(outside)
          const input = document.createElement("input")
          document.body.append(input)
          const last = all[199].firstChild!
          const out = [
            copy(all[1].firstChild!),
            copy(outside),
            copy(last, true),
          ]
          input.focus()
          out.push(copy(last))
          return out
        })
        assert.deepEqual(results, [
          [false, 0],
          [false, 0],
          [true, 0],
          [false, 0],
        ])
      },
    )

    await t.test(
      "copy keeps rendered boundaries and drops unselectable content",
      async () => {
        await open(page)
        const result = await page.evaluate(() => {
          const rows: (string | Node)[] = Array(150).fill("word")
          rows[120] = w.html(
            "<p>one</p>\n<p>soft\nwrapped   text</p><ul><li>a<ul><li>b</li></ul></li></ul><table><tbody><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></tbody></table>",
          )
          rows[121] = w.html(
            '<span onclick="void 0">shown</span><span style="display:none">secret</span><span style="user-select:none;-webkit-user-select:none">ignore</span><style>.unused{}</style><img onerror="void 0">',
          )
          const { layer } = w.makeList(rows)
          const all = layer.element.querySelectorAll(".fl-row")
          getSelection()!.setBaseAndExtent(all[0], 0, all[149], 1)
          const event = new ClipboardEvent("copy", {
            cancelable: true,
            clipboardData: new DataTransfer(),
          })
          document.dispatchEvent(event)
          return [
            event.clipboardData!.getData("text/plain").slice(600, -140),
            event.clipboardData!.getData("text/html"),
          ]
        })
        assert.equal(
          result[0],
          "one\n\nsoft wrapped text\n\na\nb\nA\tB\nC\tD\nshown",
        )
        assert.doesNotMatch(
          result[1],
          /secret|ignore|unused|onclick|onerror|<img/,
        )
      },
    )

    await t.test(
      "Select All on another control leaves the page selection native",
      async () => {
        await open(page)
        const canceled = await page.evaluate(() => {
          const { layer } = w.makeList(Array(300).fill("word"))
          const button = document.createElement("button")
          document.body.append(button)
          button.focus()
          getSelection()!.collapse(
            layer.element.querySelector(".fl-row")!.firstChild,
            1,
          )
          const event = new KeyboardEvent("keydown", {
            key: "a",
            metaKey: true,
            ctrlKey: true,
            cancelable: true,
            bubbles: true,
          })
          button.dispatchEvent(event)
          return event.defaultPrevented
        })
        assert.equal(canceled, false)
      },
    )

    await t.test(
      "copy respects row styles and rendered block boundaries",
      async () => {
        await open(page)
        const out = await page.evaluate(() => {
          const sheet = document.createElement("style")
          sheet.textContent =
            ".skip{user-select:none;-webkit-user-select:none}.omit{display:none}"
          document.head.append(sheet)
          const rows: (string | Node)[] = Array(150).fill("word")
          rows[120] = "secret"
          rows[121] = "omit"
          rows[122] = w.html("line1\nline2 <a>link</a>\nline3")
          rows[123] = w.html(
            "<section>a</section><section>b</section><details><summary>more</summary>secret</details><svg><title>secret</title></svg><canvas>secret</canvas><textarea>secret</textarea>",
          )
          const { layer } = w.makeList(rows, {
            getRowClass: (i) =>
              ({ 120: "skip", 121: "omit", 122: "pre" })[i] ?? "box text",
          })
          const all = layer.element.querySelectorAll(".fl-row")
          getSelection()!.setBaseAndExtent(all[0], 0, all[149], 1)
          const event = new ClipboardEvent("copy", {
            cancelable: true,
            clipboardData: new DataTransfer(),
          })
          document.dispatchEvent(event)
          return [
            event.clipboardData!.getData("text/plain").slice(600, -130),
            event.clipboardData!.getData("text/html"),
          ]
        })
        assert.equal(out[0], "line1\nline2 link\nline3\na\nb\nmore")
        assert.doesNotMatch(out[1], /secret|omit/)
        assert.match(out[1], /white-space-collapse: ?preserve/)
      },
    )

    await t.test("rows in a selection stay when they scroll away", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        const list = w.makeList(
          Array.from({ length: 200 }, (_, i) => `message ${i}.`),
        )
        const { element } = list.layer
        const range = w.rangeOn(element, "message 0.")
        const end = w.rangeOn(element, "message 5.")
        range.setEnd(end.endContainer, end.endOffset)
        w.select(range)
        w.scroller.scrollTop = 3000
        await w.frame()
        return getSelection()!
          .toString()
          .match(/message \d+\./g)
      })
      assert.deepEqual(
        out,
        Array.from({ length: 6 }, (_, i) => `message ${i}.`),
      )
    })

    await t.test("selections in inputs and shadow roots stay", async () => {
      await open(page)
      const out = await page.evaluate(async () => {
        w.makeList(["one", "two"])
        const input = document.createElement("input")
        input.value = "typed text"
        const host = document.createElement("div")
        document.body.append(input, host)
        const text = document.createElement("p")
        text.textContent = "shadow text"
        host.attachShadow({ mode: "open" }).append(text)
        input.focus()
        input.select()
        await w.frame()
        await w.frame()
        const typed = [input.selectionStart, input.selectionEnd]
        input.blur()
        getSelection()!.selectAllChildren(text)
        await w.frame()
        await w.frame()
        const { type } = getSelection()!
        text.replaceChildren(new Image(20, 20))
        getSelection()!.selectAllChildren(text)
        await w.frame()
        await w.frame()
        return { typed, type, imageType: getSelection()!.type }
      })
      assert.deepEqual(out, {
        typed: [0, 10],
        type: "Range",
        imageType: "Range",
      })
    })

    await t.test(
      "a destroyed layer leaves no listener on the document",
      async () => {
        await open(page)
        const left = await page.evaluate(() => {
          const live: string[] = []
          const add = document.addEventListener
          const remove = document.removeEventListener
          document.addEventListener = (...args: unknown[]) => {
            live.push(String(args[0]))
            Reflect.apply(add, document, args)
          }
          document.removeEventListener = (...args: unknown[]) => {
            const at = live.indexOf(String(args[0]))
            if (at >= 0) live.splice(at, 1)
            Reflect.apply(remove, document, args)
          }
          const options = {
            container: w.track,
            scrollElement: w.scroller,
            count: 10,
            getText: (i: number) => `row ${i}`,
          }
          for (const extra of [{}, { groupSize: 1 }, { wrap: w.wrapText }])
            w.createTextLayer({ ...options, ...extra }).destroy()
          return live
        })
        assert.deepEqual(left, [])
      },
    )

    await t.test(
      "a row taller or shorter than the app's warns once",
      async () => {
        await open(page)
        warnings.length = 0
        await page.evaluate(() => {
          w.makeList([
            "fine",
            w.html("<p>a <strong>bold</strong> line</p><p>and another</p>"),
            "also fine",
          ])
        })
        await page.waitForTimeout(800)
        assert.deepEqual(warnings, [])

        await page.evaluate(() => {
          const list = w.makeList(
            [
              "fine",
              w.html("<p>a <strong>bold</strong> line</p><p>and another</p>"),
            ],
            {
              getText: (i: number) => (i ? "a bold line and another" : "fine"),
            },
          )
          setTimeout(() => list.layer.sync(), 700)
        })
        await page.waitForTimeout(1600)
        assert.equal(warnings.length, 1, warnings.join("\n"))
        assert.match(warnings[0], /row 1 is \d+px tall in the list but \d+px/)
      },
    )

    await t.test(
      "WebKit path lays out a block revealed without a selection",
      async () => {
        await open(page, "?apple")
        const out = await page.evaluate(async () => {
          const list = w.makeList(
            Array.from({ length: 400 }, (_, i) => `message ${i}.`),
          )
          const block = list.layer.element.children[2] as HTMLElement
          w.reveal(block)
          const tops = new Set(
            Array.from(
              block.children,
              (row) => row.getBoundingClientRect().top,
            ),
          )
          const start = block.getBoundingClientRect().top
          const top = w.scroller.getBoundingClientRect().top
          await new Promise((done) => setTimeout(done, 2000))
          return {
            tops: tops.size,
            isBelow: start > top + 1000,
            isHiddenLater: block.hasAttribute("hidden"),
          }
        })
        assert.deepEqual(out, { tops: 100, isBelow: true, isHiddenLater: true })
      },
    )

    await t.test(
      "WebKit path reveals a match selected without an event",
      async () => {
        await open(page, "?apple")
        const out = await page.evaluate(async () => {
          const rows: (number | undefined)[] = []
          const list = w.makeList(
            Array.from({ length: 400 }, (_, i) => `message ${i}.`),
            { onReveal: ({ row }) => rows.push(row) },
          )
          const range = w.rangeOn(list.layer.element, "message 250.")
          w.select(range)
          await w.frame()
          await w.frame()
          return { rows, isInView: w.isInView(range) }
        })
        assert.deepEqual(out, { rows: [250], isInView: true })
      },
    )

    await t.test("select counts from the start of a cell", async () => {
      await open(page)
      const text = await page.evaluate(() => {
        const cells = ["aaa bbb", "hello mango"]
        const list = w.makeList([cells.join("\t")], {
          getText: () => cells,
        })
        return list.layer.select(0, 1, 6, 11)!.toString()
      })
      assert.equal(text, "mango")
    })

    await t.test(
      "the TanStack adapter only resizes rows it can address by index",
      async () => {
        await open(page)
        const calls = await page.evaluate(async () => {
          const url = "/dist/adapters/tanstack-virtual.js"
          const { createTanstackTextLayer } = await import(url)
          function countResizes(old: object, options: object) {
            const container = document.createElement("div")
            w.track.append(container)
            let calls = 0
            const { layer, destroy } = createTanstackTextLayer(
              {
                options: { count: 300 },
                scrollElement: w.scroller,
                measurementsCache: Array.from({ length: 300 }, (_, i) => ({
                  start: i * 90,
                  size: 90,
                })),
                getTotalSize: () => 27000,
                scrollToIndex() {},
                resizeItem: () => calls++,
                ...old,
              },
              {
                container,
                wrap: w.wrapText,
                getText: (i: number) => `message ${i}`,
                ...options,
              },
            )
            w.reveal(layer.element.children[2])
            destroy()
            container.remove()
            return calls
          }
          return {
            current: countResizes({}, {}),
            fixed: countResizes({}, { rowHeight: 90 }),
            old: countResizes({ measureElementCache: new Map() }, {}),
          }
        })
        assert.deepEqual(calls, { current: 100, fixed: 0, old: 0 })
      },
    )

    await t.test("a shadow root gets its own styles", async () => {
      await open(page)
      const position = await page.evaluate(() => {
        const host = document.createElement("div")
        document.body.append(host)
        const shadow = host.attachShadow({ mode: "open" })
        shadow.innerHTML =
          '<div style="position:relative;height:100px;overflow:auto"><div style="position:relative"></div></div>'
        const scroller = shadow.firstElementChild as HTMLElement
        const layer = w.createTextLayer({
          container: scroller.firstElementChild as HTMLElement,
          scrollElement: scroller,
          count: 2,
          wrap: w.wrapText,
          getText: (i) => `shadow ${i}`,
          rowHeight: 20,
        })
        const { position, textWrapMode } = getComputedStyle(
          layer.element.querySelector(".fl-row")!,
        )
        layer.destroy()
        return { position, textWrapMode, left: scroller.textContent }
      })
      assert.deepEqual(position, {
        position: "absolute",
        textWrapMode: "wrap",
        left: "",
      })
    })

    await t.test("no page errors", () => assert.deepEqual(errors, []))
  })
}
