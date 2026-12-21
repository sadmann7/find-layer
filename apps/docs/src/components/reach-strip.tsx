"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import type { Example } from "@/components/comparison-data"
import type { ListView } from "@/components/comparison-list"

export const STRIP_CELLS = 100

interface ReachStripProps {
  example: Pick<Example, "count" | "matches">
  view: ListView | null
  isFull: boolean
  onPick: (row: number) => void
}

export function ReachStrip({ example, view, isFull, onPick }: ReachStripProps) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const { resolvedTheme } = useTheme()
  const perCell = example.count / STRIP_CELLS

  const isDark = resolvedTheme === "dark"
  const onResize = React.useEffectEvent(() =>
    drawStrip(canvas.current, { example, view, isFull, isDark }),
  )

  React.useEffect(() => {
    const observer = new ResizeObserver(() => onResize())
    observer.observe(canvas.current!)
    return () => observer.disconnect()
  }, [])

  React.useEffect(() => {
    // The theme's class lands after this effect, so the colors are read a frame later.
    const frame = requestAnimationFrame(() =>
      drawStrip(canvas.current, { example, view, isFull, isDark }),
    )
    return () => cancelAnimationFrame(frame)
  }, [example, view, isFull, isDark])

  function onClick(event: React.MouseEvent<HTMLCanvasElement>) {
    const { columns, cellWidth, cellHeight } = getGrid(event.currentTarget)
    const box = event.currentTarget.getBoundingClientRect()
    const column = Math.floor((event.clientX - box.left) / cellWidth)
    const cell =
      Math.floor((event.clientY - box.top) / cellHeight) * columns + column
    if (column >= columns || cell >= STRIP_CELLS) return
    const match = example.matches.find(
      (row) => Math.floor(row / perCell) === cell,
    )
    onPick(match ?? Math.floor(cell * perCell))
  }

  return (
    <canvas
      ref={canvas}
      aria-hidden
      onClick={onClick}
      className="block h-full w-full cursor-pointer bg-background text-foreground"
    />
  )
}

interface StripState {
  example: Pick<Example, "count" | "matches">
  view: ListView | null
  isFull: boolean
  isDark: boolean
}

function drawStrip(
  element: HTMLCanvasElement | null,
  { example, view, isFull, isDark }: StripState,
) {
  const perCell = example.count / STRIP_CELLS
  const context = element?.getContext("2d")
  if (!element || !context) return
  const { columns, cellWidth, cellHeight } = getGrid(element)
  const scale = window.devicePixelRatio || 1
  element.width = element.clientWidth * scale
  element.height = element.clientHeight * scale
  context.scale(scale, scale)
  const { color, backgroundColor } = getComputedStyle(element)
  const gap = Math.max(1.5, Math.min(cellWidth, cellHeight) * 0.2)
  const width = cellWidth - gap
  const height = cellHeight - gap
  const x = (cell: number) => (cell % columns) * cellWidth + gap / 2
  const y = (cell: number) => Math.floor(cell / columns) * cellHeight + gap / 2
  const first = view ? Math.floor(view.first / perCell) : -1
  const last = view ? Math.floor((view.end - 1) / perCell) : -1

  context.fillStyle = color
  context.strokeStyle = color
  for (let cell = 0; cell < STRIP_CELLS; cell++) {
    const isInView = cell >= first && cell <= last
    // A square holds many rows, so only the share that's drawn is filled.
    const share = isFull || !view ? 1 : getShare(view, cell, perCell)
    if (isInView && share < 1) {
      context.globalAlpha = 0.22
      context.strokeRect(x(cell) + 0.5, y(cell) + 0.5, width - 1, height - 1)
      context.globalAlpha = 1
      context.fillRect(x(cell), y(cell), Math.max(2, width * share), height)
    } else if (isInView || isFull) {
      context.globalAlpha = isInView ? 1 : 0.4
      context.fillRect(x(cell), y(cell), width, height)
    } else {
      context.globalAlpha = 0.22
      context.strokeRect(x(cell) + 0.5, y(cell) + 0.5, width - 1, height - 1)
    }
  }

  context.globalAlpha = 1
  for (const row of example.matches) {
    const cell = Math.floor(row / perCell)
    const canReach =
      isFull || (view !== null && row >= view.first && row < view.end)
    const box = [x(cell) - 1, y(cell) - 1, width + 2, height + 2] as const
    context.fillStyle = canReach ? "#ffd24c" : backgroundColor
    context.fillRect(...box)
    context.lineWidth = 1.5
    context.strokeStyle = isDark ? "#ffd24c" : "#8a6500"
    context.strokeRect(box[0] + 0.75, box[1] + 0.75, box[2] - 1.5, box[3] - 1.5)
  }
}

function getShare(view: ListView, cell: number, perCell: number) {
  const start = cell * perCell
  const end = start + perCell
  return (Math.min(end, view.end) - Math.max(start, view.first)) / perCell
}

function getGrid(element: HTMLElement) {
  const { clientWidth, clientHeight } = element
  const sizes = [1, 2, 4, 5].map((columns) => ({
    columns,
    cellWidth: clientWidth / columns,
    cellHeight: clientHeight / (STRIP_CELLS / columns),
  }))
  return sizes.reduce((best, size) =>
    getStretch(size) < getStretch(best) ? size : best,
  )
}

function getStretch(size: { cellWidth: number; cellHeight: number }) {
  return Math.abs(Math.log(size.cellWidth / size.cellHeight / 1.2))
}
