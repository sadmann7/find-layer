import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { engines } from "./engines.ts"
import { addLayerReaders } from "./layer-dom.ts"
import { serve } from "../../bench/lib.ts"

let server: import("node:http").Server, base: string
before(async () => {
  ;({ server, base } = await serve(path.resolve(import.meta.dirname, "../..")))
})
after(() => server.close())

for (const [, engine] of engines) {
  test(engine.name() + " shadow roots", async (t) => {
    const browser = await engine.launch()
    t.after(() => browser.close())
    const page = await browser.newPage()
    await addLayerReaders(page)
    t.beforeEach(async () => {
      await page.goto(base + "test/unit/fixture.html")
      await page.waitForFunction(() => window.ready)
      await page.evaluate(() => {
        window.makeRoot = (doc = document) => {
          const host = doc.createElement("div")
          doc.body.append(host)
          return host.attachShadow({ mode: "open" })
        }
        window.mount = (root, injectStyles, count = 400) => {
          const container = root.ownerDocument.createElement("div")
          container.style.cssText =
            "position:relative;height:120px;overflow:auto"
          root.append(container)
          return window.lib.createTextLayer({
            container,
            scrollElement: container,
            count,
            getText: (i) => ["row " + i, "value"],
            rowHeight: 24,
            injectStyles,
          })
        }
      })
    })

    await t.test(
      "shares one sheet across roots without touching the document",
      async () => {
        const result = await page.evaluate(() => {
          const a = makeRoot()
          const b = makeRoot()
          const existing = new CSSStyleSheet()
          a.adoptedStyleSheets = [existing]
          mount(a).destroy()
          const layer = mount(a)
          mount(b)
          return {
            position: getComputedStyle(layer.element).position,
            counts: [a.adoptedStyleSheets.length, b.adoptedStyleSheets.length],
            existing: a.adoptedStyleSheets[0] === existing,
            shared: a.adoptedStyleSheets[1] === b.adoptedStyleSheets[0],
            styles: document.querySelectorAll("#find-layer-styles").length,
            sheets: document.adoptedStyleSheets.length,
          }
        })
        assert.deepEqual(result, {
          position: "absolute",
          counts: [2, 1],
          existing: true,
          shared: true,
          styles: 0,
          sheets: 0,
        })
      },
    )

    await t.test(
      "constructs the sheet in the container's document",
      async () => {
        const result = await page.evaluate(() => {
          mount(makeRoot())
          const frame = document.createElement("iframe")
          document.body.append(frame)
          const root = makeRoot(frame.contentDocument!)
          mount(root)
          return (
            root.adoptedStyleSheets[0] instanceof
            (frame.contentWindow as Window & typeof globalThis).CSSStyleSheet
          )
        })
        assert.equal(result, true)
      },
    )

    await t.test(
      "falls back to one local style even with a document style",
      async () => {
        const result = await page.evaluate(() => {
          mount(document.body)
          mount(document.body)
          const root = makeRoot()
          Object.defineProperty(root, "adoptedStyleSheets", {
            get: () => [],
            set() {
              throw new Error("adoption disabled")
            },
          })
          mount(root)
          const layer = mount(root)
          return [
            document.head.querySelectorAll("#find-layer-styles").length,
            root.querySelectorAll("#find-layer-styles").length,
            getComputedStyle(layer.element).position,
          ]
        })
        assert.deepEqual(result, [1, 1, "absolute"])
      },
    )

    await t.test("injectStyles false leaves both roots alone", async () => {
      const counts = await page.evaluate(() => {
        const root = makeRoot()
        mount(root, false)
        return [
          root.adoptedStyleSheets.length,
          root.querySelectorAll("style").length,
          document.querySelectorAll("#find-layer-styles").length,
        ]
      })
      assert.deepEqual(counts, [0, 0, 0])
    })

    await t.test(
      "only the last search hands off an unclaimed shortcut",
      async () => {
        const result = await page.evaluate(async () => {
          const { createAppSearch, createLocalSource } = (await import(
            "/test/page/lib/find-layer-search.js" as string
          )) as typeof import("find-layer/search")
          const roots = [makeRoot(), makeRoot()]
          let onScroll: (() => void) | undefined
          const searches = roots.map((root) => {
            const layer = mount(root)
            return createAppSearch({
              layer,
              scrollToRow: () => onScroll?.(),
              source: createLocalSource({
                count: layer.count,
                getText: (i) => ["row " + i, "value"],
                mainThread: true,
              }),
            })
          })
          for (const search of searches) {
            await search.find("value")
            await search.next()
          }
          await searches[0].next()
          const editor = document.createElement("input")
          const press = () =>
            editor.dispatchEvent(
              new KeyboardEvent("keydown", {
                key: "f",
                ctrlKey: true,
                composed: true,
                bubbles: true,
                cancelable: true,
              }),
            )
          roots[0].append(editor)
          editor.focus()
          document.addEventListener(
            "keydown",
            (event) => event.preventDefault(),
            {
              once: true,
            },
          )
          press()
          const canceled = roots[0].activeElement === editor
          function handoff() {
            editor.focus()
            press()
            return roots.findIndex((root) =>
              root.activeElement?.classList.contains("fl-group"),
            )
          }
          editor.addEventListener(
            "keydown",
            (event) => event.stopPropagation(),
            {
              once: true,
            },
          )
          const stopped = handoff()
          const active = handoff()
          let scrolling = -1
          onScroll = () => {
            scrolling = handoff()
            throw new Error("offline")
          }
          await searches[1].next().catch(() => {})
          const failed = handoff()
          onScroll = undefined
          await searches[1].next()
          searches[1].destroy()
          const fallback = handoff()
          searches[0].destroy()
          const released = handoff()
          return {
            canceled,
            stopped,
            active,
            scrolling,
            failed,
            fallback,
            released,
          }
        })
        assert.deepEqual(result, {
          canceled: true,
          stopped: -1,
          active: 0,
          scrolling: 1,
          failed: 1,
          fallback: 0,
          released: -1,
        })
      },
    )

    for (const [count, direction] of [
      [400, "forward"],
      [60_000, "forward"],
      [60_000, "backward"],
    ] as const)
      await t.test(
        `WebKit scrolls to a match that Find reveals, and keeps it selected, ${count} rows, ${direction}`,
        { skip: engine.name() !== "webkit" },
        async () => {
          const result = await page.evaluate(
            async ([count, direction]) => {
              const root = makeRoot()
              const layer = mount(root, undefined, count)
              const scroller = layer.element.parentElement!
              const block = blocksOf(layer.element).find((el) =>
                el.textContent!.includes("row 251"),
              )!
              const text = textNodesOf(block).find((node) =>
                node.data.includes("row 251"),
              )!
              const start = text.data.indexOf("row 251")
              const sel = getSelection()!
              const ends = [start, start + 7]
              if (direction === "backward") ends.reverse()
              sel.setBaseAndExtent(text, ends[0], text, ends[1])
              block.dispatchEvent(new Event("beforematch", { bubbles: true }))
              block.removeAttribute("hidden")
              for (let i = 0; i < 10; i++)
                await new Promise((resolve) => requestAnimationFrame(resolve))
              const top = 251 * 24 - scroller.scrollTop
              const [match] = sel.getComposedRanges({ shadowRoots: [root] })
              const range = document.createRange()
              range.setStart(match.startContainer, match.startOffset)
              range.setEnd(match.endContainer, match.endOffset)
              return {
                row: layer.rowOfSelection(),
                isInView: top >= 0 && top + 24 <= scroller.clientHeight,
                text: range.toString(),
                direction: sel.direction,
              }
            },
            [count, direction] as const,
          )
          assert.deepEqual(result, {
            row: 251,
            isInView: true,
            text: "row 251",
            direction,
          })
        },
      )

    await t.test(
      "keeps the selection and handles shortcuts and local reveals",
      async () => {
        const result = await page.evaluate(async () => {
          const { createAppSearch, createLocalSource, onFindHint } =
            (await import(
              "/test/page/lib/find-layer-search.js" as string
            )) as typeof import("find-layer/search")
          const root = makeRoot()
          const layer = mount(root)
          const wrapper = document.createElement("div")
          const late = mount(wrapper, false)
          root.append(wrapper)
          late.select(201, 1, 0, 5)
          const attachedRow = late.rowOfSelection()
          late.destroy()
          const hints: string[] = []
          const stop = onFindHint(root, (reason) => hints.push(reason))
          const search = createAppSearch({
            layer,
            scrollToRow() {},
            source: createLocalSource({
              count: layer.count,
              getText: (i) => ["row " + i, "value"],
              mainThread: true,
            }),
          })
          const scroller = layer.element.parentElement!
          scroller.scrollTop = 201 * 24
          const target = layer.select(201, 1, 0, 5)!.startContainer
          layer.sync()
          scroller.scrollTop = 0
          layer.sync()
          const kept =
            target.isConnected &&
            getComputedStyle(target.parentElement!).contentVisibility ===
              "visible"
          await search.search("value")
          const match = await search.next()
          const group = blocksOf(layer.element).at(-1)!
          group.dispatchEvent(new Event("beforematch", { bubbles: true }))
          layer.element.dispatchEvent(
            new KeyboardEvent("keydown", {
              key: "f",
              ctrlKey: true,
              composed: true,
              bubbles: true,
            }),
          )
          const focused = root.activeElement?.classList.contains("fl-group")
          stop()
          group.dispatchEvent(new Event("beforematch", { bubbles: true }))
          search.destroy()
          return {
            kept,
            attachedRow,
            hints,
            focused,
            match: match!.row,
            row: layer.rowOfSelection(),
            text: document.getSelection()!.toString(),
          }
        })
        assert.deepEqual(result, {
          hints: ["reveal", "shortcut"],
          focused: true,
          match: 202,
          row: 202,
          text: "value",
          kept: true,
          attachedRow: 201,
        })
      },
    )
  })
}
