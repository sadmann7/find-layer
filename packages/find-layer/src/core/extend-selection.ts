import { scaleOf, scrollerScale, viewEdgesOf } from "./scale"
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

// Select All can end the selection at an element.
function textAt(node: Node, offset: number): TextPoint | undefined {
  if (node.nodeType === 3) return { node: node as Text, offset }
  const next = node.childNodes[offset]
  let text = next ?? node.lastChild
  while (text?.firstChild) text = next ? text.firstChild : text.lastChild!
  if (text?.nodeType !== 3) return
  return { node: text as Text, offset: next ? 0 : (text as Text).length }
}

export function extendSelection({
  layer,
  win,
  scroller,
  rowOf,
  cellsOf,
}: ExtendHost) {
  const range = win.document.createRange()
  const isMac = win.navigator.platform.startsWith("Mac")
  let goal: (TextPoint & { x: number }) | undefined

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
    // The middle of the text line nearest the point, since rows can wrap.
    let line = Infinity
    nearest = Infinity
    for (const { segment, index } of new Intl.Segmenter().segment(
      node.data.slice(start, cell.end),
    )) {
      const from = start + index
      const rect = rectOf(node, from, from + segment.length)
      // Collapsed white space has no box.
      if (!rect.height) continue
      const middle = rect.top + rect.height / 2
      const isSameLine = (other: number) =>
        Math.abs(middle - other) < rect.height / 2
      if (!isSameLine(previousLine)) previousLeft = -Infinity
      previousLine = middle
      const distance = distanceTo(rect)
      if (
        isSameLine(line)
          ? distance < nearest
          : Math.abs(y - middle) < Math.abs(y - line)
      ) {
        nearest = distance
        line = middle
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

  // Rows with fewer cells than others end in empty ones that aren't copied.
  const textCellsOf = (row: number) =>
    (cellsOf(row) ?? []).filter((c) => c.node.data[c.start - 2] !== "\x9f")

  function caretAt({ node, offset }: TextPoint) {
    const row = rowOf(node, offset) ?? -1
    const cells = textCellsOf(row)
    const own = cells.findLastIndex((c) => c.node === node)
    if (own < 0) return
    const isIn = (c: CellSpan) => c.node === node && offset <= c.end
    const at = (cells.findIndex(isIn) + own + 1) % (own + 1)
    const { start, end } = cells[at]
    const isStart = offset <= start && start < end
    const from = isStart ? start : Math.max(0, offset - 1)
    const rect = rectOf(node, from, isStart ? from + 1 : offset)
    const isRtl = RTL_LETTER.test(node.data[from] ?? "")
    return {
      row,
      cells,
      at,
      rect,
      x: isStart !== isRtl ? rect.left : rect.right,
    }
  }

  function reveal(point: TextPoint) {
    const caret = caretAt(point)
    if (!caret) return
    const { x, rect } = caret
    const [top, bottom] = viewEdgesOf(scroller, win)
    const { left, right } = scroller?.getBoundingClientRect() ?? {
      left: 0,
      right: win.innerWidth,
    }
    const past = (from: number, to: number, start: number, end: number) =>
      Math.min(0, from - start) || Math.max(0, to - end)
    ;(scroller ?? win).scrollBy({
      left:
        past(x, x, left, right) / (scroller ? scaleOf(scroller, "width") : 1),
      top:
        past(rect.top, rect.bottom, top, bottom) /
        scrollerScale(layer, scroller),
      behavior: "instant",
    })
  }

  // In an uncut block, the browser would move by cell, stop in separators and
  // scroll to the wrong place. Returns whether there was a row to move to.
  function move(event: KeyboardEvent, selection: Selection): boolean {
    const { key, altKey, ctrlKey, metaKey } = event
    const isEnd = /^(Home|End)$/.test(key)
    const isAcross = /Left|Right/.test(key)
    const isLine = isMac
      ? (metaKey || ctrlKey) && isAcross
      : isEnd && !ctrlKey && !altKey
    if (!isLine && (isEnd || metaKey || (!isMac && altKey))) return true
    const isForward = /Down|Right|End/.test(key)
    const step = isForward ? 1 : -1
    const focus = textAt(selection.focusNode!, selection.focusOffset)
    if (!focus) return false
    const { node, offset } = focus
    const from = caretAt(focus)
    const next = from && (isLine ? from.cells : textCellsOf(from.row + step))
    if (!next?.length) return false
    event.preventDefault()
    const { cells, at } = from!
    const isWord = isMac ? altKey : ctrlKey
    if (!isLine && !isAcross) {
      const isSame = goal?.node === node && goal.offset === offset
      const x = isSame ? goal!.x : from!.x
      goal = { ...nearestIn(next, x, 0), x }
      selection.extend(goal.node, goal.offset)
    } else if (
      isAcross &&
      !isLine &&
      ((isForward ? offset < cells[at].end : offset > cells[at].start) ||
        (isWord && cells[at + step]))
    ) {
      const { start } = cells[at]
      if (offset < start) selection.extend(node, start)
      selection.modify(
        "extend",
        isForward ? "right" : "left",
        isWord ? "word" : "character",
      )
    } else {
      const cell =
        (!isLine && cells[at + step]) || next.at(isForward === isLine ? -1 : 0)!
      selection.extend(cell.node, isForward === isLine ? cell.end : cell.start)
    }
    const to = textAt(selection.focusNode!, selection.focusOffset)
    if (to) reveal(to)
    return true
  }

  return { nearestIn, move }
}
