import { useRef, useState } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { useVirtualizer } from "@tanstack/react-virtual"
import type { TextLayer } from "find-layer"
import { useTanstackTextLayer, useTextLayer } from "../../src/react/index.ts"
import { followRows } from "../../src/adapters/edits.ts"
import { wrapText } from "../../src/wrap/index.ts"

interface ListProps {
  initial: string[]
  kind: string
  onRender(layer: TextLayer | null, setRows: (rows: string[]) => void): void
}

const ROW = 20

function useKind(kind: string, rows: string[]) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const common = {
    containerRef,
    rowHeight: ROW,
    getText: (i: number) => rows[i],
    wrap: kind === "wrap" ? wrapText : undefined,
  }
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW,
  })
  const layer =
    kind === "tanstack"
      ? useTanstackTextLayer(virtualizer, common)
      : useTextLayer({ ...common, count: rows.length, scrollRef })
  return { layer, scrollRef, containerRef }
}

function List({ initial, kind, onRender }: ListProps) {
  const [rows, setRows] = useState(initial)
  const { layer, scrollRef, containerRef } = useKind(kind, rows)
  onRender(layer, setRows)
  return (
    <div ref={scrollRef} style={{ height: 100, width: 300, overflow: "auto" }}>
      <div
        ref={containerRef}
        style={{ position: "relative", height: rows.length * ROW }}
      />
    </div>
  )
}

const frame = () => new Promise(requestAnimationFrame)

export async function mountRows(kind: string, initial: string[]) {
  const host = document.body.appendChild(document.createElement("div"))
  const root = createRoot(host)
  let rows = initial
  let setRows: (rows: string[]) => void
  const layer = await new Promise<TextLayer>((resolve) => {
    root.render(
      <List
        initial={initial}
        kind={kind}
        onRender={(nextLayer, set) => {
          setRows = set
          if (nextLayer) resolve(nextLayer)
        }}
      />,
    )
  })
  const wrongRow = () =>
    layer.count === rows.length
      ? rows.findIndex((text, i) => layer.rows.heldText(i) !== text)
      : rows.length
  return {
    layer,
    setRows: (next: string[]) => flushSync(() => setRows(next)),
    async change(next: string[]) {
      rows = next
      flushSync(() => setRows(next))
      const end = performance.now() + 3000
      while (wrongRow() >= 0 && performance.now() < end) await frame()
      return wrongRow()
    },
    destroy() {
      root.unmount()
      host.remove()
    },
  }
}

function seededRandom(seed: number) {
  return (max: number) => {
    seed = (seed * 48271) % 2147483647
    return seed % max
  }
}

export async function changeAtRandom(kind: string, seed: number) {
  const random = seededRandom(seed)
  const pick = (n: number) =>
    Array.from(
      { length: n },
      () => ["open", "open", "open", "closed"][random(4)],
    )
  let rows = pick(300)
  const list = await mountRows(kind, rows)
  for (let step = 0; step < 15; step++) {
    const before = rows
    for (let i = random(3); i >= 0; i--) {
      const added = pick(random(4))
      rows = rows.toSpliced(random(rows.length + 1), random(4), ...added)
    }
    const row = await list.change(rows)
    if (row >= 0) return { seed, step, row, before, rows }
  }
  list.destroy()
}

export async function changeBeforeCount(change: "add" | "drop") {
  const container = document.body.appendChild(document.createElement("div"))
  const rows = Array.from({ length: 1000 }, (_, i) => `Message ${i}`)
  const layer = wrapText({
    container,
    scrollElement: window,
    count: rows.length,
    getText: (i) => rows[i],
  })
  const match = layer.select(990, 0, 0, 7)!
  followRows(
    layer,
    () => {},
    () => rows.length,
  ).follow()
  if (change === "add")
    rows.unshift(...rows.slice(0, 20).map((text) => `Older ${text}`))
  else rows.shift()
  await new Promise((resolve) => setTimeout(resolve, 1500))
  layer.setCount(rows.length)
  const isCurrent = rows.every((text, i) => layer.rows.heldText(i) === text)
  const place = layer.rowOf(match.startContainer)
  layer.destroy()
  return { isCurrent, count: layer.count, place }
}

export async function changeWhileComparing() {
  const container = document.body.appendChild(document.createElement("div"))
  let rows = Array.from({ length: 12_000 }, (_, i) => `Message ${i}`)
  let changesAt = -1
  const layer = wrapText({
    container,
    scrollElement: window,
    count: rows.length,
    getText(i) {
      if (i === changesAt) {
        changesAt = -1
        rows = [...rows.slice(2), "New 1", "New 2"]
      }
      return rows[i]
    },
  })
  const match = layer.select(9000, 0, 0, 7)!
  const follower = followRows(
    layer,
    () => {},
    () => rows.length,
  )
  follower.follow()
  changesAt = 6001
  await new Promise((resolve) => setTimeout(resolve, 400))
  follower.follow()
  const place = layer.rowOf(match.startContainer)
  const isCurrent = rows.every((text, i) => layer.rows.heldText(i) === text)
  layer.destroy()
  return { isCurrent, place }
}
