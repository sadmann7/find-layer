// Real mouse drags over a chat, compared with the same page drawn without the
// layer. Names are the app's own text, so a copy has every message but no name.
import assert from "node:assert/strict"
import path from "node:path"
import { after, before, test } from "node:test"
import type { Page } from "playwright"
import type { TextLayer } from "find-layer"
import { engines } from "./engines.ts"
import { serve } from "../../bench/lib.ts"

declare global {
  var clicks: number[]
  var scroller: HTMLElement
  var layer: TextLayer
}

const BUILD: string = "main"
const RUNS = Number(process.env.RUNS ?? 15)
const T = async (t: any, n: string, ...f: any[]) => {
  if (n !== "a drag released outside the chat ends in view" && n !== "a release before a scroll draws its messages") return
  const runs = n.startsWith("a drag") ? RUNS : 1
  let passed = 0
  for (let i = 0; i < runs; i++) {
    try { await f.at(-1)(); passed++ } catch (e: any) { console.log(`FAILED ${BUILD} run ${i}: ${String(e.message).split("\n")[0]}`) }
  }
  console.log(`RUNS ${BUILD} ${n}: ${passed} of ${runs} passed`)
}
type Spot = keyof typeof spots
type Point = [x: number, y: number]

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

const ROW = 74
const WIDTH = 800
const LINE = 47
const spots = {
  words: [110, LINE],
  beside: [500, LINE],
  before: [3, LINE],
  above: [100, 25],
  "far above": [500, 20],
  below: [100, 70],
  name: [40, 14],
} satisfies Record<string, Point>

async function open(page: Page, query: string) {
  await page.goto(`${base}test/unit/chat-copy.html?${query}`)
  await page.waitForFunction(() => window.ready)
}

async function pointAt(page: Page, spot: Spot, row: number): Promise<Point> {
  const [x, y] = spots[spot]
  const [top, isRtl] = await page.evaluate(() => {
    const scroller = window.scroller
    const { dir } = document.documentElement
    return [
      scroller.getBoundingClientRect().top - scroller.scrollTop,
      dir === "rtl",
    ] as const
  })
  return [isRtl ? WIDTH - x : x, top + row * ROW + y]
}

async function drag(page: Page, from: Point, to: Point, clickCount = 1) {
  await page.mouse.move(...from)
  for (let n = 1; n < clickCount; n++) {
    await page.mouse.down({ clickCount: n })
    await page.mouse.up({ clickCount: n })
  }
  await page.mouse.down({ clickCount })
  await page.mouse.move(...to, { steps: 6 })
  await page.mouse.up({ clickCount })
}

const selected = (page: Page) => page.evaluate(() => String(getSelection()))

async function copied(page: Page) {
  await page.keyboard.press("ControlOrMeta+c")
  await page.evaluate(() => {
    const field = document.querySelector("textarea")!
    field.value = ""
    field.focus()
  })
  await page.keyboard.press("ControlOrMeta+v")
  return page.evaluate(() => document.querySelector("textarea")!.value.trim())
}

const withoutNames = (text: string) =>
  text
    .split("\n")
    .filter((line) => line && !line.startsWith("Author"))
    .join("\n")

const messageOf = (i: number, query = "") =>
  query === "rtl"
    ? `رسالة ${i} فيها بعض الكلمات الطويلة هنا`
    : `Message ${i} has a few words`

const messages = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => messageOf(from + i))

