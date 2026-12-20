import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import path from "node:path"
import { engines, knownIssue } from "./engines.ts"
import { serve } from "../../bench/lib.ts"

let server: import("node:http").Server, base: string
before(async () => {
  ;({ server, base } = await serve(path.resolve(import.meta.dirname, "../..")))
})
after(() => server.close())

for (const [name, engine] of engines) {
  test(engine.name() + " shadow roots", async (t) => {
    const browser = await engine.launch()
    t.after(() => browser.close())
    if (name === "webkit") {
      const viewport = { width: 620, height: 348 }
      const ctx = await browser.newContext({
        viewport,
        recordVideo: { dir: "results", size: viewport },
      })
      const demo = await ctx.newPage()
      await demo.screencast.showActions()
      await demo.goto(base + "test/unit/fixture.html")
      await demo.waitForFunction(() => window.ready)
      await demo.evaluate(async () => {
        const { createAppSearch, createLocalSource } = (await import(
          "/site/lib/find-layer-search.js" as string
        )) as typeof import("find-layer/search")
        document.body.style.cssText =
          "margin:28px;font:16px system-ui;color:#173357"
        document.body.innerHTML =
          '<h3>Search orders</h3><div id="host"></div><p><button>Select row 201</button> <button>Next match</button></p><output>Find “invoice”</output>'
        const root = document
          .getElementById("host")!
          .attachShadow({ mode: "open" })
        const scroller = document.createElement("div")
        scroller.style.cssText =
          "position:relative;height:144px;overflow:auto;border:1px solid #aec4de;padding:0 8px;background:repeating-linear-gradient(white 0px,white 35px,#e2eaf2 35px,#e2eaf2 36px)"
        const track = document.createElement("div")
        track.style.cssText = "position:relative;height:14400px"
        scroller.append(track)
        root.append(scroller)
        const getText = (i: number) => ["Order " + i, "invoice"]
        const layer = window.lib.createTextLayer({
          container: track,
          scrollElement: scroller,
          count: 400,
          getText,
          rowHeight: 36,
          columns: [0, 210],
        })
        function show(i: number) {
          scroller.scrollTop = Math.max(0, i - 1) * 36
          layer.sync()
        }
        const search = createAppSearch({
          layer,
          scrollToRow: show,
          source: createLocalSource({ count: 400, getText, mainThread: true }),
        })
        const out = document.querySelector("output")!
        const [select, next] = document.querySelectorAll("button")
        for (const b of [select, next]) {
          b.style.cssText =
            "background:#254768;color:white;padding:7px 14px;border:0;border-radius:5px;font:15px system-ui"
          b.onmousedown = (e) => e.preventDefault()
        }
        select.onclick = () => {
          show(201)
          layer.select(201, 1, 0, 7)
          out.value = "Starting from row 201"
        }
        next.onclick = async () => {
          await search.find("invoice")
          const m = await search.next()
          out.value = "Match on row " + m?.row
        }
      })
      await demo.waitForTimeout(600)
      await demo.getByRole("button", { name: "Select row 201" }).click()
      await demo.waitForTimeout(1200)
      await demo.getByRole("button", { name: "Next match" }).click()
      await demo.waitForTimeout(1350)
      const actual = await demo.locator("output").textContent()
      const capture = await demo.screenshot()
      const video = demo.video()!
      await ctx.close()
      const { readFileSync } = await import("node:fs")
      t.diagnostic("shot " + capture.toString("base64"))
      t.diagnostic(
        "clip " + readFileSync(await video.path()).toString("base64"),
      )
      await t.test(
        "continue after a selected row in a shadow tree",
        () => assert.equal(actual, "Match on row 202"),
      )
    }
    const page = await browser.newPage()
    t.beforeEach(async () => {
      await page.goto(base + "test/unit/fixture.html")
      await page.waitForFunction(() => window.ready)
      await page.evaluate(() => {
        window.makeRoot = (doc = document) => {
          const host = doc.createElement("div")
          doc.body.append(host)
          return host.attachShadow({ mode: "open" })
        }
        window.mount = (root, injectStyles) => {
          const container = root.ownerDocument.createElement("div")
          container.style.cssText =
            "position:relative;height:120px;overflow:auto"
          root.append(container)
          return window.lib.createTextLayer({
            container,
            scrollElement: container,
            count: 400,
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
      "keeps the selection and handles shortcuts and local reveals",
      async (check) => {
        const result = await page.evaluate(async () => {
          const { createAppSearch, createLocalSource, onFindHint } =
            (await import(
              "/site/lib/find-layer-search.js" as string
            )) as typeof import("find-layer/search")
          const root = makeRoot()
          const layer = mount(root)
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
          const r = layer.select(201, 1, 0, 5)!
          const sel = document.getSelection()!
          function inspect() {
            const range = sel.getComposedRanges?.({ shadowRoots: [root] })[0]
            return {
              anchor: sel.anchorNode?.nodeName,
              count: sel.rangeCount,
              collapsed: sel.isCollapsed,
              string: sel.toString(),
              start: range?.startContainer.nodeName,
              offset: range?.startOffset,
              row:
                range && layer.rowOf(range.startContainer, range.startOffset),
            }
          }
          const initial = inspect()
          sel.setBaseAndExtent(
            r.startContainer,
            r.startOffset,
            r.endContainer,
            r.endOffset,
          )
          const set = inspect()
          sel.collapse(r.startContainer, r.startOffset)
          if (sel.rangeCount) sel.extend(r.endContainer, r.endOffset)
          const extended = inspect()
          layer.select(201, 1, 0, 5)
          await search.search("value")
          const match = await search.next()
          const group = layer.element.lastElementChild!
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
            initial,
            set,
            extended,
            final: inspect(),
            hints,
            focused,
            match: match!.row,
            row: layer.rowOfSelection(),
            text: document.getSelection()!.toString(),
          }
        })
        const { initial, set, extended, final, hints, focused, ...selection } =
          result
        if (name === "webkit")
          check.diagnostic(
            "selection " + JSON.stringify({ initial, set, extended, final }),
          )
        assert.deepEqual(
          { hints, focused },
          {
            hints: ["reveal", "shortcut"],
            focused: true,
          },
        )
        await check.test(
          "search continues from the selection",
          knownIssue(
            name,
            "webkit",
            "WebKit's document selection doesn't reach into a shadow root",
          ),
          () =>
            assert.deepEqual(selection, {
              match: 202,
              row: 202,
              text: "value",
            }),
        )
      },
    )
  })
}
