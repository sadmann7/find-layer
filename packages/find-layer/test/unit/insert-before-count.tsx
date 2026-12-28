import { useLayoutEffect, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import type { TextLayer } from "find-layer"
import { useTextLayer } from "../../src/react/index.ts"
import { wrapText } from "../../src/wrap/index.ts"

const ROW = 20
const PLACED = 100

export async function insertBeforeCount(isWrapped: boolean) {
  const rows = Array.from({ length: PLACED }, (_, i) => `Message ${i}`)
  const list: { layer: TextLayer | null; setCount(count: number): void } = {
    layer: null,
    setCount() {},
  }
  function List() {
    const [count, setCount] = useState(rows.length)
    const scrollRef = useRef<HTMLDivElement>(null)
    const containerRef = useRef<HTMLDivElement>(null)
    const layer = useTextLayer({
      scrollRef,
      containerRef,
      count,
      wrap: isWrapped ? wrapText : undefined,
      getText: (i) => rows[i],
      getRowStart: (i) => (i < PLACED ? i * ROW : 0),
      getRowSize: () => ROW,
    })
    useLayoutEffect(() => {
      Object.assign(list, { layer, setCount })
    }, [layer])
    return (
      <div ref={scrollRef} style={{ height: 100, overflow: "auto" }}>
        <div ref={containerRef} style={{ position: "relative" }} />
      </div>
    )
  }
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  const frame = () => new Promise(requestAnimationFrame)
  root.render(<List />)
  while (!list.layer) await frame()
  const heights = []
  for (const text of ["First", "Second"]) {
    rows.push(text)
    list.layer.insert(rows.length - 1)
    heights.push(list.layer.element.offsetHeight)
    flushSync(() => list.setCount(rows.length))
    await frame()
    heights.push(list.layer.element.offsetHeight)
  }
  root.unmount()
  host.remove()
  return heights
}
