import { StrictMode, useEffect, useLayoutEffect, useRef } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"
import { List, type RowComponentProps } from "react-window"
import { Virtualizer } from "virtua"
import type { TextLayer, TextLayerOptions } from "../../src/core/index.ts"
import { createTextLayer } from "../../src/core/index.ts"
import {
  useReactWindowTextLayer,
  useTextLayer,
  useVirtuaTextLayer,
} from "../../src/react/index.ts"

declare global {
  interface Window {
    layerCounts: typeof layerCounts
    problems: string[]
    rowTop: typeof rowTop
  }
}

const count = 300
const rowHeight = 20
const getText = (i: number) => (i === 137 ? "zebracrossing" : `ordinary ${i}`)

const layerCounts = { created: 0, destroyed: 0, staleReads: 0 }

function countLayers(options: TextLayerOptions) {
  let isDestroyed = false
  const layer = createTextLayer({
    ...options,
    wrap: undefined,
    getText(i) {
      if (isDestroyed) layerCounts.staleReads++
      return options.getText(i)
    },
  })
  layerCounts.created++
  lastLayer = layer
  const { destroy } = layer
  layer.destroy = () => {
    isDestroyed = true
    layerCounts.destroyed++
    destroy()
  }
  return layer
}

let lastLayer: TextLayer

function rowTop(index: number) {
  const range = lastLayer.select(index, 0, 0, 1)
  const { top } = lastLayer.element.getBoundingClientRect()
  return range && Math.floor(range.getBoundingClientRect().top - top)
}

const allRows = Array.from({ length: count }, (_, i) => getText(i))

function Rows({ onRows }: { onRows: (rows: string[]) => void }) {
  useEffect(() => onRows(allRows))
  return null
}

function LateSizesList() {
  const scrollRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const sizeRef = useRef<number>(null)
  const size = () => sizeRef.current ?? rowHeight
  useTextLayer({
    scrollRef,
    containerRef,
    count,
    getText,
    getRowStart: (i) => i * size(),
    getRowSize: size,
    wrap: countLayers,
  })
  return (
    <div
      ref={scrollRef}
      className="scroller"
      style={{ height: 300, overflow: "auto" }}
    >
      <div
        ref={containerRef}
        style={{ position: "relative", height: count * 40 }}
      />
      <Rows
        onRows={() => {
          sizeRef.current = 40
        }}
      />
    </div>
  )
}

function OwnList({ isLate = false }) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const rowsRef = useRef<string[]>(null)
  useTextLayer({
    scrollRef,
    containerRef,
    count,
    rowHeight,
    getText: (i) => rowsRef.current![i],
    wrap: countLayers,
  })
  useLayoutEffect(() => {
    if (!isLate) rowsRef.current = allRows
  }, [isLate])
  return (
    <div
      ref={scrollRef}
      className="scroller"
      style={{ height: 300, overflow: "auto" }}
    >
      <div
        ref={containerRef}
        style={{ position: "relative", height: count * rowHeight }}
      />
      {isLate && (
        <Rows
          onRows={(rows) => {
            rowsRef.current = rows
          }}
        />
      )}
    </div>
  )
}

function Row({ style }: RowComponentProps) {
  return <div style={style} />
}

function VirtuaList() {
  const scrollRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const handleRef = useRef(null)
  useVirtuaTextLayer({
    handleRef,
    containerRef,
    scrollRef,
    count,
    getText,
    wrap: countLayers,
  })
  return (
    <div
      ref={scrollRef}
      className="scroller"
      style={{ height: 300, overflow: "auto" }}
    >
      <div ref={containerRef} style={{ position: "relative" }}>
        <Virtualizer ref={handleRef} scrollRef={scrollRef} itemSize={rowHeight}>
          {Array.from({ length: count }, (_, i) => (
            <div key={i} style={{ height: rowHeight }} />
          ))}
        </Virtualizer>
      </div>
    </div>
  )
}

function ReactWindowList() {
  const listRef = useRef(null)
  useReactWindowTextLayer({
    listRef,
    count,
    rowHeight,
    getText,
    wrap: countLayers,
  })
  return (
    <List
      listRef={listRef}
      rowComponent={Row}
      rowCount={count}
      rowHeight={rowHeight}
      rowProps={{}}
      className="scroller"
      style={{ height: 300 }}
    />
  )
}

const lists = {
  own: OwnList,
  "late-rows": () => <OwnList isLate />,
  "late-sizes": LateSizesList,
  virtua: VirtuaList,
  "react-window": ReactWindowList,
}

let root: Root

// Its effect runs before the list's, so the app unmounts before the hook's
// microtask runs.
function Unmount() {
  useLayoutEffect(() => {
    queueMicrotask(() => root.unmount())
  }, [])
  return null
}

export function App({ search }: { search: string }) {
  const params = new URLSearchParams(search)
  const List = lists[params.get("list") as keyof typeof lists]
  useLayoutEffect(() => {
    document.documentElement.dataset.committed = "1"
  }, [])
  return (
    <>
      {params.get("mode") === "unmount-strict" && <Unmount />}
      <List />
    </>
  )
}

if (typeof document !== "undefined") {
  window.layerCounts = layerCounts
  window.problems = []
  window.rowTop = rowTop
  const container = document.getElementById("root")!
  const list = <App search={location.search} />
  // React only repeats effects on the first mount when StrictMode is the root.
  const isStrict = location.search.includes("strict")
  const app = isStrict ? <StrictMode>{list}</StrictMode> : list
  if (container.hasChildNodes())
    root = hydrateRoot(container, app, {
      onRecoverableError: (error) => window.problems.push(String(error)),
    })
  else {
    root = createRoot(container)
    root.render(app)
  }
}
