// Temporary: what WebKit's scroll anchoring does with and without the layer.
import { test, before, after } from "node:test"
import path from "node:path"
import { engines } from "./engines.ts"
import { serve } from "../../bench/lib.ts"

const root = path.resolve(import.meta.dirname, "../..")
let server: import("node:http").Server, base: string
before(async () => ({ server, base } = await serve(root)))
after(() => server.close())

for (const [name, engine] of Object.entries(engines) as any)
  void test("probe " + name, async () => {
    const browser = await (engine.launch ? engine : engine[1]).launch()
    console.log("PROBE", name, browser.version())
    for (const app of ["flow", "flow-layer-last", "spacer"])
      for (const mode of ["none", "groups", "all", "groups-layer-present", "groups-only", "relative-none", "z-auto", "no-content-visibility"])
        for (const wait of [60]) {
          const page = await browser.newPage()
          await page.goto(`${base}test/unit/fixture.html`)
          await page.waitForFunction(() => (window as any).ready)
          const out = await page.evaluate(
            async ({ app, mode, wait }: any) => {
              const w = window as any
              const track = document.getElementById("track")!
              const scroller = document.getElementById("scroller")!
              if (mode === "layer-anchorable") {
                const s = document.createElement("style")
                s.textContent = ".fl-layer{overflow-anchor:auto!important}"
                document.head.append(s)
              }
              let next = 2000
              const ids = Array.from({ length: 2000 }, (_, i) => i)
              const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
              const drawn = new Map<number, HTMLElement>()
              const make = (id: number) => {
                const el = document.createElement("div")
                el.style.height = "20px"
                el.textContent = "row " + id
                drawn.set(id, el)
                return el
              }
              const css: Record<string, string> = {
                groups: ".fl-group{overflow-anchor:none}",
                "groups-layer-present": ".fl-group{overflow-anchor:none}",
                "groups-only":
                  ".fl-layer{overflow-anchor:auto!important}.fl-group{overflow-anchor:none}",
                all: ".fl-layer,.fl-layer *{overflow-anchor:none!important}",
                "relative-none": ".fl-group{position:static!important}",
                "z-auto": ".fl-layer{z-index:auto!important}",
                "no-content-visibility":
                  ".fl-group{content-visibility:visible!important}",
                "layer-hidden": ".fl-layer{display:none!important}",
                "layer-fixed-height": ".fl-layer{height:100%!important}",
                "layer-no-contain": ".fl-layer,.fl-group{contain:none!important}",
              }
              if (css[mode]) {
                const s = document.createElement("style")
                s.textContent = css[mode]
                document.head.append(s)
              }
              function dummy() {
                const el = document.createElement("div")
                el.style.cssText =
                  "position:absolute;top:0;left:0;right:0;pointer-events:none;overflow-anchor:none;height:40000px"
                if (mode === "dummy-grow-static") el.style.position = "static"
                const child = el.appendChild(document.createElement("div"))
                child.style.cssText = "position:absolute;top:0;height:40000px;width:9px"
                track.append(el)
                const grow = (d: number) => {
                  const t = mode === "dummy-child-grow" ? child : el
                  if (mode === "dummy-grow-top") child.style.top = d + "px"
                  if (mode.includes("grow"))
                    t.style.height = parseFloat(t.style.height) + d + "px"
                }
                return { insert: () => grow(20), remove: () => grow(-20) }
              }
              const create = () =>
                mode === "none"
                  ? undefined
                  : mode === "none-read"
                    ? {
                        insert: () => track.offsetHeight,
                        remove: () => track.offsetHeight,
                      }
                    : mode.startsWith("dummy")
                      ? dummy()
                      : w.lib.createTextLayer({
                      container: track,
                      scrollElement: scroller,
                      count: ids.length,
                      getText: (i: number) => ["row " + ids[i], "n"],
                      columns: [0, 120],
                      rowHeight: 20,
                      groupSize: 50,
                    })
              const space = document.createElement("div")
              const flow = app !== "spacer"
              let layer: any
              function draw() {
                if (flow) return
                const from = Math.max(0, Math.floor(scroller.scrollTop / 20) - 5)
                space.style.height = from * 20 + "px"
                const near = ids.slice(from, from + 60)
                const live = new Set(near)
                for (const [id, el] of drawn)
                  if (!live.has(id)) (el.remove(), drawn.delete(id))
                let last: HTMLElement = space
                for (const id of near) {
                  const el = drawn.get(id) ?? make(id)
                  if (last.nextSibling !== el) last.after(el)
                  last = el
                }
              }
              if (app !== "flow-layer-last") layer = create()
              if (flow) {
                track.style.height = ""
                track.append(...ids.map(make))
              } else {
                track.style.height = "40000px"
                track.append(space)
                draw()
                scroller.addEventListener("scroll", draw)
              }
              if (app === "flow-layer-last") layer = create()
              if (mode.endsWith("layer-present")) layer = undefined
              if (mode === "dummy-grow-static") track.firstElementChild!.remove()
              const moved: (number | string)[] = []
              for (const top of [20010, 9010, 30010]) {
                scroller.scrollTop = top
                await sleep(wait)
                const id = ids[top / 20 + 2.5]
                const y = () => drawn.get(id)?.getBoundingClientRect().top ?? NaN
                for (const kind of ["in", "out"]) {
                  const start = y()
                  for (const at of [400, 300, 200, 30]) {
                    if (kind === "in") {
                      const added = next++
                      if (flow) drawn.get(ids[at])!.before(make(added))
                      ids.splice(at, 0, added)
                      layer?.insert(at)
                    } else {
                      const [gone] = ids.splice(at, 1)
                      if (flow) drawn.get(gone)!.remove()
                      layer?.remove(at)
                    }
                  }
                  draw()
                  await sleep(wait)
                  moved.push(Math.round(y() - start))
                }
              }
              return [CSS.supports("overflow-anchor", "none"), ...moved].join(" ")
            },
            { app, mode, wait },
          )
          console.log("PROBE", name, app, mode, wait, "|", out)
          await page.close()
        }
    await browser.close()
  })
