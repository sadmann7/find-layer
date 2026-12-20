import React, { useEffect, useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { useVirtualizer } from "@tanstack/react-virtual"
import { useTanstackTextLayer, useTextLayer } from "../../src/react/index.ts"

const ROW = 20

function App() {
  const [rows, setRows] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    const timer = setTimeout(
      () =>
        setRows(
          Array.from({ length: 5000 }, (_, i) => ({
            id: `ID-${i}`,
            name: `name${i}`,
          })),
        ),
      50,
    )
    return () => clearTimeout(timer)
  }, [])
  const scrollRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW,
    overscan: 5,
  })
  const layer = useTanstackTextLayer(virtualizer, {
    containerRef: innerRef,
    getText: (i) => (rows[i] ? [rows[i].id, rows[i].name] : ""),
    rowHeight: ROW,
    columns: [0, 120],
  })
  window.app = { layer, rows: rows.length }
  return (
    <div
      ref={scrollRef}
      id="scroller"
      style={{
        height: 300,
        width: 400,
        overflow: "auto",
        font: "14px/1 monospace",
        color: "#000",
      }}
    >
      <div
        ref={innerRef}
        style={{ height: virtualizer.getTotalSize(), position: "relative" }}
      >
        {virtualizer.getVirtualItems().map((item) => (
          <div
            key={item.key}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              height: ROW,
              transform: `translateY(${item.start}px)`,
              background: item.index % 2 ? "rgb(200, 220, 255)" : "#fff",
            }}
          />
        ))}
      </div>
    </div>
  )
}

function DelayedList() {
  const containerRef = useRef<HTMLDivElement>(null)
  useTextLayer({
    containerRef,
    scrollRef: "window",
    count: 1,
    getText: () => "ready",
  })
  useEffect(() => {
    const { dataset } = document.body
    dataset.commits = String(Number(dataset.commits ?? 0) + 1)
  })
  return <Results containerRef={containerRef} />
}

function Results({
  containerRef,
}: {
  containerRef: React.RefObject<HTMLDivElement | null>
}) {
  const [key, setKey] = useState(0)
  return (
    <>
      {!!key && (
        <section key={key}>
          <div ref={containerRef} />
        </section>
      )}
      <button onClick={() => setKey(key + 1)}>
        {key ? "Replace list" : "Mount list"}
      </button>
    </>
  )
}

const host = document.getElementById("root")!
const root =
  location.search === "?shadow" ? host.attachShadow({ mode: "open" }) : host
createRoot(root).render(location.search ? <DelayedList /> : <App />)
