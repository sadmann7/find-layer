"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import type { ListView } from "@/components/comparison-list"
import { drawStrip, getGrid, STRIP_CELLS } from "@/lib/before-paint"

interface ReachStripProps {
  count: number
  matches: number[]
  view: ListView | null
  isFull: boolean
  onPick: (row: number) => void
}

export function ReachStrip({
  count,
  matches,
  view,
  isFull,
  onPick,
}: ReachStripProps) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const { resolvedTheme } = useTheme()
  const perCell = count / STRIP_CELLS

  const isDark = resolvedTheme === "dark"
  function draw() {
    const element = canvas.current!
    drawStrip(element, getGrid(element, STRIP_CELLS), {
      cells: STRIP_CELLS,
      count,
      matches,
      view,
      isFull,
      isDark,
    })
  }

  const onResize = React.useEffectEvent(draw)

  React.useEffect(() => {
    const observer = new ResizeObserver(() => onResize())
    observer.observe(canvas.current!)
    return () => observer.disconnect()
  }, [])

  React.useEffect(() => {
    // The theme's class lands after this effect, so the colors are read a frame later.
    const frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  })

  function onClick(event: React.MouseEvent<HTMLCanvasElement>) {
    const { columns, cellWidth, cellHeight } = getGrid(
      event.currentTarget,
      STRIP_CELLS,
    )
    const box = event.currentTarget.getBoundingClientRect()
    const column = Math.floor((event.clientX - box.left) / cellWidth)
    const cell =
      Math.floor((event.clientY - box.top) / cellHeight) * columns + column
    if (column >= columns || cell >= STRIP_CELLS) return
    const match = matches.find((row) => Math.floor(row / perCell) === cell)
    onPick(match ?? Math.floor(cell * perCell))
  }

  return (
    // In the flow, the drawing's own height would stretch the page.
    <div className="relative flex-1">
      <canvas
        ref={canvas}
        data-reach-strip
        aria-hidden
        suppressHydrationWarning
        onClick={onClick}
        className="absolute inset-0 size-full cursor-pointer bg-background text-foreground"
      />
    </div>
  )
}
