import { useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { useVirtualizer } from "@tanstack/react-virtual"
import { useTanstackTextLayer } from "../../src/react/index.ts"

export interface Row {
  id: number
  text: string
}

declare global {
  interface Window {
    rows: Row[]
    showRows(rows: Row[]): void
  }
}

const COUNT = 20_000
const HEIGHT = 28

const isRepeated = location.search === "?repeated"
const firstMatch = isRepeated ? 407 : 7

const allRows = Array.from({ length: COUNT }, (_, id) => ({
  id,
  text: `${isRepeated ? "Order" : `Order ${id}`} ${id % 4999 === firstMatch ? "marigold" : "plain"}`,
}))

function List() {
  const [rows, setRows] = useState(allRows)
  const scrollRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => HEIGHT,
  })
  useTanstackTextLayer(virtualizer, {
    containerRef,
    rowHeight: HEIGHT,
    getText: (i) => rows[i].text,
  })
  window.rows = rows
  window.showRows = (next) => flushSync(() => setRows(next))
  return (
    <div ref={scrollRef} style={{ height: 600, width: 640, overflow: "auto" }}>
      <div
        ref={containerRef}
        style={{ position: "relative", height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map(({ index, start }) => (
          <div
            key={index}
            data-id={rows[index].id}
            style={{
              position: "absolute",
              top: start,
              left: 0,
              right: 0,
              height: HEIGHT,
              boxSizing: "border-box",
              borderBottom: "1px solid #ddd",
            }}
          />
        ))}
      </div>
    </div>
  )
}

createRoot(document.getElementById("root")!).render(<List />)
