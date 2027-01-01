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

async function copied(page: Page) {
  await page.keyboard.press("ControlOrMeta+c")
  await page.evaluate(() => {
    const field = document.createElement("textarea")
    document.body.append(field)
    field.focus({ preventScroll: true })
  })
  await page.keyboard.press("ControlOrMeta+v")
  return page.evaluate(() => document.querySelector("textarea")!.value)
}

async function copyAll(
  page: Page,
  count: number,
  around: "" | "prepend" | "append",
  at: number,
) {
  await open(page)
  await page.evaluate(
    async ({ count, around, at }) => {
      const isBlank = (i: number) => count < 100 && (i === 0 || i === count - 1)
      w.track.style.height = `${count * 20}px`
      w.createTextLayer({
        container: w.track,
        scrollElement: w.scroller,
        count,
        wrap: w.wrapText,
        getText: (i) => (isBlank(i) ? "" : `row ${i}.`),
        rowHeight: 20,
      })
      if (around) document.body[around]("around")
      w.scroller.scrollTop = at * count * 20
      await w.frame()
    },
    { count, around, at },
  )
  await page.keyboard.press("ControlOrMeta+a")
  return (await copied(page)).match(/row \d+\./g) ?? []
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
      "a longer chat doesn't slow down a growing reply",
      { skip: name === "webkit" },
      async () => {
        const time = async (count: number, isList: boolean) => {
          await open(page)
          return page.evaluate(
            async ([count, isList]) => {
              const { layer } = w.makeList(
                Array.from({ length: count }, (_, i) =>
                  w.html(`<ul><li>message ${i}</li></ul>`),
                ),
              )
              await w.frame()
              const reply = layer.element.querySelector(".fl-row")!
              const { style } = layer.element
              const height = parseFloat(style.height)
              const times = Array.from({ length: 5 }, () => {
                const start = performance.now()
                for (let i = 0; i < 50; i++) {
                  if (!isList) style.height = `${height + (i % 2)}px`
                  else if (i % 2) reply.lastChild!.remove()
                  else reply.append(w.html("<ul><li>more</li></ul>"))
                  void layer.element.offsetHeight
                }
                return performance.now() - start
              })
              return Math.min(...times)
            },
            [count, isList] as const,
          )
        }
        for (const isList of [false, true]) {
          const short = await time(1000, isList)
          const long = await time(10_000, isList)
          assert.ok(long < short * 4 + 10, `${long} ms, not ${short} ms`)
        }
      },
    )

    await t.test("lays out hidden blocks once find opens", async () => {
      await open(page)
      const result = await page.evaluate(() => {
        let now = 0
        let cost = 0
        let id = 0
        let tasks = new Map<number, IdleRequestCallback>()
        let read: Element[] = []
        performance.now = () => now
        window.requestIdleCallback = (task) => {
          tasks.set(++id, task)
          return id
        }
        window.cancelIdleCallback = (id) => void tasks.delete(id)
        const { get } = Object.getOwnPropertyDescriptor(
          HTMLElement.prototype,
          "offsetHeight",
        )!
        Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
          get() {
            if (this.matches(".fl-block[hidden]>.fl-row")) {
              read.push(this.parentElement)
              now += cost
            }
            return get!.call(this)
          },
        })
        const idle = (left: number) => {
          const ready = tasks
          tasks = new Map()
          for (const task of ready.values())
            task({ didTimeout: false, timeRemaining: () => left })
        }
        const drain = () => {
          for (let i = 0; tasks.size && i < 1000; i++) idle(50)
          return tasks.size
        }
        const press = (key: string, ctrlKey = false) => {
          read = []
          document.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey }))
          return tasks.size
        }
        const { layer } = w.makeList(
          Array.from({ length: 1000 }, (_, i) => `message ${i}`),
        )
        const missed = () =>
          Array.from(
            layer.element.querySelectorAll(".fl-block[hidden]"),
          ).filter((block) => block.firstChild && !read.includes(block)).length

        const early = [tasks.size, press("f"), press("c", true)]
        const pressed = [press("F3"), press("g", true), press("f", true)]
        const waiting = missed()
        const left = [drain(), missed()]

        cost = 5
        press("f", true)
        idle(50)
        const step = read.length
        layer.remove(500, 300)
        layer.insert(400, 1)
        layer.insert(701, 299)
        const edited = [drain(), missed()]

        press("f", true)
        idle(50)
        layer.reset(900)
        const reset = [drain(), missed()]

        press("f", true)
        layer.element.querySelector(".fl-block[hidden]")!.replaceChildren()
        const empty = [drain(), missed()]

        cost = 20
        press("f", true)
        for (let i = 0; i < 100; i++) idle(12)
        const busy = [read.length, tasks.size]
        now += 5000
        idle(12)
        const ended = [read.length, tasks.size]

        press("f", true)
        layer.destroy()
        const destroyed = [tasks.size, press("f", true)]
        return {
          early,
          pressed,
          waiting,
          left,
          step,
          edited,
          reset,
          empty,
          busy,
          ended,
          destroyed,
        }
      })
      assert.deepEqual(result.early, [0, 0, 0])
      assert.deepEqual(result.destroyed, [0, 0])
      if (name !== "chromium") {
        assert.deepEqual(result.pressed, [0, 0, 0])
        return
      }
      assert.deepEqual(result.pressed, [1, 1, 1])
      assert.ok(result.waiting > 5, `${result.waiting} blocks`)
      assert.deepEqual(result.left, [0, 0])
      assert.equal(result.step, 2)
      assert.deepEqual(result.edited, [0, 0])
      assert.deepEqual(result.reset, [0, 0])
      assert.deepEqual(result.empty, [0, 0])
      assert.deepEqual(result.busy, [1, 1])
      assert.deepEqual(result.ended, [1, 0])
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

    await t.test("rows in view stay open inside a scaled page", async () => {
      await open(page)
      const missing = await page.evaluate(async () => {
        document.body.style.zoom = "0.8"
        const rows = Array.from({ length: 400 }, (_, i) => `row ${i} end`)
        const list = w.makeList(rows)
        const out: number[] = []
        for (const top of [4000, 12000]) {
          w.scroller.scrollTop = top
          await new Promise((r) => setTimeout(r, 100))
          for (const i of list.drawn.keys()) {
            const box = w
              .rangeOn(list.layer.element, `row ${i} end`)
              .getBoundingClientRect()
            const app = list.drawn.get(i)!.getBoundingClientRect()
            if (box.top < app.top - 1 || box.bottom > app.bottom + 1)
              out.push(i)
          }
        }
        return out
      })
      assert.deepEqual(missing, [])
    })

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

    await t.test("only media near the view downloads", async () => {
      await open(page)
      const asked = new Set<string>()
      await page.route("**/media/**", (route) => {
        asked.add(route.request().url().split("/media/")[1])
        return route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"/>',
        })
      })
      const out = await page.evaluate(async () => {
        const media = [
          (src: string) => `<img loading="eager" src="${src}">`,
          (src: string) => `<img srcset="${src} 1x">`,
          (src: string) => `<picture><source srcset="${src}"><img></picture>`,
          (src: string) => `<iframe src="${src}"></iframe>`,
        ]
        const row = (i: number, name = "row") =>
          w.html(
            `<p>${name} ${i} ${media[i % 4](`/media/${name}-${i}`)}</p><p>end</p>`,
          )
        const own = document.createElement("div")
        own.append(row(0, "own"))
        const rows: Node[] = Array.from({ length: 400 }, (_, i) => row(i))
        w.track.style.height = "40000px"
        const layer = w.createTextLayer({
          container: w.track,
          scrollElement: w.scroller,
          count: 400,
          wrap: w.wrapText,
          getText: (i) => rows[i],
          rowHeight: 100,
        })
        const last = layer.element.querySelectorAll(".fl-row")[399]
        rows[398] = row(398, "edited")
        layer.update(398)
        rows[399] = own
        layer.update(399)
        const end = w.rangeOn(last, "end")
        const image = last.querySelector("img")
        own.lastElementChild!.append(" more")
        layer.update(399)
        own.prepend(document.createElement("h2"))
        layer.update(399)
        await new Promise((r) => setTimeout(r, 500))
        return {
          text: end.toString(),
          isSameImage: last.querySelector("img") === image,
          own: own.querySelector("img")!.loading,
        }
      })
      await page.unroute("**/media/**")
      assert.ok(asked.delete("own-0"), "the app's own image loads")
      assert.ok(asked.has("row-0"), "the image in view loads")
      assert.ok(asked.size < 60, `${asked.size} downloads`)
      assert.ok(!asked.has("edited-398"))
      assert.deepEqual(out, { text: "end", isSameImage: true, own: "eager" })
    })

    await t.test("updates don't download a reply's video again", async () => {
      await open(page)
      let asked = 0
      await page.route("**/*.mp4", (route) => {
        if (route.request().url().endsWith("clip.mp4")) asked++
        return route.fulfill({ status: 404 })
      })
      const videosSettle = () =>
        page.waitForFunction(() =>
          Array.from(document.querySelectorAll("video")).every(
            (video) => video.error,
          ),
        )
      await page.evaluate(() => {
        const reply = document.createElement("div")
        reply.innerHTML = '<video src="/clip.mp4"></video><p>x</p>'
        const { layer } = w.makeList(["first", reply])
        w.show = () => {
          for (let i = 0; i < 20; i++) {
            reply.lastElementChild!.append(" more")
            layer.update(1)
          }
          const last = document.createElement("video")
          last.src = "/last.mp4"
          document.body.append(last)
        }
      })
      await videosSettle()
      const before = asked
      await page.evaluate(() => w.show!())
      await videosSettle()
      await page.unroute("**/*.mp4")
      assert.ok(before > 0)
      assert.equal(asked - before, 0)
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

    await t.test("Find goes on from before a replaced match", async () => {
      await open(page)
      const out = await page.evaluate(() => {
        const edits = [
          ["<ul><li>one</li></ul>\n<p>say mango</p>\n", "<p>mango now</p>\n"],
          ["<h2>one</h2><p>say mango</p>", "<p>mango now</p><hr>"],
          ["<p>say mango</p>", "<ul><li>one</li><li>mango</li></ul>"],
        ]
        return edits.map(([before, after]) => {
          const list = w.makeList([w.html(before)])
          const row = list.layer.element.querySelector(".fl-row")!
          const match = w.rangeOn(row, "mango")
          list.rows[0] = w.html(after)
          list.layer.update(0)
          const next = w.rangeOn(row, "mango")
          const isBefore =
            match.compareBoundaryPoints(Range.START_TO_START, next) <= 0
          const isCurrent = row.innerHTML === after
          list.layer.destroy()
          return isBefore && isCurrent
        })
      })
      assert.deepEqual(out, [true, true, true])
    })

    await t.test("a match stays when text below it is removed", async () => {
      await open(page)
      const texts = await page.evaluate(() =>
        [
          ["<p>say mango</p><ul><li>one</li></ul>", "<p>say mango now</p>"],
          ["<p>say mango in <em>my</em></p>", "<p>say mango in _my_v</p>"],
        ].map(([before, after]) => {
          const list = w.makeList([w.html(before)])
          const match = w.rangeOn(list.layer.element, "mango")
          list.rows[0] = w.html(after)
          list.layer.update(0)
          const text = match.toString()
          list.layer.destroy()
          return text
        }),
      )
      assert.deepEqual(texts, ["mango", "mango"])
    })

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

    // Selected first, so find-layer centers the match in every engine.
    const landOnMatch = (index: number) =>
      page.evaluateHandle(async (index) => {
        const rows = Array.from({ length: 400 }, (_, i) => `message ${i}.`)
        // Rows at their real height, so the hold corrects nothing yet. A scroll
        // as long as its last correction looks like the list's own.
        const list = w.makeList(rows, { guess: 46 })
        const range = w.rangeOn(list.layer.element, `message ${index}.`)
        w.select(range)
        w.reveal(range.startContainer.parentElement!.parentElement!)
        await w.frame()
        if (!w.isInView(range)) throw new Error("The match isn't in view")
        const grow = (row: number, by: number, scrollBy = 0) => {
          list.sizes[row] += by
          list.place()
          if (scrollBy) w.scroller.scrollTop += scrollBy
          list.layer.measure()
        }
        return { range, grow }
      }, index)

    for (const behavior of ["instant", "smooth"] as const)
      await t.test(
        `the list stays where an ${behavior} app scroll goes after a match`,
        async () => {
          await open(page)
          const list = await landOnMatch(250)
          const left = await list.evaluate(async ({ grow }, behavior) => {
            const { scroller } = w
            const start = scroller.scrollTop
            const target = scroller.scrollHeight - scroller.clientHeight
            let isScrolling = false
            let hasLoaded = false
            scroller.addEventListener("scroll", () => (isScrolling = true))
            scroller.addEventListener("scrollend", () => (isScrolling = false))
            scroller.scrollTo({ top: target, behavior })
            for (let i = 0; i < 600; i++) {
              if (i >= 80 && !isScrolling) break
              grow(399, 2)
              // A picture loads above the match. Before a smooth scroll's first
              // step, the correction for it would cancel the scroll.
              if (!hasLoaded && Math.abs(scroller.scrollTop - start) > 1) {
                grow(100, 30)
                hasLoaded = true
              }
              await new Promise(requestAnimationFrame)
            }
            return target - scroller.scrollTop
          }, behavior)
          assert.ok(Math.abs(left) <= 1, `${left}px short`)
        },
      )

    // Lands on row 45 while the images around it load, and gives each row its
    // new height as its image does.
    async function landNearImages(
      images: number[],
      {
        isClocked = false,
        isStuck = false,
        isLeaving = false,
        style = "",
        suffix = "",
      } = {},
    ) {
      const page = await browser.newPage()
      if (isClocked) await page.clock.install()
      await page.route("**/late/*", async (route) => {
        if (isStuck) return
        const row = Number(route.request().url().split("/late/")[1])
        await new Promise((done) => setTimeout(done, 1500 + (row % 3) * 700))
        if (row === 41) return route.abort()
        return route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="60"/>',
        })
      })
      await open(page, suffix)
      const list = await page.evaluateHandle(
        async ({ images, isPrivate, isApple, isLeaving, style }) => {
          const list = w.makeList(
            Array.from({ length: 80 }, (_, i) =>
              w.html(
                `<p>row ${i}</p>${images.includes(i) ? `<img src="/late/${i}" style="${style}">` : ""}<p>message ${i}.</p>`,
              ),
            ),
          )
          const { element } = list.layer
          const resize = (i: number, by = 0) => {
            const row = w.rangeOn(element, `message ${i}.`).startContainer
              .parentElement!.parentElement!
            list.sizes[i] = row.offsetHeight + 14 + by
            list.place()
            list.layer.measure()
          }
          for (const type of ["load", "error"])
            element.addEventListener(
              type,
              ({ target }) => resize(list.layer.rowOf(target as Node)!),
              true,
            )
          const range = w.rangeOn(element, "message 45.")
          if (!isPrivate) w.select(range)
          w.reveal(element.querySelector(".fl-block")!)
          w.scroller.scrollTop += range.getBoundingClientRect().top - 140
          // WebKit can select the match before it reports the scroll.
          if (isApple) document.dispatchEvent(new Event("selectionchange"))
          if (isLeaving) {
            list.draw()
            w.scroller.dispatchEvent(new Event("wheel"))
          }
          await w.frame()
          const top = () => Math.round(range.getBoundingClientRect().top)
          return { list, range, resize, top }
        },
        {
          images,
          isPrivate: name === "chromium" && !suffix,
          isApple: !!suffix,
          isLeaving,
          style,
        },
      )
      // The list draws its rows again when the landing's scroll event arrives.
      await page.waitForTimeout(100)
      await list.evaluate(({ list }) => list.draw())
      const top = () => list.evaluate(({ top }) => top())
      return { page, list, top }
    }

    await t.test("a match stays put while slow images load", async () => {
      await Promise.all(
        [
          { images: [41, 42, 43, 44] },
          { images: [44, 45] },
          { images: [45, 46] },
          { images: [45], style: "float: left" },
          { images: [44, 45], suffix: "?apple" },
        ].map(async ({ images, ...options }) => {
          const { page, list, top } = await landNearImages(images, options)
          const before = await top()
          const tops: number[] = []
          for (let i = 0; i < 16; i++) {
            await page.waitForTimeout(200)
            // Reads the place the frame paints, after the layer's own observer.
            tops.push(
              await list.evaluate(
                ({ top }) =>
                  new Promise<number>((done) => {
                    const observer = new ResizeObserver(() => {
                      observer.disconnect()
                      done(top())
                    })
                    observer.observe(document.body)
                  }),
              ),
            )
          }
          const loaded = await list.evaluate(
            ({ list }) =>
              Array.from(list.layer.element.querySelectorAll("img")).filter(
                (image) => image.height === 60,
              ).length,
          )
          assert.equal(loaded, images.filter((i) => i !== 41).length)
          assert.deepEqual(
            tops,
            Array(16).fill(before),
            JSON.stringify({ images, ...options }),
          )
          await page.close()
        }),
      )
    })

    await t.test("a match is let go while an image loads", async () => {
      const { page, list, top } = await landNearImages([43, 44], {
        isClocked: true,
        isStuck: true,
      })
      const grow = (by: number, row = 44) =>
        list.evaluate(
          ({ resize, top }, [row, by]) => (resize(row, by), top()),
          [row, by],
        )
      const before = await top()
      await page.clock.runFor(20_000)
      assert.equal(await grow(50), before, "still loading")
      assert.equal(await grow(30, 42), before + 30, "a row without an image")
      assert.equal(
        await grow(70),
        before + 30,
        "loading after another row grew",
      )
      const follows = await list.evaluate(({ list }) => {
        const { scroller } = w
        scroller.scrollTop = 1e6
        list.layer.measure()
        const at = scroller.scrollTop
        return { at, end: scroller.scrollHeight - scroller.clientHeight }
      })
      assert.ok(Math.abs(follows.at - follows.end) <= 1, "the app scrolls")
      await page.close()

      const late = await landNearImages([44], {
        isClocked: true,
        isStuck: true,
      })
      const held = await late.top()
      await late.page.clock.runFor(5000)
      const kept = await late.list.evaluate(({ list, resize, top }) => {
        resize(44, 50)
        w.scroller.scrollTop += 50
        list.layer.measure()
        return top()
      })
      assert.equal(kept, held, "the list makes up for it too")
      await late.page.close()

      for (const [release, target] of [
        ["wheel", "#scroller"],
        ["keydown", "#scroller"],
        ["touchstart", "#scroller"],
        ["pointerdown", "#scroller"],
        ["pointerdown", "body"],
      ]) {
        const { page, list, top } = await landNearImages([44], {
          isClocked: true,
          isStuck: true,
        })
        const before = await top()
        await page.clock.runFor(5000)
        await page.evaluate(
          ([type, target]) =>
            document.querySelector(target)!.dispatchEvent(new Event(type)),
          [release, target],
        )
        const after = await list.evaluate(
          ({ resize, top }) => (resize(44, 50), top()),
        )
        assert.equal(after, before + 50, `${release} on ${target}`)
        await page.close()
      }

      const left = await landNearImages([44], {
        isClocked: true,
        isStuck: true,
        isLeaving: true,
        suffix: "?apple",
      })
      const from = await left.top()
      await left.page.clock.runFor(5000)
      const to = await left.list.evaluate(
        ({ resize, top }) => (resize(44, 50), top()),
      )
      assert.equal(to, from + 50, "a scroll right after the jump")
      await left.page.close()

      const stuck = await landNearImages([44], {
        isClocked: true,
        isStuck: true,
      })
      const start = await stuck.top()
      await stuck.page.clock.runFor(31_000)
      const end = await stuck.list.evaluate(
        ({ resize, top }) => (resize(44, 50), top()),
      )
      assert.equal(end, start + 50, "an image that never loads")
      await stuck.page.close()
    })

    await t.test("an app follows a reply next to a match", async () => {
      for (const index of [394, 398]) {
        await open(page)
        const list = await landOnMatch(index)
        const gaps = await list.evaluate(({ grow }) => {
          const { scroller } = w
          const { scrollHeight, clientHeight } = scroller
          scroller.scrollTop = scrollHeight - clientHeight
          return Array.from({ length: 12 }, () => {
            grow(399, 20, 1e6)
            const { scrollHeight, scrollTop, clientHeight } = scroller
            return Math.round(scrollHeight - scrollTop - clientHeight)
          })
        })
        // Already at the end, the app's first scroll looks like the list's own.
        if (index === 398) gaps.shift()
        assert.deepEqual(gaps, Array(gaps.length).fill(0), `row ${index}`)
      }
    })

    await t.test("an app follows a reply after app search", async () => {
      await open(page)
      const gaps = await page.evaluate(async () => {
        const rows = Array.from({ length: 80 }, (_, i) => `message ${i}.`)
        const list = w.makeList(rows)
        const { scroller } = w
        scroller.scrollTop = 1e6
        await w.frame()
        scroller.scrollTop = 1e6
        await w.frame()
        list.layer.select(78, 0, 0, 7)
        const gap = () =>
          Math.round(
            scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight,
          )
        return Array.from({ length: 6 }, () => {
          const isAtEnd = gap() <= 1
          list.sizes[79] += 20
          list.place()
          if (isAtEnd) scroller.scrollTop = 1e6
          list.layer.measure()
          return gap()
        })
      })
      assert.deepEqual(gaps, Array(6).fill(0))
    })

    await t.test(
      "a match stays held while the list adjusts for measured rows",
      async () => {
        await open(page)
        const list = await landOnMatch(250)
        const [held, ...moves] = await list.evaluate(({ range, grow }) => {
          const top = () => Math.round(range.getBoundingClientRect().top)
          const steps: [number, number, number?][] = [
            [100, 90, 90],
            [101, 60],
            [102, -70, -70],
            [103, -30],
            // This list makes up for the new height after the layer has.
            [107, 500],
            [108, 0, 500],
          ]
          const before = top()
          return [before, ...steps.map((step) => (grow(...step), top()))]
        })
        assert.deepEqual(moves, Array(6).fill(held))
      },
    )

    await t.test(
      "a match stays held when the browser reaches it late",
      async () => {
        await open(page)
        const list = await landOnMatch(250)
        const tops = await list.evaluate(({ range, grow }) => {
          const { scroller } = w
          const end = scroller.scrollTop
          w.reveal(range.startContainer.parentElement!.parentElement!)
          return [900, 500, 0].map((left) => {
            scroller.scrollTop = end - left
            // Runs the layer's listener before a frame can center the match.
            if (left === 900) scroller.dispatchEvent(new Event("scroll"))
            grow(399, 2)
            const { top } = range.getBoundingClientRect()
            grow(100, 50)
            return Math.round(range.getBoundingClientRect().top - top)
          })
        })
        assert.deepEqual(tops, [0, 0, 0])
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

    await t.test("an update only copies the nodes that changed", async () => {
      await open(page)
      const out = await page.evaluate(() => {
        let copies = 0
        customElements.define(
          "finished-part",
          class extends HTMLElement {
            constructor() {
              super()
              copies++
            }
          },
        )
        const reply = document.createElement("div")
        const part = (i: number) => {
          const el = document.createElement("finished-part")
          el.textContent = `part ${i} `
          return el
        }
        for (let i = 0; i < 20; i++) reply.append(part(i))
        const tail = document.createTextNode("tail")
        reply.append(tail)
        document.body.append(reply)
        const list = w.makeList(["first", reply])
        const row = list.layer.element.querySelectorAll(".fl-row")[1]
        copies = 0
        for (let i = 0; i < 10; i++) {
          tail.appendData(" word")
          list.layer.update(1)
        }
        const streaming = copies
        reply.insertBefore(part(20), tail)
        copies = 0
        list.layer.update(1)
        return {
          streaming,
          added: copies,
          same: row.innerHTML === reply.outerHTML,
          kept: reply.isConnected && reply.childNodes.length,
        }
      })
      assert.deepEqual(out, { streaming: 0, added: 1, same: true, kept: 22 })
    })

    await t.test("an update keeps text a custom element renders", async () => {
      await open(page)
      const texts = await page.evaluate(() => {
        customElements.define(
          "user-name",
          class extends HTMLElement {
            static observedAttributes = ["name"]
            attributeChangedCallback(_: string, __: string, name: string) {
              this.append(name)
            }
          },
        )
        const render = (end: string) =>
          w.html(`<p>hi <user-name name="mango"></user-name> ${end}</p>`)
        const reply = document.createElement("div")
        reply.append(render("a"))
        const list = w.makeList([render("a"), reply, "one"])
        list.rows[0] = render("ab")
        reply.lastElementChild!.replaceWith(render("ab"))
        list.rows[2] = render("new")
        for (let i = 0; i < 3; i++) list.layer.update(i)
        const { rows } = list.layer
        return Array.from(
          list.layer.element.querySelectorAll(".fl-row"),
          (row, i) => [
            row.textContent,
            rows.heldText(i) === rows.latestText(i),
          ],
        )
      })
      assert.deepEqual(texts, [
        ["hi mango ab", true],
        ["hi mango ab", true],
        ["hi mango new", true],
      ])
    })

    await t.test("an edit keeps text a custom element writes", async () => {
      await open(page)
      const states = await page.evaluate(() => {
        customElements.define(
          "chat-message",
          class extends HTMLElement {
            connectedCallback() {
              this.textContent = this.getAttribute("text")
            }
          },
        )
        const render = (text: string, end: string) => [
          w.html(`<chat-message text="${text}">\n</chat-message>`),
          document.importNode(
            w.html(`<chat-message text="${text}"></chat-message>`),
            true,
          ).firstChild!,
          w.html(`<p><chat-message text="${text}"></chat-message>${end}</p>`),
        ]
        const list = w.makeList(render("", ""))
        const { layer } = list
        const indexes = [0, 1, 2]
        const isLatest = (i: number) =>
          layer.rows.heldText(i) === layer.rows.latestText(i)
        const parts = () =>
          Array.from(layer.element.querySelectorAll("chat-message"))
        const edits = [
          ["mango", " a"],
          ["mango", " ab"],
          ["kiwi", " ab"],
        ]
        return edits.map(([text, end]) => {
          const before = parts()
          list.rows.splice(0, 3, ...render(text, end))
          const edited = indexes.filter((i) => !isLatest(i))
          for (const i of indexes) layer.update(i)
          return {
            edited,
            texts: Array.from(
              layer.element.querySelectorAll(".fl-row"),
              (row) => row.textContent,
            ),
            kept: parts().filter((part, i) => part === before[i]).length,
            isLatest: indexes.every(isLatest),
          }
        })
      })
      assert.deepEqual(states, [
        {
          edited: [0, 1, 2],
          texts: ["mango", "mango", "mango a"],
          kept: 0,
          isLatest: true,
        },
        {
          edited: [2],
          texts: ["mango", "mango", "mango ab"],
          kept: 3,
          isLatest: true,
        },
        {
          edited: [0, 1],
          texts: ["kiwi", "kiwi", "kiwi ab"],
          kept: 0,
          isLatest: true,
        },
      ])
    })

    await t.test(
      "an edit removes text a custom element was given",
      async () => {
        await open(page)
        const texts = await page.evaluate(() => {
          customElements.define(
            "slot-message",
            class extends HTMLElement {
              connectedCallback() {
                this.attachShadow({ mode: "open" }).innerHTML = "<slot></slot>"
                this.textContent = this.getAttribute("text")
              }
            },
          )
          const edits = [
            [
              "<x-card>secret</x-card>",
              '<slot-message text="a"></slot-message>',
            ],
            ["<x-card></x-card>", '<slot-message text="b"></slot-message>'],
            [
              "<x-card>again</x-card>",
              '<slot-message text="b">c</slot-message>',
            ],
            ["<x-card></x-card>", '<slot-message text="d"></slot-message>'],
          ]
          const list = w.makeList(edits[0].map(w.html))
          const { element, update } = list.layer
          return edits.map((next) => {
            list.rows.splice(0, 2, ...next.map(w.html))
            for (const i of [0, 1]) update(i)
            return Array.from(
              element.querySelectorAll(".fl-row"),
              (row) => row.textContent,
            )
          })
        })
        assert.deepEqual(texts, [
          ["secret", "a"],
          ["", "b"],
          ["again", "b"],
          ["", "d"],
        ])
      },
    )

    await t.test("a shadow root stays while a reply grows", async () => {
      await open(page)
      const out = await page.evaluate(() => {
        let made = 0
        customElements.define(
          "x-chart",
          class extends HTMLElement {
            connectedCallback() {
              made++
              this.attachShadow({ mode: "open" }).innerHTML = "<slot></slot>"
              this.setAttribute("ready", "")
            }
          },
        )
        const list = w.makeList(["thinking"])
        const { layer } = list
        for (const end of ["a", "ab", "abc"]) {
          list.rows[0] = w.html(`<x-chart>\n</x-chart><p>${end}</p>`)
          layer.update(0)
        }
        const streamed = made
        const texts = ["secret", ""].map((text) => {
          list.rows[0] = w.html(`<x-chart ready>${text}</x-chart>`)
          layer.update(0)
          return layer.element.querySelector("x-chart")!.textContent
        })
        list.rows[0] = w.html("<x-typing></x-typing>")
        layer.update(0)
        list.rows[0] = w.html("<x-failed></x-failed>")
        const isSwapSeen = layer.rows.heldText(0) !== layer.rows.latestText(0)
        return { streamed, texts, isSwapSeen }
      })
      assert.deepEqual(out, {
        streamed: 1,
        texts: ["secret", ""],
        isSwapSeen: true,
      })
    })

    await t.test(
      "an image that changes on each read isn't an edit",
      async () => {
        await open(page)
        const isLatest = await page.evaluate(() => {
          let reads = 0
          const list = w.makeList([""], {
            getText: () => w.html(`<img alt="" id="image-${reads++}">`),
          })
          const { rows } = list.layer
          return rows.heldText(0) === rows.latestText(0)
        })
        assert.equal(isLatest, true)
      },
    )

    await t.test("copy includes skipped rows in either direction", async () => {
      await open(page)
      const failures = await page.evaluate(async () => {
        const rows = Array.from({ length: 10000 }, (_, i) => `message ${i}.`)
        const { layer } = w.makeList(rows, { overscan: 0 })
        const all = layer.element.querySelectorAll(".fl-row")
        const selection = getSelection()!
        const reference = document.createElement("div")
        for (const text of rows) {
          const row = document.createElement("div")
          row.textContent = text
          reference.append(row)
        }
        document.body.append(reference)
        const failures = []
        for (const n of [10, 499, 500, 501, 502, 700, 1000, 10000]) {
          const first = all[0].firstChild!
          const last = all[n - 1].firstChild!
          const end = rows[n - 1].length - 1
          selection.setBaseAndExtent(
            reference.firstChild!.firstChild!,
            2,
            reference.children[n - 1].firstChild!,
            end,
          )
          const expected = selection.toString()
          for (const backward of [false, true]) {
            if (backward) selection.setBaseAndExtent(last, end, first, 2)
            else selection.setBaseAndExtent(first, 2, last, end)
            layer.sync()
            const hidden = Array.from(
              layer.element.querySelectorAll("[hidden]"),
            )
            const event = new ClipboardEvent("copy", { cancelable: true })
            document.dispatchEvent(event)
            if (event.defaultPrevented || selection.toString() !== expected)
              failures.push([n, backward])
            await w.frame()
            if (
              hidden.some((el) => !el.hasAttribute("hidden")) ||
              selection.anchorNode !== (backward ? last : first) ||
              selection.focusNode !== (backward ? first : last)
            )
              failures.push([n, "restore"])
          }
        }
        return failures
      })
      assert.deepEqual(failures, [])
    })

    await t.test(
      "copy matches a fully rendered conversation with styled rows and Markdown",
      async () => {
        await open(page)
        const result = await page.evaluate(async () => {
          const style = document.createElement("style")
          style.textContent =
            ".skip{user-select:none;-webkit-user-select:none}.omit{display:none}"
          document.head.append(style)
          const rows: (string | Node)[] = Array(150).fill("word")
          rows[0] = w.html("<strong>first</strong>")
          rows[1] = "<em>literal</em>"
          rows[2] = w.html("<p>one<br>two</p>\n<p>three</p>")
          rows[50] = rows[120] = "omitted"
          rows[121] = "skip"
          rows[122] = w.html("line1\nline2 <a>link</a>\nline3")
          rows[123] = w.html(
            '<section style="display:flex">a</section><section style="display:flex">b</section><header style="display:grid">c</header>d<details open><summary>more</summary>body</details><details><summary>closed</summary>secret</details><svg><title>secret</title></svg><canvas>fallback</canvas><textarea>field</textarea>',
          )
          rows[124] = w.html(
            "<p>soft\nwrapped   text</p><ul><li>a<ul><li>b</li></ul></li></ul><table><tbody><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></tbody></table>",
          )
          rows[125] = w.html(
            '<span>shown</span><span style="display:none">secret</span><span class="skip">ignore</span><style>.unused{}</style>',
          )
          function getRowClass(i: number) {
            return i === 50 || i === 120
              ? "omit"
              : i === 121
                ? "skip"
                : i === 122
                  ? "pre"
                  : "box text"
          }
          const { layer } = w.makeList(rows, { getRowClass })
          const reference = document.createElement("div")
          rows.forEach((content, i) => {
            const row = document.createElement("div")
            row.className = getRowClass(i)
            row.append(
              typeof content === "string" ? content : content.cloneNode(true),
            )
            reference.append(row)
          })
          document.body.append(reference)
          const selection = getSelection()!
          selection.setBaseAndExtent(
            reference.querySelector("strong")!.firstChild!,
            1,
            reference.lastChild!.firstChild!,
            3,
          )
          const expected = selection.toString()
          const all = layer.element.querySelectorAll(".fl-row")
          const match = w.rangeOn(all[2], "three")
          selection.setBaseAndExtent(
            all[0].querySelector("strong")!.firstChild!,
            1,
            all[149].firstChild!,
            3,
          )
          const before = w.scroller.scrollTop
          let reveals = 0
          layer.element.addEventListener("beforematch", () => reveals++)
          document.dispatchEvent(new ClipboardEvent("copy"))
          const actual = selection.toString()
          await w.frame()
          return {
            actual,
            expected,
            match: match.toString(),
            reveals,
            scroll: w.scroller.scrollTop - before,
          }
        })
        assert.equal(result.actual, result.expected)
        assert.equal(result.match, "three")
        assert.equal(result.reveals, 0)
        assert.equal(result.scroll, 0)
      },
    )

    await t.test(
      "Select All keeps the whole page and reaches hidden messages",
      async () => {
        await open(page)
        await page.evaluate(() => {
          const { layer } = w.makeList(
            Array.from({ length: 700 }, (_, i) => `row ${i}.`),
          )
          document.body.prepend("before")
          layer.focusRow(0)
          getSelection()!.collapse(
            layer.element.querySelector(".fl-row")!.firstChild,
            1,
          )
        })
        await page.keyboard.press("ControlOrMeta+a")
        const text = await page.evaluate(async () => {
          await w.frame()
          document.dispatchEvent(new ClipboardEvent("copy"))
          return getSelection()!.toString()
        })
        assert.match(text, /before/)
        assert.equal(text.match(/row \d+\./g)?.length, 700)
      },
    )

    await t.test(
      "Select All copies every message when the chat starts or ends the page",
      async () => {
        for (const around of ["", "prepend", "append"] as const)
          for (const at of [0, 0.5, 1]) {
            const rows = await copyAll(page, 2000, around, at)
            const label = `${around} scrolled ${at}`
            assert.equal(rows.length, 2000, label)
            assert.ok(
              rows.every((row, i) => row === `row ${i}.`),
              label,
            )
          }
      },
    )

    await t.test(
      "Select All copies every message when the first and last are blank",
      async () => {
        // One block, so a hidden row is all that's left of each end.
        for (const at of [0, 1]) {
          const rows = await copyAll(page, 60, "", at)
          assert.equal(rows.length, 58, `scrolled ${at}`)
        }
      },
    )

    await t.test(
      "native copy can cross the layer and respects app handlers",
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
            return [
              event.defaultPrevented,
              event.clipboardData?.types.length,
              !!all[199].closest("[hidden]"),
            ]
          }
          const outside = document.createTextNode("outside")
          document.body.append(outside)
          const last = all[199].firstChild!
          const out = [copy(all[1].firstChild!), copy(last, true)]
          out.push(copy(outside))
          return out
        })
        assert.deepEqual(results, [
          [false, 0, true],
          [true, 0, true],
          [false, 0, false],
        ])
      },
    )

    await t.test(
      "copy with a focused checkbox or button includes hidden rows",
      async () => {
        await open(page)
        const counts = await page.evaluate(async () => {
          const { layer } = w.makeList(Array(901).fill("message"))
          const rows = layer.element.querySelectorAll(".fl-row")
          const counts = []
          for (const type of ["checkbox", "button"]) {
            const input = document.createElement("input")
            input.type = type
            document.body.append(input)
            input.focus()
            getSelection()!.setBaseAndExtent(
              rows[0].firstChild!,
              0,
              rows[900].firstChild!,
              7,
            )
            input.dispatchEvent(new ClipboardEvent("copy", { bubbles: true }))
            counts.push(
              getSelection()!
                .toString()
                .match(/message/g)?.length,
            )
            await w.frame()
          }
          return counts
        })
        assert.deepEqual(counts, [901, 901])
      },
    )

    await t.test(
      "text split into inline blocks acts like one text",
      async () => {
        await open(page)
        const out = await page.evaluate(() => {
          const lines = [
            "a line that has to wrap inside a narrow bubble in the list",
            "short",
            "\n\nمرحبا بالعالم هذا نص طويل يلتف على عدة أسطر في القائمة",
            "ends 👩‍💻",
          ]
          const pieces = (from: string[]) =>
            w.html(
              from.map((x) => `<span class="piece">${x}</span>`).join("\n"),
            )
          const style = document.createElement("style")
          style.textContent =
            ".pre{unicode-bidi:plaintext}.piece{display:inline-block;width:100%;unicode-bidi:inherit}"
          document.head.append(style)
          w.scroller.style.width = "300px"
          const list = w.makeList([lines.join("\n"), pieces(lines)], {
            rowClass: "box text pre",
          })
          const [one, split] = list.layer.element.querySelectorAll(".fl-row")
          const read = (row: Element) => {
            const box = row.getBoundingClientRect()
            const place = lines.map((line) => {
              const rect = w.rangeOn(row, line.trim()).getBoundingClientRect()
              return [rect.x - box.x, rect.y - box.y, rect.width, rect.height]
            })
            const range = document.createRange()
            range.setStart(w.rangeOn(row, "bubble").startContainer, 40)
            range.setEnd(...endOf(w.rangeOn(row, "ends")))
            w.select(range)
            const part = getSelection()!.toString()
            getSelection()!.selectAllChildren(row)
            return {
              size: [box.width, box.height],
              place,
              part,
              all: getSelection()!.toString(),
            }
          }
          const endOf = (range: Range) =>
            [range.endContainer, range.endOffset] as const
          const looks = [read(one), read(split)]
          const earlier = Array.from(split.childNodes)
          const match = w.rangeOn(split, "bubble")
          list.rows[1] = pieces([...lines, "one more"])
          list.layer.update(1)
          return {
            looks,
            text: lines.join("\n"),
            kept: earlier.every((node, i) => node === split.childNodes[i]),
            match: match.toString(),
          }
        })
        assert.deepEqual(out.looks[1], out.looks[0])
        assert.equal(out.looks[1].all, out.text)
        assert.ok(out.kept)
        assert.equal(out.match, "bubble")
      },
    )

    await t.test("a textarea keeps its own selection on copy", async () => {
      await open(page)
      const result = await page.evaluate(() => {
        const { layer } = w.makeList(Array(901).fill("message"))
        getSelection()!.selectAllChildren(layer.element)
        const field = document.createElement("textarea")
        field.value = "one two three"
        document.body.append(field)
        field.focus()
        field.setSelectionRange(4, 7)
        const event = new ClipboardEvent("copy", {
          bubbles: true,
          cancelable: true,
        })
        field.dispatchEvent(event)
        return [
          event.defaultPrevented,
          field.value.slice(field.selectionStart, field.selectionEnd),
        ]
      })
      assert.deepEqual(result, [false, "two"])
    })

    await t.test(
      "Select All without a keyboard reaches the last message",
      async () => {
        await open(page)
        const result = await page.evaluate(async () => {
          const { layer } = w.makeList(
            Array.from({ length: 700 }, (_, i) => `row ${i}.`),
          )
          const hidden = Array.from(layer.element.querySelectorAll("[hidden]"))
          document.execCommand("selectAll")
          await w.frame()
          document.dispatchEvent(new ClipboardEvent("copy"))
          const count = getSelection()!
            .toString()
            .match(/row \d+\./g)?.length
          await w.frame()
          return [count, hidden.every((el) => el.hasAttribute("hidden"))]
        })
        assert.deepEqual(result, [700, true])
      },
    )

    await t.test(
      "Select All on another control leaves the page selection native",
      async () => {
        await open(page)
        const result = await page.evaluate(async () => {
          const { layer } = w.makeList(Array(300).fill("word"))
          const button = document.createElement("button")
          document.body.append(button)
          button.focus()
          const text = layer.element.querySelector(".fl-row")!.firstChild!
          getSelection()!.collapse(text, 1)
          const event = new KeyboardEvent("keydown", {
            key: "a",
            metaKey: true,
            ctrlKey: true,
            cancelable: true,
            bubbles: true,
          })
          button.dispatchEvent(event)
          await w.frame()
          return [
            event.defaultPrevented,
            getSelection()!.anchorNode === text,
            layer.element.lastElementChild!.hasAttribute("hidden"),
          ]
        })
        assert.deepEqual(result, [false, true, true])
      },
    )

    await t.test(
      "scrolling during copy keeps the new viewport visible",
      async () => {
        await open(page)
        const hidden = await page.evaluate(async () => {
          const { layer } = w.makeList(Array(700).fill("word"), { guess: 46 })
          const rows = layer.element.querySelectorAll(".fl-row")
          getSelection()!.setBaseAndExtent(rows[0], 0, rows[699], 1)
          document.dispatchEvent(new ClipboardEvent("copy"))
          w.scroller.scrollTop = 46 * 300
          layer.sync()
          await w.frame()
          return !!rows[301].closest("[hidden]")
        })
        assert.equal(hidden, false)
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
          const drop = (type: unknown) => {
            const at = live.indexOf(String(type))
            if (at >= 0) live.splice(at, 1)
          }
          document.addEventListener = (...args: unknown[]) => {
            live.push(String(args[0]))
            const { signal } = (args[2] ?? {}) as AddEventListenerOptions
            signal?.addEventListener("abort", () => drop(args[0]))
            Reflect.apply(add, document, args)
          }
          document.removeEventListener = (...args: unknown[]) => {
            drop(args[0])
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

    for (const [start, size] of [
      [0, 46],
      [undefined, undefined],
    ])
      await t.test(
        `messages show while new ones start at ${start} in the list`,
        async () => {
          await open(page)
          warnings.length = 0
          const seen = await page.evaluate(
            async ([start, size]) => {
              w.track.style.height = `${103 * 46}px`
              const layer = w.createTextLayer({
                container: w.track,
                scrollElement: w.scroller,
                count: 100,
                rowHeight: 46,
                wrap: w.wrapText,
                getText: (i) => (i < 100 ? `message ${i}` : "two\nlines"),
                getRowClass: () => "text pre",
                getRowStart: (i) => (i < 100 ? i * 46 : start!),
                getRowSize: (i) => (i < 100 ? 46 : size!),
              })
              layer.setCount(103)
              const seenAt = async (top: number, rows: number[]) => {
                w.scroller.scrollTop = top
                await w.frame()
                return rows.map((i) => {
                  const y = i * 46 + 20 - w.scroller.scrollTop
                  return layer.rowOf(document.elementFromPoint(20, y)!)
                })
              }
              return [
                await seenAt(46 * 40, [40, 43, 46]),
                await seenAt(46 * 103, [97, 100, 102]),
              ]
            },
            [start, size],
          )
          assert.deepEqual(seen, [
            [40, 43, 46],
            [97, 100, 102],
          ])
          await page.waitForTimeout(800)
          assert.deepEqual(
            warnings.filter((text) => text.includes("px tall")),
            [],
          )
        },
      )

    await t.test(
      "a growing message warns only if the list keeps its old height",
      async () => {
        await open(page)
        warnings.length = 0
        await page.evaluate(async () => {
          const texts = ["fine", "one line"]
          const sizes = [46, 46]
          const layer = w.createTextLayer({
            container: w.track,
            scrollElement: w.scroller,
            count: 2,
            wrap: w.wrapText,
            getText: (i) => texts[i],
            getRowClass: () => "text pre",
            getRowStart: (i) => i * 46,
            getRowSize: (i) => sizes[i],
          })
          const wait = (ms: number) =>
            new Promise((done) => setTimeout(done, ms))
          const grow = () => {
            texts[1] += "\nand another"
            layer.update(1)
          }
          await w.frame()
          layer.sync()
          await wait(400)
          grow()
          await wait(200)
          sizes[1] = 66
          layer.measure()
          await wait(700)
          w.show = () => {
            layer.sync()
            setTimeout(grow, 300)
          }
        })
        assert.deepEqual(warnings, [])
        await page.evaluate(() => w.show!())
        await page.waitForTimeout(1300)
        assert.equal(warnings.length, 1, warnings.join("\n"))
        assert.match(warnings[0], /row 1 is 66px tall in the list but 86px/)
      },
    )

    await t.test(
      "messages keep the app's text size when an iPhone turns",
      { skip: name !== "chromium" },
      async () => {
        for (const [screenWidth, app, expected] of [
          [402, "auto", "100%"],
          [402, "120%", "120%"],
          [820, "auto", "auto"],
        ] as const) {
          await open(page, "?apple")
          const sizes = await page.evaluate(
            async ([screenWidth, app]) => {
              for (const side of ["width", "height"])
                Object.defineProperty(screen, side, { value: screenWidth })
              const { style } = document.documentElement
              style.webkitTextSizeAdjust = app
              const rows = Array.from({ length: 300 }, (_, i) => `message ${i}`)
              const { layer } = w.makeList(rows)
              const sizeOf = (state: string) =>
                getComputedStyle(
                  layer.element.querySelector(`.fl-block${state} .fl-row`)!,
                ).webkitTextSizeAdjust
              await w.frame()
              const sizes = [sizeOf(":not([hidden])"), sizeOf("[hidden]")]
              style.webkitTextSizeAdjust = "130%"
              layer.measure()
              await w.frame()
              return [...sizes, sizeOf(":not([hidden])")]
            },
            [screenWidth, app] as const,
          )
          assert.deepEqual(
            sizes,
            [expected, expected, "130%"],
            `${app}, ${screenWidth}px`,
          )
        }
      },
    )

    await t.test(
      "a chat created in a hidden tab waits to compare heights until it shows",
      async () => {
        await open(page)
        warnings.length = 0
        await page.evaluate(() => {
          Object.defineProperty(document, "hidden", {
            value: true,
            configurable: true,
          })
          const sizes = [90, 90, 90]
          const layer = w.createTextLayer({
            container: w.track,
            scrollElement: w.scroller,
            count: 3,
            wrap: w.wrapText,
            getText: (i) => `message ${i}`,
            getRowStart: (i) => i * 90,
            getRowSize: (i) => sizes[i],
          })
          w.show = () => {
            const row = layer.element.querySelector<HTMLElement>(".fl-row")!
            sizes[0] = sizes[1] = row.offsetHeight + 14
            Object.defineProperty(document, "hidden", { value: false })
            document.dispatchEvent(new Event("visibilitychange"))
          }
        })
        await page.waitForTimeout(700)
        assert.deepEqual(warnings, [])
        await page.evaluate(() => w.show!())
        await page.waitForTimeout(700)
        assert.equal(warnings.length, 1, warnings.join("\n"))
        assert.match(warnings[0], /row 2 is 90px tall/)
      },
    )

    await t.test(
      "WebKit path opens a block in view when nothing is selected",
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
          const box = block.children[50].getBoundingClientRect()
          const view = w.scroller.getBoundingClientRect()
          w.scroller.scrollTop = 0
          await new Promise((done) => setTimeout(done, 2000))
          return {
            tops: tops.size,
            isInView: box.top < view.bottom && box.bottom > view.top,
            isHiddenLater: block.hasAttribute("hidden"),
          }
        })
        assert.deepEqual(out, {
          tops: 100,
          isInView: true,
          isHiddenLater: true,
        })
      },
    )

    await t.test(
      "WebKit's find scrolls to a match in a list that turns text selection off",
      { skip: name !== "webkit" },
      async () => {
        await open(page)
        const result = await page.evaluate(async () => {
          w.scroller.style.webkitUserSelect = "none"
          const { layer } = w.makeList(
            Array.from({ length: 1000 }, (_, i) => `message ${i}.`),
          )
          const isFound = window.find("message 700.")
          for (let i = 0; i < 10; i++) await w.frame()
          return {
            isFound,
            selected: String(getSelection()),
            row: layer.rowOfSelection(),
            hasScrolled: w.scroller.scrollTop > 0,
            isInView: w.isInView(w.rangeOn(layer.element, "message 700.")),
          }
        })
        assert.deepEqual(result, {
          isFound: true,
          selected: "message 700.",
          row: 700,
          hasScrolled: true,
          isInView: true,
        })

        const { x, y } = await page.evaluate(() =>
          w.scroller.getBoundingClientRect().toJSON(),
        )
        await page.mouse.click(x + 20, y + 20)
        assert.equal(
          await page.evaluate(() => String(getSelection())),
          "message 700.",
        )
      },
    )

    await t.test(
      "WebKit's find scrolls the page around a list to its match",
      { skip: name !== "webkit" },
      async () => {
        await open(page)
        const result = await page.evaluate(async () => {
          w.scroller.style.margin = "2000px 0"
          const { layer } = w.makeList(
            Array.from({ length: 1000 }, (_, i) => `message ${i}.`),
          )
          const isFound = window.find("message 700.")
          for (let i = 0; i < 10; i++) await w.frame()
          const match = w.rangeOn(layer.element, "message 700.")
          const { top, bottom } = match.getBoundingClientRect()
          return {
            isFound,
            isInList: w.isInView(match),
            isInWindow: top >= 0 && bottom <= innerHeight,
          }
        })
        assert.deepEqual(result, {
          isFound: true,
          isInList: true,
          isInWindow: true,
        })
      },
    )

    await t.test(
      "a drag in WebKit follows the app's own user-select",
      { skip: name !== "webkit" },
      async () => {
        const on = "#scroller{-webkit-user-select:text}"
        const off = "#scroller{-webkit-user-select:none}"
        const cases: [string, string, boolean][] = [
          [off, "text", false],
          [off, "padding", false],
          [`${off}#track{margin-left:80px}`, "gutter", false],
          [`${off}.text{-webkit-user-select:text}`, "text", true],
          [`${off}.text{-webkit-user-select:text}`, "padding", true],
          [`${off}.text p{-webkit-user-select:text}`, "padding", true],
          [on, "text", true],
          [on, "padding", true],
        ]
        for (const [content, from, isSelected] of cases) {
          await open(page)
          await page.addStyleTag({ content })
          const { x, y } = await page.evaluate(() => {
            const rows = Array.from({ length: 20 }, () =>
              w.html("<p>message</p>"),
            )
            const { layer } = w.makeList(rows)
            document.body.append("text below the list")
            const row = layer.element.querySelectorAll(".fl-row")[1]
            return w.rangeOn(row, "message").getBoundingClientRect().toJSON()
          })
          const startX = { text: x + 1, padding: x + 300, gutter: 20 }[from]!
          await page.mouse.move(startX, y + 8)
          await page.mouse.down()
          await page.mouse.move(x + 300, y + 60, { steps: 5 })
          await page.mouse.up()
          assert.equal(
            await page.evaluate(() => /message/.test(String(getSelection()))),
            isSelected,
            `${content} from ${from}`,
          )
        }
      },
    )

    // Find on iOS selects nothing. It aims at the match once, glides there, and
    // stops when anything else scrolls the list.
    for (const kind of [
      "rows that grow when drawn",
      "a list that scrolls when a row grows",
      "a list without setRowSize",
      "a list without setRowSize on a page that stalls",
    ])
      await t.test(`iOS Find ends on each match in ${kind}`, async () => {
        for (const scaled of ["", "page", "list"]) {
          await open(page, "?apple")
          const out = await page.evaluate(
            async ({ kind, scaled }) => {
              const el = { page: document.body, list: w.track }[scaled]
              if (el)
                el.style.cssText =
                  "transform: scale(0.8); transform-origin: 0 0"
              const scale = scaled === "page" ? 0.8 : 1
              const matches = [700, 1599, 2999]
              const rows = Array.from({ length: 3000 }, (_, i) =>
                matches.includes(i)
                  ? `the mango${i} word`
                  : "some words to wrap ".repeat(5 + (i % 9)),
              )
              const list = w.makeList(
                rows,
                kind.includes("without setRowSize")
                  ? { setRowSize: undefined }
                  : {},
              )
              if (kind === "a list that scrolls when a row grows") {
                const { draw } = list
                list.draw = () => {
                  const first = Math.min(...list.drawn.keys())
                  const above = () =>
                    list.sizes
                      .slice(0, first)
                      .reduce((sum, size) => sum + size, 0)
                  const before = above()
                  draw()
                  w.scroller.scrollTop += above() - before
                }
              }
              const middleOf = (box: DOMRect) => (box.top + box.bottom) / 2
              const seen: boolean[] = []
              for (const index of [...matches, 700, 2999, 1599]) {
                const range = w.rangeOn(list.layer.element, `mango${index}`)
                const text = range.startContainer.parentElement!
                const hidden = text.closest<HTMLElement>("[hidden]")
                let distance = 0
                await w.glide(async () => {
                  if (hidden) w.reveal(hidden)
                  const from = w.scroller.scrollTop
                  distance =
                    middleOf(range.getBoundingClientRect()) -
                    middleOf(w.scroller.getBoundingClientRect())
                  for (let step = 1; step <= 12; step++) {
                    w.scroller.scrollTop = from + (distance * step) / 12 / scale
                    const aimed = w.scroller.scrollTop
                    await new Promise(requestAnimationFrame)
                    if (Math.abs(w.scroller.scrollTop - aimed) > 0.5) break
                    // Longer than the wait that ends a glide without scrollend.
                    if (step === 6 && kind.endsWith("stalls"))
                      await new Promise((done) => setTimeout(done, 200))
                  }
                })
                await new Promise((done) => setTimeout(done, 300))
                seen.push(w.isInView(range) && Math.abs(distance) < 10000)
              }
              return seen
            },
            { kind, scaled },
          )
          assert.deepEqual(
            out,
            [true, true, true, true, true, true],
            `scaled ${scaled}`,
          )
        }
      })

    // Chrome on Android glides to where the match was at the start, and its
    // highlight is the only sign of which row matched.
    if (name === "chromium")
      for (const kind of ["setRowSize", "no setRowSize", "desktop site mode"])
        await t.test(`a glide ends on each match with ${kind}`, async () => {
          await open(page, kind === "desktop site mode" ? "" : "?android")
          const seen = await page.evaluate(async (kind) => {
            const matches = [700, 1599, 2999]
            const rows = Array.from({ length: 3000 }, (_, i) =>
              matches.includes(i)
                ? `the mango${i} word`
                : "some words to wrap ".repeat(5 + (i % 9)),
            )
            const list = w.makeList(
              rows,
              kind === "no setRowSize" ? { setRowSize: undefined } : {},
            )
            const seen: boolean[] = []
            for (const index of [...matches, 700, 2999, 1599]) {
              const range = w.rangeOn(list.layer.element, `mango${index}`)
              const text = range.startContainer.parentElement!
              const hidden = text.closest<HTMLElement>("[hidden]")
              if (hidden) w.reveal(hidden)
              const ended = new Promise((done) =>
                w.scroller.addEventListener("scrollend", done, { once: true }),
              )
              const view = w.scroller.getBoundingClientRect()
              const box = range.getBoundingClientRect()
              w.scroller.scrollBy({
                top: (box.top + box.bottom - view.top - view.bottom) / 2,
                behavior: "smooth",
              })
              await ended
              await new Promise((done) => setTimeout(done, 200))
              seen.push(w.isInView(range))
            }
            return seen
          }, kind)
          assert.deepEqual(seen, [true, true, true, true, true, true])
        })

    if (name === "chromium")
      for (const kind of [
        "a reply streams in",
        "older messages load",
        "someone presses beside the chat",
      ])
        await t.test(`a glide lands while ${kind}`, async () => {
          await open(page, "?android")
          const out = await page.evaluate(async (kind) => {
            const isReply = kind !== "older messages load"
            const rows = Array.from({ length: isReply ? 1550 : 900 }, (_, i) =>
              i === 1540 ? "the mango word" : "some words ".repeat(9 + (i % 9)),
            )
            const list = w.makeList(rows)
            const add = (at: number, added: string[]) => {
              rows.splice(at, 0, ...added)
              list.sizes.splice(at, 0, ...added.map(() => 40))
              list.place()
              list.layer.insert(at, added.length)
            }
            if (!isReply) {
              w.scroller.scrollTop = 30000
              await w.frame()
              // A first block with room for the messages that load above it.
              add(
                0,
                Array.from({ length: 30 }, (_, i) =>
                  i === 15 ? "the mango word" : "older words",
                ),
              )
            }
            const range = w.rangeOn(list.layer.element, "mango")
            const text = range.startContainer.parentElement!
            w.reveal(text.closest<HTMLElement>("[hidden]")!)
            const ended = new Promise((done) =>
              w.scroller.addEventListener("scrollend", done, { once: true }),
            )
            const view = w.scroller.getBoundingClientRect()
            const box = range.getBoundingClientRect()
            w.scroller.scrollBy({
              top: (box.top + box.bottom - view.top - view.bottom) / 2,
              behavior: "smooth",
            })
            await new Promise((done) => setTimeout(done, 150))
            if (kind === "someone presses beside the chat")
              document.body.dispatchEvent(new Event("pointerdown"))
            if (isReply) add(1550, ["a reply"])
            else add(0, Array<string>(30).fill("even older words"))
            const last = rows.length - 1
            const stream = setInterval(() => {
              rows[last] += " word"
              list.layer.update(last)
              list.draw()
            }, 50)
            await ended
            await new Promise((done) => setTimeout(done, 300))
            const { max, count } = w.drift(list)
            const isInView = w.isInView(range)
            clearInterval(stream)
            return { isInView, isAligned: max < 1 && count > 0 }
          }, kind)
          assert.deepEqual(out, { isInView: true, isAligned: true })
        })

    await t.test(
      "rows report the height a list measures in a zoomed or scaled page",
      async () => {
        for (const style of [
          "",
          "zoom: 0.5",
          "zoom: 0.6",
          "zoom: 0.9",
          "zoom: 1.1",
          "zoom: 1.25",
          "transform: scale(0.8)",
          "transform: scale(0.99)",
          "transform: scale(1.01)",
          "zoom: 1.25; transform: scale(0.8)",
        ]) {
          await open(page, "?apple")
          const wrong = await page.evaluate(async (style) => {
            document.body.style.cssText = style
            const sizes = new Map<number, number>()
            const { layer } = w.makeList(
              Array.from({ length: 5000 }, (_, i) =>
                "some words ".repeat(1 + (i % 20)),
              ),
              { setRowSize: (i, size) => sizes.set(i, size) },
            )
            const block = layer.element.children[45] as HTMLElement
            block.style.lineHeight = "22.5px"
            for (const [j, child] of Array.from(block.children).entries()) {
              const row = child as HTMLElement
              row.style.marginBlock = "7.5px 0"
              if (j % 2) row.style.boxSizing = "content-box"
            }
            w.reveal(block)
            const entries = await new Promise<ResizeObserverEntry[]>((done) => {
              const observer = new ResizeObserver(done)
              for (const row of block.children) observer.observe(row)
            })
            return entries.flatMap(({ borderBoxSize }, j) => {
              const size = Math.round(borderBoxSize[0].blockSize + 7.5)
              const reported = sizes.get(4500 + j) ?? 40
              return reported === size ? [] : [`${reported}, not ${size}`]
            })
          }, style)
          assert.deepEqual(wrong, [], style)
        }
      },
    )

    for (const kind of ["touch", "app scroll", "late selection"])
      await t.test(
        `iOS Find keeps its place after a ${kind} in a list without setRowSize`,
        async () => {
          await open(page, "?apple")
          const isRight = await page.evaluate(async (kind) => {
            const list = w.makeList(
              Array.from(
                { length: 3000 },
                (_, i) =>
                  `row${i} ` + "some words to wrap ".repeat(5 + (i % 9)),
              ),
              { setRowSize: undefined },
            )
            const range = w.rangeOn(list.layer.element, "row1560")
            const text = range.startContainer.parentElement!
            w.reveal(text.closest<HTMLElement>("[hidden]")!)
            if (kind === "late selection") w.select(range)
            else {
              const view = w.scroller.getBoundingClientRect()
              w.scroller.scrollTop +=
                range.getBoundingClientRect().top - view.top - 140
              await w.frame()
              if (kind === "touch")
                w.scroller.dispatchEvent(new Event("touchstart"))
              else w.scroller.scrollTop = w.scroller.scrollHeight
            }
            await new Promise((done) => setTimeout(done, 700))
            const { scrollHeight, scrollTop } = w.scroller
            return kind === "app scroll"
              ? scrollHeight - scrollTop < 1000
              : w.isInView(range)
          }, kind)
          assert.ok(isRight)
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
            w.reveal(layer.element.children[0])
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

    await t.test("messages keep their style containment in view", async () => {
      await open(page)
      const contains = await page.evaluate(() => {
        const css = "<style>@layer app{.own{contain:paint}}</style>"
        const host = document.createElement("div")
        host.attachShadow({ mode: "open" }).innerHTML = css
        document.body.append(host)
        document.head.insertAdjacentHTML("beforeend", css)
        return [document.body, host.shadowRoot!].map((root) => {
          const container = document.createElement("div")
          root.append(container)
          const { element } = w.createTextLayer({
            container,
            scrollElement: w.scroller,
            count: 2,
            wrap: w.wrapText,
            getText: (i) => `message ${i}`,
            getRowClass: (i) => (i ? "own" : ""),
          })
          const block = element.firstElementChild!
          return [block, ...block.children].map(
            (el) => getComputedStyle(el).contain,
          )
        })
      })
      assert.deepEqual(contains, [
        ["layout style", "style", "paint"],
        // An app's cascade layer comes before the library's in a shadow root.
        ["layout style", "none", "paint"],
      ])
    })

    await t.test("no page errors", () => assert.deepEqual(errors, []))
  })
}
