// The test page's list, drawn by a real virtualizer through find-layer's adapters.
import type { TextLayer } from "find-layer"
import type { ListOptions, MountedList } from "./shared.ts"
import type { CSSProperties } from "react"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import {
  Virtualizer,
  elementScroll,
  observeElementOffset,
  observeElementRect,
} from "@tanstack/virtual-core"
import { Virtualizer as VirtuaVirtualizer } from "virtua"
import { List, type RowComponentProps } from "react-window"
import { createTanstackTextLayer } from "../../../src/adapters/tanstack-virtual.ts"
import { appText } from "../../../src/app-text/index.ts"
import {
  useReactWindowTextLayer,
  useVirtuaTextLayer,
} from "../../../src/react/index.ts"

const DOTS = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#14b8a6",
  "#64748b",
  "#ec4899",
]

interface ListProps {
  o: ListOptions
  onReady: (layer: TextLayer) => void
  countRef: { current: MountedList["setCount"] | null }
}
function decoStyle(i: number, row: number) {
  return { height: row, "--dot": DOTS[i % DOTS.length] }
}

// The "app-text" list draws its own cells. In "app-cells" the layer's container
// is also beside the rows, as in a data grid.
function mountTanstack(
  kind: string,
  host: HTMLElement,
  o: ListOptions,
): MountedList {
  const isApp = kind.startsWith("app-")
  const track = document.createElement("div")
  track.id = "track"
  const deco = document.createElement("div")
  deco.id = "deco"
  track.append(deco)
  host.append(track)
  const container =
    kind === "app-cells"
      ? host.appendChild(document.createElement("div"))
      : track
  if (container !== track) container.className = "layer-box"
  const els = new Map<number, HTMLDivElement>()
  const v = new Virtualizer({
    count: o.count,
    getScrollElement: () => host,
    estimateSize: () => o.ROW,
    overscan: 4,
    observeElementRect,
    observeElementOffset,
    scrollToFn: elementScroll,
    onChange: () => render(),
  })
  function render() {
    track.style.height = container.style.height = v.getTotalSize() + "px"
    const keep = new Set<number>()
    for (const item of v.getVirtualItems()) {
      keep.add(item.index)
      let el = els.get(item.index)
      if (!el) {
        el = deco.appendChild(document.createElement("div"))
        el.className = "d"
        if (isApp) {
          el.style.gridTemplateColumns = String(o.columns)
          for (const text of o.getText(item.index) as string[]) {
            const cell = el.appendChild(document.createElement("span"))
            cell.className = "app-cell"
            cell.textContent = text
          }
        }
        els.set(item.index, el)
      }
      el.style.top = item.start + "px"
      el.style.height = item.size + "px"
      el.classList.toggle("odd", item.index % 2 === 1)
      el.style.setProperty("--dot", DOTS[item.index % DOTS.length])
    }
    for (const [i, el] of els)
      if (!keep.has(i)) {
        el.remove()
        els.delete(i)
      }
  }
  v._didMount()
  v._willUpdate()
  render()
  const { layer } = createTanstackTextLayer(v, {
    container,
    getText: o.getText,
    ...(isApp
      ? {
          rowHeight: o.ROW,
          visibleText: appText(
            kind === "app-cells" ? { cells: ".app-cell" } : {},
          ),
        }
      : { columns: o.columns }),
    onReveal: o.onReveal,
    scrollToRow: o.scrollToRow,
    split: o.split,
  })
  return {
    scroller: host,
    layer,
    setCount(count) {
      v.setOptions({ ...v.options, count })
      v._willUpdate()
      for (const el of els.values()) el.remove()
      els.clear()
      render()
    },
  }
}

function VirtuaList({
  o,
  scrollRef,
  onReady,
  countRef,
}: ListProps & { scrollRef: { current: HTMLElement } }) {
  const [count, setCount] = useState(o.count)
  const handleRef = useRef(null)
  const containerRef = useRef(null)
  useLayoutEffect(() => {
    countRef.current = setCount
  }, [countRef])
  const layer = useVirtuaTextLayer({
    handleRef,
    containerRef,
    scrollRef,
    count,
    getText: o.getText,
    columns: o.columns,
    onReveal: o.onReveal,
    scrollToRow: o.scrollToRow,
    split: o.split,
  })
  useEffect(() => {
    if (layer) onReady(layer)
  }, [layer, onReady])
  return (
    <div ref={containerRef} style={{ position: "relative" }}>
      <VirtuaVirtualizer
        ref={handleRef}
        scrollRef={scrollRef}
        itemSize={o.ROW}
        data={Array.from({ length: count })}
        onResize={() => layer?.measure()}
      >
        {(_, i) => (
          <div
            key={i}
            className={"dv" + (i % 2 ? " odd" : "")}
            style={decoStyle(i, o.ROW)}
          />
        )}
      </VirtuaVirtualizer>
    </div>
  )
}

function Row({ index, style }: RowComponentProps) {
  return (
    <div
      className={"dv" + (index % 2 ? " odd" : "")}
      style={{ ...style, "--dot": DOTS[index % DOTS.length] } as CSSProperties}
    />
  )
}

function ReactWindowList({ o, onReady, countRef }: ListProps) {
  const [count, setCount] = useState(o.count)
  const listRef = useRef(null)
  useLayoutEffect(() => {
    countRef.current = setCount
  }, [countRef])
  const layer = useReactWindowTextLayer({
    listRef,
    count,
    rowHeight: o.ROW,
    getText: o.getText,
    columns: o.columns,
    onReveal: o.onReveal,
    scrollToRow: o.scrollToRow,
    split: o.split,
  })
  useEffect(() => {
    if (layer) onReady(layer)
  }, [layer, onReady])
  return (
    <List<object>
      listRef={listRef}
      rowComponent={Row}
      rowCount={count}
      rowHeight={o.ROW}
      rowProps={{}}
      overscanCount={4}
      style={{ height: "100%", overflowAnchor: "none" }}
    />
  )
}

function mountReact(kind: string, host: HTMLElement, o: ListOptions) {
  return new Promise<MountedList>((resolve) => {
    const countRef: ListProps["countRef"] = { current: null }
    const root = createRoot(host)
    let scroller = host
    const scrollRef = { current: host }
    const onReady = (layer: TextLayer) => {
      if (kind === "react-window") scroller = layer.element.parentElement!
      resolve({
        get scroller() {
          return scroller
        },
        layer,
        setCount(count) {
          flushSync(() => countRef.current!(count))
        },
      })
    }
    if (kind === "react-window") host.classList.add("rw")
    // Firefox stops looking for a text link's words once the page has loaded,
    // and this bundle arrives just before that.
    flushSync(() =>
      root.render(
        kind === "virtua" ? (
          <VirtuaList
            o={o}
            scrollRef={scrollRef}
            onReady={onReady}
            countRef={countRef}
          />
        ) : (
          <ReactWindowList o={o} onReady={onReady} countRef={countRef} />
        ),
      ),
    )
  })
}

export function mountList(
  kind: string,
  host: HTMLElement,
  options: ListOptions,
) {
  if (kind === "tanstack" || kind.startsWith("app-"))
    return Promise.resolve(mountTanstack(kind, host, options))
  return mountReact(kind, host, options)
}
