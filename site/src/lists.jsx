// The test page's list, drawn by a real virtualizer through find-layer's adapters.
import { useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { Virtualizer, elementScroll, observeElementOffset, observeElementRect } from "@tanstack/virtual-core"
import { Virtualizer as VirtuaVirtualizer } from "virtua"
import { List } from "react-window"
import { createTanstackTextLayer } from "../../src/adapters/tanstack-virtual"
import { useReactWindowTextLayer, useVirtuaTextLayer } from "../../src/adapters/react"

const DOTS = ["#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6", "#14b8a6", "#64748b", "#ec4899"]

function decoStyle(i, row) {
  return { height: row, "--dot": DOTS[i % DOTS.length] }
}

function mountTanstack(host, o) {
  const track = document.createElement("div")
  track.id = "track"
  const deco = document.createElement("div")
  deco.id = "deco"
  track.append(deco)
  host.append(track)
  const els = new Map()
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
    track.style.height = v.getTotalSize() + "px"
    const keep = new Set()
    for (const item of v.getVirtualItems()) {
      keep.add(item.index)
      let el = els.get(item.index)
      if (!el) {
        el = deco.appendChild(document.createElement("div"))
        el.className = "d"
        els.set(item.index, el)
      }
      el.style.top = item.start + "px"
      el.style.height = item.size + "px"
      el.classList.toggle("odd", item.index % 2 === 1)
      el.style.setProperty("--dot", DOTS[item.index % DOTS.length])
    }
    for (const [i, el] of els) if (!keep.has(i)) { el.remove(); els.delete(i) }
  }
  v._didMount()
  v._willUpdate()
  render()
  const { layer } = createTanstackTextLayer(v, {
    container: track,
    getText: o.getText,
    columns: o.columns,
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

function VirtuaList({ o, scrollRef, onReady, countRef }) {
  const [count, setCount] = useState(o.count)
  const handleRef = useRef(null)
  const containerRef = useRef(null)
  countRef.current = setCount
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
      <VirtuaVirtualizer ref={handleRef} scrollRef={scrollRef} itemSize={o.ROW} data={Array.from({ length: count })} onResize={() => layer?.measure()}>
        {(_, i) => <div key={i} className={"dv" + (i % 2 ? " odd" : "")} style={decoStyle(i, o.ROW)} />}
      </VirtuaVirtualizer>
    </div>
  )
}

function Row({ index, style }) {
  return <div className={"dv" + (index % 2 ? " odd" : "")} style={{ ...style, "--dot": DOTS[index % DOTS.length] }} />
}

function ReactWindowList({ o, onReady, countRef }) {
  const [count, setCount] = useState(o.count)
  const listRef = useRef(null)
  countRef.current = setCount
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
  return <List listRef={listRef} rowComponent={Row} rowCount={count} rowHeight={o.ROW} rowProps={{}} overscanCount={4} style={{ height: "100%", overflowAnchor: "none" }} />
}

function mountReact(kind, host, o) {
  return new Promise((resolve) => {
    const countRef = { current: null }
    const root = createRoot(host)
    let scroller = host
    const scrollRef = { current: host }
    const onReady = (layer) => {
      if (kind === "react-window") scroller = layer.element.parentElement
      resolve({
        get scroller() {
          return scroller
        },
        layer,
        setCount(count) {
          flushSync(() => countRef.current(count))
        },
      })
    }
    if (kind === "react-window") host.classList.add("rw")
    root.render(kind === "virtua" ? <VirtuaList o={o} scrollRef={scrollRef} onReady={onReady} countRef={countRef} /> : <ReactWindowList o={o} onReady={onReady} countRef={countRef} />)
  })
}

export function mountList(kind, host, options) {
  if (kind === "tanstack") return Promise.resolve(mountTanstack(host, options))
  return mountReact(kind, host, options)
}
