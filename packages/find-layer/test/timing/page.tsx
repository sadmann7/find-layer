import { useRef, useEffect } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { createTextLayer, type TextLayer, type TextLayerOptions } from "../../src/core/text-layer"
import { useTextLayer } from "../../src/react/index.ts"
import { mountList as vue } from "../../site/src/vue.ts"
import { mountList as svelte } from "../../site/src/svelte.ts"
import { mountList as angular } from "../../site/src/angular.ts"

export interface Case {
  count: number
  varying?: boolean
  fraction?: number
  columns?: number[]
  groupSize?: number
  zoom?: string
  zoomBack?: boolean
}

export function optionsOf(c: Case) {
  const starts = new Float64Array(c.count * 2 + 1)
  const sizeOf = (i: number) => (c.varying ? 20 + ((i * 7) % 13) + (c.fraction ?? 0) : 20)
  for (let i = 0; i < c.count * 2; i++) starts[i + 1] = starts[i] + sizeOf(i)
  const extra: Partial<TextLayerOptions> = {
    getText: (i) => (c.columns ? [`ID-${i}`, `word${i}`] : `row ${i} word${i}`),
    columns: c.columns,
    groupSize: c.groupSize,
    ...(c.varying
      ? { rowHeight: undefined, getRowStart: (i: number) => starts[i], getRowSize: sizeOf }
      : { rowHeight: 20 }),
  }
  return { extra, height: starts[c.count], starts }
}

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r)))

function mountReact(host: HTMLElement, c: Case, extra: Partial<TextLayerOptions>, height: number) {
  return new Promise<{ layer: TextLayer; destroy(): void }>((resolve) => {
    const root = createRoot(host)
    function List() {
      const scrollRef = useRef<HTMLDivElement>(null)
      const containerRef = useRef<HTMLDivElement>(null)
      const layer = useTextLayer({ ...(extra as TextLayerOptions), count: c.count, containerRef, scrollRef })
      useEffect(() => {
        if (layer) resolve({ layer, destroy: () => flushSync(() => root.unmount()) })
      }, [layer])
      return (
        <div ref={scrollRef} id="scroller">
          <div ref={containerRef} id="track" style={{ height }} />
        </div>
      )
    }
    root.render(<List />)
  })
}

export async function mount(kind: string, c: Case) {
  const host = document.getElementById("root")!
  host.replaceChildren()
  const { extra, height, starts } = optionsOf(c)
  let layer: TextLayer
  let destroy: () => unknown
  if (kind === "react") ({ layer, destroy } = await mountReact(host, c, extra, height))
  else {
    const scroller = host.appendChild(document.createElement("div"))
    scroller.id = "scroller"
    if (kind === "core" || kind === "core-host-first") {
      const track = scroller.appendChild(document.createElement("div"))
      track.id = "track"
      track.style.height = height + "px"
      layer = createTextLayer({ ...(extra as TextLayerOptions), count: c.count, container: track, scrollElement: scroller })
      destroy = () => {
        if (kind === "core-host-first") scroller.remove()
        layer.destroy()
        scroller.remove()
      }
    } else {
      const mountList = { vue, svelte, angular, solid: (window as any).solid }[kind]!
      const list = await mountList("core", scroller, { ROW: 20, count: c.count, getText: extra.getText as any, extra } as any)
      layer = list.layer
      destroy = () => list.destroy!()
    }
  }
  if (c.zoom) {
    document.documentElement.style.zoom = c.zoom
    await frame()
    layer.sync()
    if (c.zoomBack) {
      await frame()
      document.documentElement.style.zoom = ""
      await frame()
      layer.sync()
    }
  }
  await frame()
  await frame()
  return { layer, destroy, starts }
}

export async function timeUnmount(kind: string, c: Case) {
  const { layer, destroy } = await mount(kind, c)
  const position = getComputedStyle(layer.element.lastElementChild!).position
  const t = performance.now()
  await destroy()
  void document.body.offsetHeight
  const ms = performance.now() - t
  await frame()
  const total = performance.now() - t
  if (layer.element.isConnected) throw new Error(kind + " left the layer")
  return { ms, total, position }
}

export async function timeOps(c: Case) {
  const t0 = performance.now()
  const { layer, destroy, starts } = await mount("core", c)
  const out: Record<string, number> = { mount: performance.now() - t0 }
  const scroller = document.getElementById("scroller")!
  const time = (name: string, run: () => void) => {
    const t = performance.now()
    run()
    void scroller.offsetHeight
    layer.element.lastElementChild!.getBoundingClientRect()
    out[name] = performance.now() - t
  }
  const edits = c.varying ? 10 : 10
  time("scroll50", () => {
    for (let i = 0; i < 50; i++) {
      scroller.scrollTop = (starts[c.count - 100] * i) / 50
      layer.sync()
      void scroller.offsetHeight
    }
  })
  await frame()
  time("measure5", () => { for (let i = 0; i < 5; i++) { layer.measure(); void layer.element.getBoundingClientRect() } })
  time("insert10", () => { for (let i = 0; i < edits; i++) { layer.insert(c.count >> 1); void layer.element.getBoundingClientRect() } })
  time("remove10", () => { for (let i = 0; i < edits; i++) { layer.remove(c.count >> 1); void layer.element.getBoundingClientRect() } })
  await frame()
  time("removeHalf", () => layer.remove(1, c.count >> 1))
  await frame()
  time("reset", () => layer.reset(c.count))
  await frame()
  await destroy()
  return out
}

export async function drift(c: Case) {
  const { layer, destroy, starts } = await mount("core", c)
  const top = layer.element.getBoundingClientRect().top
  const zoom = Number(c.zoom && !c.zoomBack ? c.zoom : 1)
  const size = c.groupSize ?? 100
  let max = 0
  let end = 0
  const groups = layer.element.querySelectorAll(".fl-group:not(.fl-ruler)")
  groups.forEach((el, k) => {
    const box = el.getBoundingClientRect()
    max = Math.max(max, Math.abs(box.top - top - starts[k * size] * zoom))
    end = box.bottom - top - starts[Math.min(c.count, (k + 1) * size)] * zoom
  })
  await destroy()
  return { max, end, scrollers: groups.length }
}

export const fill = (c: Case) => mount("core", c)
