// The README's React and TanStack Virtual snippets, as a developer writes them.
import { useRef } from "react"
import { useVirtualizer, useWindowVirtualizer } from "@tanstack/react-virtual"
import { useTanstackTextLayer } from "find-layer/react"
import { createTanstackTextLayer } from "find-layer/tanstack-virtual"
import { wrapText } from "find-layer/wrap"
import { useTanstackTextLayer as useTanstackWrapLayer } from "find-layer/wrap/react"

const items = [{ id: "a", text: "alpha" }]

export function List() {
  const scrollRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 28,
  })
  const layer = useTanstackTextLayer(virtualizer, {
    containerRef,
    getText: (i) => items[i].text,
    rowHeight: 28,
  })
  const inner = containerRef.current
  if (inner)
    createTanstackTextLayer(virtualizer, {
      container: inner,
      getText: (i) => items[i].text,
    }).destroy()
  return layer ? null : (
    <div ref={scrollRef}>
      <div ref={containerRef} />
    </div>
  )
}

export function WindowList() {
  const containerRef = useRef<HTMLDivElement>(null)
  const virtualizer = useWindowVirtualizer({
    count: items.length,
    estimateSize: () => 28,
  })
  useTanstackTextLayer(virtualizer, {
    containerRef,
    getText: (i) => [items[i].id, items[i].text],
    columns: "120px 1fr",
  })
  return <div ref={containerRef} />
}

export function Chat() {
  const containerRef = useRef<HTMLDivElement>(null)
  const virtualizer = useWindowVirtualizer({
    count: items.length,
    estimateSize: () => 90,
  })
  useTanstackTextLayer(virtualizer, {
    containerRef,
    wrap: wrapText,
    getText: () => document.createElement("p"),
    getRowClass: (i) => `message ${items[i].id}`,
    getRowId: (i) => `text-${items[i].id}`,
  })
  return <div ref={containerRef} />
}

export function ChatWithoutCore() {
  const containerRef = useRef<HTMLDivElement>(null)
  const virtualizer = useWindowVirtualizer({
    count: items.length,
    estimateSize: () => 90,
  })
  useTanstackWrapLayer(virtualizer, {
    containerRef,
    getText: () => document.createElement("p"),
    getRowClass: (i) => `message ${items[i].id}`,
    getRowId: (i) => `text-${items[i].id}`,
  })
  return <div ref={containerRef} />
}
