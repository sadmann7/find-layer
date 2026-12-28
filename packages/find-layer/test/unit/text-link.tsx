import { useLayoutEffect, useRef } from "react"
import { createRoot } from "react-dom/client"
import { List, type RowComponentProps } from "react-window"
import { useReactWindowTextLayer, useTextLayer } from "../../src/react/index.ts"

const count = 300
const rowHeight = 20
const getText = (i: number) => (i === 137 ? "zebracrossing" : `ordinary ${i}`)

function OwnList() {
  const scrollRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const rowsRef = useRef<string[]>(null)
  useTextLayer({
    scrollRef,
    containerRef,
    count,
    rowHeight,
    getText: (i) => rowsRef.current![i],
  })
  useLayoutEffect(() => {
    rowsRef.current = Array.from({ length: count }, (_, i) => getText(i))
  }, [])
  return (
    <div ref={scrollRef} style={{ height: 300, overflow: "auto" }}>
      <div
        ref={containerRef}
        style={{ position: "relative", height: count * rowHeight }}
      />
    </div>
  )
}

function Row({ style }: RowComponentProps) {
  return <div style={style} />
}

function ReactWindowList() {
  const listRef = useRef(null)
  useReactWindowTextLayer({ listRef, count, rowHeight, getText })
  return (
    <List
      listRef={listRef}
      rowComponent={Row}
      rowCount={count}
      rowHeight={rowHeight}
      rowProps={{}}
      style={{ height: 300 }}
    />
  )
}

function App() {
  useLayoutEffect(() => {
    document.documentElement.dataset.committed = "1"
  }, [])
  return location.search === "?react-window" ? (
    <ReactWindowList />
  ) : (
    <OwnList />
  )
}

createRoot(document.getElementById("root")!).render(<App />)