for (const [name, type] of engines) {
  test(name, async (t) => {
    const browser = await type.launch()
    const page = await browser.newPage({
      viewport: { width: 800, height: 700 },
    })
    if (BUILD === "main") await page.route("**/find-layer-wrap.js", (r) => r.fulfill({ path: path.join(import.meta.dirname, "wrap-main.js"), contentType: "text/javascript" }))
    const errors: string[] = []
    page.on("pageerror", (e) => errors.push(e.message))
    t.after(() => browser.close())

    for (const query of ["", "rtl"])
      for (const spot of Object.keys(spots) as Spot[])
        await T(t, `${query} drags between words and ${spot}`, async () => {
          // WebKit can start past the first word there without the layer too.
          const isOdd =
            name === "webkit" && query === "rtl" && spot.endsWith("above")
          for (const kind of isOdd || spot === "name" ? [""] : ["plain&", ""])
            for (const isStart of [true, false])
              for (const [first, last] of [
                [1, 3],
                [3, 1],
              ]) {
                await open(page, kind + query)
                const from = isStart ? spot : "words"
                const to = isStart ? "words" : spot
                await drag(
                  page,
                  await pointAt(page, from, first),
                  await pointAt(page, to, last),
                )
                const row = isStart ? first : last
                const isEdgeFirst = row === 1
                const isAtEnd = spot === "beside" || spot === "below"
                const lines = withoutNames(await copied(page)).split("\n")
                const label = `${kind}${from} of ${first} to ${to} of ${last}`
                if (spot === "words") {
                  assert.equal(lines.length, 3, label)
                  assertPart(lines[0], 1, false, label)
                  assert.equal(lines[1], messageOf(2, query), label)
                  assertPart(lines[2], 3, true, label)
                } else if (isEdgeFirst) {
                  assertPart(lines.pop()!, 3, true, label)
                  assert.deepEqual(
                    lines,
                    isAtEnd
                      ? [messageOf(2, query)]
                      : [messageOf(1, query), messageOf(2, query)],
                    label,
                  )
                } else {
                  assertPart(lines.shift()!, 1, false, label)
                  assert.deepEqual(
                    lines,
                    isAtEnd
                      ? [messageOf(2, query), messageOf(3, query)]
                      : [messageOf(2, query)],
                    label,
                  )
                }
              }

          function assertPart(
            line: string,
            row: number,
            isStart: boolean,
            label: string,
          ) {
            const message = messageOf(row, query)
            assert.ok(line && line !== message, `${label}: ${line}`)
            assert.ok(
              isStart ? message.startsWith(line) : message.endsWith(line),
              `${label}: ${line}`,
            )
          }
        })

    await T(t, "Shift+click after a click outside the words", async () => {
      for (const [from, to, first, last] of [
        ["beside", "below", 2, 3],
        ["above", "below", 1, 3],
        ["name", "beside", 1, 3],
        ["name", "name", 1, 2],
        ["above", "above", 1, 2],
      ] as const)
        for (const isPlain of from === "name" ? [false] : [true, false]) {
          await open(page, isPlain ? "plain" : "")
          await page.mouse.click(...(await pointAt(page, from, 1)))
          await page.keyboard.down("Shift")
          await page.mouse.click(...(await pointAt(page, to, 3)))
          await page.keyboard.up("Shift")
          assert.equal(
            withoutNames(await copied(page)),
            messages(first, last).join("\n"),
            `${from} to ${to}`,
          )
        }
    })

    await T(t, "Shift+click extends a selection the app made", async () => {
      await open(page, "")
      await page.mouse.click(...(await pointAt(page, "beside", 1)))
      await page.evaluate(() => void layer.select(3, 0, 0, 7))
      await page.keyboard.down("Shift")
      await page.mouse.click(...(await pointAt(page, "below", 4)))
      await page.keyboard.up("Shift")
      assert.equal(await copied(page), messages(3, 4).join("\n"))
    })

    await T(t, "Shift+click after a double or triple click", async () => {
      for (const [clickCount, spot, up, down] of [
        [2, "words", "Message 3 has", "has a few words"],
        [3, "words", messageOf(3), messageOf(3)],
        [3, "beside", messageOf(3), messageOf(3)],
      ] as const)
        for (const [to, row, expected] of [
          ["above", 1, [...messages(1, 2), up]],
          ["below", 5, [down, ...messages(4, 5)]],
        ] as const) {
          await open(page, "")
          await page.mouse.click(...(await pointAt(page, spot, 3)), {
            clickCount,
          })
          await page.keyboard.down("Shift")
          await page.mouse.click(...(await pointAt(page, to, row)))
          await page.keyboard.up("Shift")
          assert.equal(
            await copied(page),
            expected.join("\n"),
            `${clickCount} on ${spot}, ${to}`,
          )
        }
    })

    await T(t, "Shift+click on a button keeps the selection", async () => {
      await open(page, "")
      await drag(
        page,
        await pointAt(page, "beside", 1),
        await pointAt(page, "below", 2),
      )
      const [, y] = await pointAt(page, "beside", 4)
      await page.keyboard.down("Shift")
      await page.mouse.click(577, y)
      await page.keyboard.up("Shift")
      assert.equal(await copied(page), messages(2, 2).join("\n"))
    })

    await T(t, "messages without text", async () => {
      for (const query of ["blank", "blank&padded"]) {
        const go = async (a: Spot, i: number, b: Spot, j: number) => {
          await open(page, query)
          await drag(page, await pointAt(page, a, i), await pointAt(page, b, j))
          return (await copied(page)).split("\n").filter(Boolean)
        }
        for (const spot of ["beside", "above"] as const) {
          assert.deepEqual(await go(spot, 2, "below", 4), messages(3, 4), query)
          assert.deepEqual(await go("below", 4, spot, 2), messages(3, 4), query)
          const [first, ...rest] = await go("words", 0, spot, 2)
          assert.ok(messageOf(0).endsWith(first), first)
          assert.deepEqual(rest, messages(1, 1), query)
          const last = (await go(spot, 2, "words", 3)).join()
          assert.ok(last && messageOf(3).startsWith(last), last)
        }
      }
    })

    await T(t, "a triple click on the last name selects it", async () => {
      await open(page, "")
      await page.evaluate(() => (scroller.scrollTop = 1e6))
      await page.waitForTimeout(100)
      await page.mouse.click(...(await pointAt(page, "name", 39)), {
        clickCount: 3,
      })
      assert.equal(await copied(page), "Author 39")
    })

    await T(t, "double and triple click stay in one message", async () => {
      for (const clickCount of [2, 3])
        for (const spot of Object.keys(spots) as Spot[]) {
          await open(page, "")
          await page.mouse.click(...(await pointAt(page, spot, 2)), {
            clickCount,
          })
          await page.waitForTimeout(50)
          const text = (await selected(page)).trim()
          const message = "Message 2 has a few words"
          const expected =
            clickCount === 3
              ? spot === "name"
                ? "Author 2"
                : message
              : ({ words: "has", name: "Author", beside: "", below: "" }[
                  spot as string
                ] ?? "Message")
          assert.equal(text, expected, `${clickCount} on ${spot}`)
        }
    })

    await T(t, "a drag after a double or triple click", async () => {
      for (const [clickCount, down, up] of [
        [
          2,
          ["has a few words", ...messages(2, 3)],
          [...messages(1, 2), "Message 3 has"],
        ],
        [3, messages(1, 3), messages(1, 3)],
      ] as const) {
        await open(page, "")
        const go = async (a: Spot, i: number, b: Spot, j: number) =>
          drag(
            page,
            await pointAt(page, a, i),
            await pointAt(page, b, j),
            clickCount,
          )
        await go("words", 1, "beside", 3)
        assert.equal(await copied(page), down.join("\n"))
        await go("words", 3, "before", 1)
        assert.equal(await copied(page), up.join("\n"))
      }
      await open(page, "")
      await drag(
        page,
        await pointAt(page, "beside", 1),
        await pointAt(page, "words", 3),
        3,
      )
      assert.equal(await copied(page), messages(1, 3).join("\n"))
    })

    await T(t, "a name on its own can still be selected", async () => {
      await open(page, "")
      const [x, y] = await pointAt(page, "name", 2)
      await drag(page, [17, y], [x + 60, y])
      assert.equal((await selected(page)).trim(), "Author 2")
      // Pressing on selected text would drag the text itself.
      await page.mouse.click(...(await pointAt(page, "words", 5)))
      await page.mouse.move(17, y)
      await page.mouse.down()
      await page.mouse.move(...(await pointAt(page, "words", 3)), { steps: 5 })
      await page.waitForTimeout(50)
      assert.match(await selected(page), /^Message 2/)
      await page.mouse.move(x + 60, y, { steps: 5 })
      await page.mouse.up()
      assert.equal((await selected(page)).trim(), "Author 2")
    })

    await T(t, 
      "rows without names, and a list narrower than its scroller",
      async () => {
        for (const query of ["nameless", "narrow"]) {
          await open(page, query)
          const [, y] = await pointAt(page, "beside", 1)
          const [, end] = await pointAt(page, "beside", 3)
          await drag(page, [550, y], [350, end])
          assert.equal(await copied(page), messages(2, 3).join("\n"), query)
          await drag(page, [550, end], [20, y])
          assert.equal(await copied(page), messages(1, 3).join("\n"), query)
        }
      },
    )

    await T(t, 
      "what's highlighted is what's copied at every step",
      async () => {
        await open(page, "")
        const [x, y] = await pointAt(page, "beside", 1)
        await page.mouse.move(x, y)
        await page.mouse.down()
        const lengths = await page.evaluate(() => {
          const lengths: number[] = []
          const note = () => {
            lengths.push(String(getSelection()).length)
            requestAnimationFrame(note)
          }
          requestAnimationFrame(note)
          return Object.assign(window, { lengths }).lengths
        })
        assert.ok(lengths)
        for (let i = 0; i < 20; i++)
          await page.mouse.move(x - i * 20, y + i * 8)
        await page.mouse.up()
        const longest = await page.evaluate(() =>
          Math.max(...(window as unknown as { lengths: number[] }).lengths),
        )
        assert.ok(longest < 90, `${longest} characters`)
      },
    )

    await T(t, "a drag released outside the chat ends in view", async () => {
      const outside = {
        above: [110, 25],
        below: [110, 518],
        right: [700, 250],
        "above the window": [110, -20],
        "below the window": [110, 730],
      } satisfies Record<string, Point>
      for (const spot of ["words", "beside", "name"] as const)
        for (const [side, to] of Object.entries(outside)) {
          // Playwright loses a release outside Firefox's window.
          if (name === "firefox" && side.endsWith("window")) continue
          await open(page, "long")
          await page.evaluate((top) => (scroller.scrollTop = top), ROW * 50)
          await page.waitForTimeout(50)
          await drag(page, await pointAt(page, spot, 53), to)
          const [first, last] = await page.evaluate((ROW) => {
            const { scrollTop, clientHeight } = scroller
            const end = scrollTop + clientHeight - 1
            return [Math.floor(scrollTop / ROW), Math.floor(end / ROW)]
          }, ROW)
          const label = `${spot} to ${side}`
          const text = await copied(page)
          assert.doesNotMatch(text, /the chat/, label)
          const lines = withoutNames(text).split("\n")
          const rows = lines.map((line) => Number(line.match(/\d+/)?.[0] ?? 53))
          assert.ok(rows.length > 1 || side === "right", `${label}: ${text}`)
          assert.ok(
            rows.some((row) => Math.abs(row - 53) < 2),
            `${label}: ${text}`,
          )
          for (const row of rows)
            assert.ok(
              row >= Math.min(first - 1, 53) && row <= Math.max(last + 1, 53),
              `${label}: ${row} is outside ${first} to ${last}`,
            )
        }
    })

    await T(t, "a release before a scroll draws its messages", async () => {
      for (const spot of ["words", "beside", "name"] as const) {
        await open(page, "long")
        await page.evaluate((top) => (scroller.scrollTop = top), ROW * 50)
        await page.waitForTimeout(50)
        // WebKit does both in the frame before the release.
        await page.evaluate((top) => {
          const release = () => {
            scroller.scrollTop += top
            const { firstChild } = document.querySelector("#after")!
            getSelection()!.extend(firstChild!, 5)
          }
          const options = { capture: true, once: true }
          window.addEventListener("mouseup", release, options)
        }, ROW * 20)
        await drag(page, await pointAt(page, spot, 53), [110, 518])
        const text = await copied(page)
        assert.doesNotMatch(text, /the chat/, spot)
        assert.match(text, /Message 7\d/, spot)
        assert.doesNotMatch(text, /Message 8/, spot)
      }
    })

    await T(t, "a drag onto a header over the messages", async () => {
      await open(page, "long&sticky")
      await page.evaluate((top) => (scroller.scrollTop = top), ROW * 50)
      await page.waitForTimeout(50)
      const [x, y] = await page.evaluate(() => {
        const { x, y } = document
          .querySelector("#header")!
          .getBoundingClientRect()
        return [x + 30, y + 10]
      })
      await drag(page, await pointAt(page, "words", 53), [x, y])
      const text = await copied(page)
      assert.doesNotMatch(text, /Author|In the chat/)
      assert.ok(text.split("\n").length < 7, text)
    })

    await T(t, "a drag from beside the chat reaches other text", async () => {
      await open(page, "long")
      const end = await page.evaluate(() => {
        const box = document.querySelector("#side")!.getBoundingClientRect()
        return box.right - 1
      })
      await drag(page, [700, 250], [end, 70])
      assert.match(await copied(page), /Side text/)
    })

    await T(t, "a drag between two chats stays in the first", async () => {
      await page.setViewportSize({ width: 1300, height: 700 })
      for (const isBack of [false, true]) {
        await open(page, "long&two")
        const [x, y] = await pointAt(page, "beside", 2)
        const from: Point = isBack ? [x + 620, y] : [x, y]
        const to: Point = isBack ? [x, y + ROW * 2] : [x + 620, y + ROW * 2]
        await page.mouse.move(...from)
        await page.mouse.down()
        await page.mouse.move(...to, { steps: 6 })
        await page.waitForTimeout(100)
        const [changes, shown] = await page.evaluate(async () => {
          let changes = 0
          document.addEventListener("selectionchange", () => changes++)
          const shown = new Set<string>()
          for (let i = 0; i < 20; i++) {
            await new Promise(requestAnimationFrame)
            shown.add(String(getSelection()))
          }
          return [changes, [...shown].map((text) => text.slice(0, 200))]
        })
        await page.mouse.up()
        assert.equal(shown.length, 1, shown.join("\n---\n"))
        // WebKit moves the end on a timer, and it's back before the next paint.
        if (name !== "webkit") assert.equal(changes, 0)
        const text = await copied(page)
        assert.ok(text && text.split("\n").length < 4, text.slice(0, 200))
      }
      await page.setViewportSize({ width: 800, height: 700 })
    })

    await T(t, 
      "a drag between chats when one has a shadow root",
      {
        todo:
          name === "webkit" &&
          "WebKit's document selection doesn't reach into a shadow root",
      },
      async () => {
        await page.setViewportSize({ width: 1300, height: 700 })
        await open(page, "long&two&shadow")
        const [x, y] = await pointAt(page, "words", 3)
        for (const [from, to] of [
          [x, x + 620],
          [x + 620, x],
        ]) {
          await drag(page, [from, y], [to, y - ROW * 2])
          const text = await copied(page)
          assert.ok(text.length < 200, `${text.length} characters`)
        }
        await page.setViewportSize({ width: 800, height: 700 })
      },
    )

    await T(t, "messages that hold a layer of their own", async () => {
      await open(page, "nested")
      await drag(
        page,
        await pointAt(page, "words", 3),
        await pointAt(page, "beside", 1),
      )
      const [first, last, ...rest] = (await copied(page))
        .split("\n")
        .filter(Boolean)
      assert.equal(first, messageOf(2))
      assert.ok(last && messageOf(3).startsWith(last), last)
      assert.deepEqual(rest, [])
    })

    await T(t, "a drag held outside until its row is gone", async () => {
      for (const spot of ["beside", "name", "words"] as const)
        for (const y of [25, 518]) {
          await open(page, "long&virtual")
          await page.evaluate((top) => (scroller.scrollTop = top), ROW * 50)
          await page.waitForTimeout(100)
          await page.mouse.move(...(await pointAt(page, spot, 53)))
          await page.mouse.down()
          await page.mouse.move(110, y, { steps: 8 })
          await page.waitForTimeout(600)
          await page.mouse.up()
          const scrolled = await page.evaluate(
            (top) => Math.abs(scroller.scrollTop - top),
            ROW * 50,
          )
          const { length } = await copied(page)
          const most = (scrolled / ROW + 8) * messageOf(100).length
          assert.ok(length && length < most, `${spot} to ${y}: ${length}`)
        }
    })

    await T(t, "a name dragged out of the chat", async () => {
      await open(page, "long&virtual")
      await page.evaluate((top) => (scroller.scrollTop = top), ROW * 50)
      await page.waitForTimeout(100)
      const [x, y] = await pointAt(page, "name", 53)
      await drag(page, [x, y], [700, y])
      const { length } = await selected(page)
      assert.ok(length < 60, `${length} characters`)
    })

    await T(t, "a start the browser moves goes back", async () => {
      await open(page, "")
      await page.mouse.move(...(await pointAt(page, "words", 3)))
      await page.mouse.down()
      await page.mouse.move(...(await pointAt(page, "words", 4)), { steps: 3 })
      // Chromium does this by itself on some drags in a real page.
      await page.evaluate(() => {
        const { focusNode, focusOffset } = getSelection()!
        const row = document.querySelector(".fl-row")!
        getSelection()!.setBaseAndExtent(row, 0, focusNode!, focusOffset)
      })
      await page.mouse.move(...(await pointAt(page, "beside", 4)), { steps: 3 })
      await page.mouse.up()
      const [first, ...rest] = (await copied(page)).split("\n")
      assert.ok(first && messageOf(3).endsWith(first), first)
      assert.deepEqual(rest, messages(4, 4))
    })

    await T(t, "messages that scroll away during the drag", async () => {
      for (const query of ["", "long&virtual"]) {
        await open(page, query)
        await page.mouse.move(...(await pointAt(page, "beside", 1)))
        await page.mouse.down()
        const [x, y] = await pointAt(page, "beside", 2)
        await page.mouse.move(x, y, { steps: 3 })
        for (let i = 0; i < 6; i++) {
          await page.mouse.wheel(0, ROW * 4)
          await page.waitForTimeout(60)
        }
        await page.mouse.move(x - 5, y, { steps: 2 })
        const last = await page.evaluate(
          ({ y, ROW }) => {
            const { top } = scroller.getBoundingClientRect()
            return Math.floor((y - top + scroller.scrollTop) / ROW)
          },
          { y, ROW },
        )
        assert.ok(last > 14, String(last))
        await page.mouse.up()
        assert.equal(await copied(page), messages(2, last).join("\n"), query)
      }
    })

    await T(t, 
      "dragging past the edge scrolls and keeps the start",
      async () => {
        await open(page, "long&virtual")
        await page.mouse.move(...(await pointAt(page, "beside", 1)))
        await page.mouse.down()
        const [x, y] = await pointAt(page, "beside", 5)
        await page.mouse.move(x, y + 20, { steps: 3 })
        for (let i = 0; i < 20; i++) {
          await page.mouse.move(x - (i % 2), y + 24)
          await page.waitForTimeout(50)
        }
        await page.mouse.move(x, y - 60)
        await page.waitForTimeout(100)
        await page.mouse.up()
        const lines = (await copied(page)).split("\n")
        assert.equal(lines[0], messages(2, 2)[0])
        assert.deepEqual(lines, messages(2, lines.length + 1))
        assert.ok(lines.length < 60, String(lines.length))
      },
    )

    await T(t, "buttons, fields and text outside the chat", async () => {
      await open(page, "")
      const [, y] = await pointAt(page, "beside", 2)
      await page.mouse.click(577, y)
      assert.deepEqual(await page.evaluate(() => clicks), [2])
      assert.equal(await selected(page), "")
      await drag(page, [577, y], await pointAt(page, "words", 4))
      assert.doesNotMatch(await selected(page), /Author/)

      const boxes = await page.evaluate(() =>
        ["before", "after", "field"].map((id) => {
          const { x, y, height } = document
            .getElementById(id)!
            .getBoundingClientRect()
          return [x, y + height / 2, y] as const
        }),
      )
      const [above, , field] = boxes
      await drag(page, [above[0] + 1, above[1]], [400, above[1]])
      assert.equal(await selected(page), "Before the chat")
      await drag(
        page,
        [field[0] + 4, field[2] + 9],
        await pointAt(page, "beside", 5),
      )
      const range = await page.evaluate(() => {
        const field = document.querySelector("textarea")!
        return [field.selectionStart, document.activeElement === field]
      })
      assert.deepEqual(range, [0, true])
      assert.doesNotMatch(await selected(page), /Message|Author/)
    })

    await T(t, "a chat in a shadow root or scaled page", async () => {
      for (const [query, scale] of [
        ["shadow", 1],
        ["scaled", 0.8],
      ] as const) {
        await open(page, query)
        const top = await page.evaluate(
          () => scroller.getBoundingClientRect().top,
        )
        const at = (spot: Spot, row: number): Point => [
          spots[spot][0] * scale,
          top + (row * ROW + spots[spot][1]) * scale,
        ]
        await drag(page, at("beside", 1), at("below", 4))
        // WebKit's selection doesn't reach into a shadow root on copy.
        if (query === "shadow" && name === "webkit") {
          assert.equal(await copied(page), messages(2, 4).join(""))
          continue
        }
        assert.equal(await copied(page), messages(2, 4).join("\n"), query)
        await drag(page, at("words", 3), at("above", 1))
        const lines = (await copied(page)).split("\n")
        assert.deepEqual(lines.slice(0, 2), messages(1, 2), query)
        assert.equal(lines.length, 3, query)
        await drag(page, at("beside", 3), [20, top + 460], 1)
        await drag(page, at("beside", 3), [20, top - 12], 1)
      }
    })

    await T(t, "an app can turn selecting off", async () => {
      for (const event of ["mousedown", "selectstart"]) {
        await open(page, "")
        await page.evaluate(
          (event) =>
            document.addEventListener(event, (e) => e.preventDefault()),
          event,
        )
        await drag(
          page,
          await pointAt(page, "beside", 1),
          await pointAt(page, "words", 3),
        )
        assert.equal(await selected(page), "", event)
      }
    })

    await T(t, "no page errors", () => assert.deepEqual(errors, []))
  })
}
