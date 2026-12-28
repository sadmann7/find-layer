import type { CellSpan } from "./text-layer"

export interface TextPoint {
  node: Text
  offset: number
}

interface ExtendHost {
  layer: HTMLElement
  win: Window & typeof globalThis
  scroller: HTMLElement | undefined
  rowOf(node: Node, offset: number): number | undefined
  cellsOf(row: number): CellSpan[] | undefined
}

const RTL_LETTER =
  /(?=\p{L})[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u

export function extendSelection({ win }: ExtendHost) {
  const range = win.document.createRange()

  function rectOf(node: Text, start: number, end: number) {
    range.setStart(node, start)
    range.setEnd(node, end)
    return range.getBoundingClientRect()
  }

  function nearestIn(
    cells: CellSpan[],
    x: number,
    y: number,
    isUnder = false,
  ): TextPoint {
    const distanceTo = (rect: DOMRect) =>
      Math.max(rect.left - x, x - rect.right, 0)
    let cell = cells[0]
    let nearest = Infinity
    for (const next of cells) {
      if (next.end === next.start) continue
      const distance = distanceTo(rectOf(next.node, next.start, next.end))
      if (distance <= nearest) [cell, nearest] = [next, distance]
    }
    const { node, start } = cell
    const point = { node, offset: start }
    let previousLeft = -Infinity
    let previousLine = Infinity
    let nearestLine = Infinity
    nearest = Infinity
    for (const { segment, index } of new Intl.Segmenter().segment(
      node.data.slice(start, cell.end),
    )) {
      const from = start + index
      const rect = rectOf(node, from, from + segment.length)
      const isCollapsedSpace = !rect.height
      if (isCollapsedSpace) continue
      const middle = rect.top + rect.height / 2
      const isSameLine = (other: number) =>
        Math.abs(middle - other) < rect.height / 2
      if (!isSameLine(previousLine)) previousLeft = -Infinity
      previousLine = middle
      const distance = distanceTo(rect)
      if (
        isSameLine(nearestLine)
          ? distance < nearest
          : Math.abs(y - middle) < Math.abs(y - nearestLine)
      ) {
        nearest = distance
        nearestLine = middle
        const isRtl =
          RTL_LETTER.test(segment) ||
          (rect.left < previousLeft && !/[\p{L}\p{N}]/u.test(segment))
        const isPastMiddle = x >= rect.left + rect.width / 2
        point.offset =
          !isUnder && isPastMiddle !== isRtl ? from + segment.length : from
        if (!distance && y >= rect.top && y < rect.bottom) break
      }
      previousLeft = rect.left
    }
    return point
  }

  return { nearestIn }
}
