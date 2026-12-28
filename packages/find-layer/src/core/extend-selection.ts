import { codeAt, MISSING_CELL } from "./grid-format"
import { scaleOf, scrollerScale, viewEdgesOf } from "./scale"
import { nearestIn, rectOf, RTL_LETTER, type TextPoint } from "./nearest-point"
import type { CellSpan } from "./text-layer"

interface ExtendHost {
  layer: HTMLElement
  win: Window & typeof globalThis
  scroller: HTMLElement | undefined
  rowOf(node: Node, offset: number): number | undefined
  cellsOf(row: number): CellSpan[] | undefined
}

function nearestTextPoint(node: Node, offset: number): TextPoint | undefined {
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

  const isMissing = (cell: CellSpan) =>
    cell.node.data[codeAt(cell)] === MISSING_CELL
  const textCellsOf = (row: number) =>
    (cellsOf(row) ?? []).filter((cell) => !isMissing(cell))

  function caretAt({ node, offset }: TextPoint) {
    const row = rowOf(node, offset) ?? -1
    const cells = textCellsOf(row)
    const own = cells.map((c) => c.node).lastIndexOf(node)
    if (own < 0) return
    const isIn = (c: CellSpan) => c.node === node && offset <= c.end
    const at = (cells.findIndex(isIn) + own + 1) % (own + 1)
    const { start, end } = cells[at]
    const isStart = offset <= start && start < end
    const from = isStart ? start : Math.max(0, offset - 1)
    const rect = rectOf(range, node, from, isStart ? from + 1 : offset)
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

  // The browser stops inside an uncut block's separators and scrolls wrong there.
  function tryMove(event: KeyboardEvent, selection: Selection): boolean {
    const { key, altKey, ctrlKey, metaKey } = event
    const isEnd = /^(Home|End)$/.test(key)
    const isAcross = /Left|Right/.test(key)
    const isLine = isMac
      ? (metaKey || ctrlKey) && isAcross
      : isEnd && !ctrlKey && !altKey
    if (!isLine && (isEnd || metaKey || (!isMac && altKey))) return true
    const isForward = /Down|Right|End/.test(key)
    const step = isForward ? 1 : -1
    const focus = nearestTextPoint(selection.focusNode!, selection.focusOffset)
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
    const to = nearestTextPoint(selection.focusNode!, selection.focusOffset)
    if (to) reveal(to)
    return true
  }

  return tryMove
}
