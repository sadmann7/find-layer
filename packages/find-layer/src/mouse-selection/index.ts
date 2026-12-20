import type { CellSpan, SelectionHost } from "../core/text-layer"

interface TextPoint {
  node: Text
  offset: number
}

const DRAG_THRESHOLD = 3
const INTERACTIVE =
  "a[href],button,input,textarea,select,summary,label,[contenteditable]:not([contenteditable=false]),[draggable=true],[role=button],[role=link],[role=checkbox],[role=switch],[role=slider]"

const RTL_LETTER =
  /(?=\p{L})[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u

/** Lets people select a list's text with the mouse and copy it, as the `selectable` option of a text layer. */
export function mouseSelection(host: SelectionHost): () => void {
  // Clicks pass through the layer to the rows, so the browser never starts a
  // selection in it. The rows keep every event; only the selection is set here.
  const {
    container,
    scrollElement,
    layer,
    rowAt,
    cellsOf,
    rowOf,
    sync,
    onStart,
  } = host
  const doc = container.ownerDocument
  const win = doc.defaultView!
  const isWindow =
    scrollElement === win || scrollElement === doc.scrollingElement
  // A closed shadow root hides its nodes from listeners outside it.
  const root =
    container.getRootNode() instanceof win.ShadowRoot
      ? (container.getRootNode() as ShadowRoot)
      : doc
  // A live range follows the text when the layer cuts or joins its nodes.
  let anchor: Range | undefined
  let unit: "word" | "row" | undefined
  let start = { x: 0, y: 0 }
  let last = { x: 0, y: 0 }
  let isDragging = false
  let frame = 0

  function viewEdges(): [number, number] {
    if (isWindow) return [0, win.innerHeight]
    const el = scrollElement as HTMLElement
    const top = el.getBoundingClientRect().top + el.clientTop
    return [top, top + el.clientHeight]
  }

  // The browser can't say which character is under the pointer, because
  // clicks pass through the layer.
  function pointAt(
    x: number,
    y: number,
    isUnder = false,
  ): TextPoint | undefined {
    const [top, bottom] = viewEdges()
    const inView = Math.max(top, Math.min(y, bottom - 1))
    const cells = cellsOf(rowAt(inView - layer.getBoundingClientRect().top))
    if (!cells) return undefined
    const range = doc.createRange()
    const rectOf = (node: Text, start: number, end: number) => {
      range.setStart(node, start)
      range.setEnd(node, end)
      return range.getBoundingClientRect()
    }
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
    // The middle of the text line nearest the pointer, since rows can wrap.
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
          : Math.abs(inView - middle) < Math.abs(inView - line)
      ) {
        nearest = distance
        line = middle
        const isRtl =
          RTL_LETTER.test(segment) ||
          (rect.left < previousLeft && !/[\p{L}\p{N}]/u.test(segment))
        const isPastMiddle = x >= rect.left + rect.width / 2
        point.offset =
          !isUnder && isPastMiddle !== isRtl ? from + segment.length : from
        if (!distance && inView >= rect.top && inView < rect.bottom) break
      }
      previousLeft = rect.left
    }
    return point
  }

  function spanAt(
    point: TextPoint,
    unit: "word" | "row",
  ): [TextPoint, TextPoint] | undefined {
    const row = rowOf(point.node, point.offset)
    const cells = row === undefined ? undefined : cellsOf(row)
    if (!cells) return undefined
    const ends = (from: CellSpan, to: CellSpan): [TextPoint, TextPoint] => [
      { node: from.node, offset: from.start },
      { node: to.node, offset: to.end },
    ]
    if (unit === "row") return ends(cells[0], cells[cells.length - 1])
    const cell = cells.find(
      (c) =>
        c.node === point.node &&
        c.start <= point.offset &&
        point.offset <= c.end,
    )
    if (!cell || cell.start === cell.end) return undefined
    const words = new Intl.Segmenter(undefined, {
      granularity: "word",
    }).segment(cell.node.data.slice(cell.start, cell.end))
    const word = words.containing(
      Math.min(point.offset, cell.end - 1) - cell.start,
    )!
    const start = cell.start + word.index
    const span = { node: cell.node, start, end: start + word.segment.length }
    return ends(span, span)
  }

  function scrollTowards(y: number): boolean {
    const [top, bottom] = viewEdges()
    const past = y < top ? y - top : y > bottom ? y - bottom : 0
    if (!past) return false
    const delta = Math.sign(past) * Math.min(60, Math.ceil(Math.abs(past) / 4))
    scrollElement.scrollBy({ top: delta, behavior: "instant" })
    sync()
    return true
  }

  // Hidden groups don't render, so the browser would leave them out of a copy.
  function textOf(range: Range): string {
    return Array.from(layer.querySelectorAll(".fl-group:not(.fl-ruler)"))
      .filter((group) => range.intersectsNode(group))
      .map((group) => {
        const part = doc.createRange()
        part.selectNodeContents(group)
        if (group.contains(range.startContainer))
          part.setStart(range.startContainer, range.startOffset)
        if (group.contains(range.endContainer))
          part.setEnd(range.endContainer, range.endOffset)
        // Chromium keeps U+000B between the cells of blocks it never drew.
        return group.classList.contains("fl-light")
          ? part.toString().replaceAll("\v", "\t")
          : part.toString()
      })
      .join("\n")
  }

  const selected = () => {
    const selection = doc.getSelection()
    return selection?.rangeCount && layer.contains(selection.anchorNode)
      ? selection
      : undefined
  }

  function stop() {
    anchor = undefined
    isDragging = false
    win.cancelAnimationFrame(frame)
    doc.removeEventListener("mousemove", onMouseMove)
    doc.removeEventListener("mouseup", stop)
    win.removeEventListener("blur", stop)
  }

  function extend() {
    // A reset removes the text the drag started in.
    if (anchor?.startContainer === layer) return stop()
    const point = anchor && pointAt(last.x, last.y, unit === "word")
    if (!anchor || !point) return
    const [from, to] = (unit && spanAt(point, unit)) ?? [point, point]
    const selection = doc.getSelection()
    if (anchor.comparePoint(from.node, from.offset) < 0)
      selection?.setBaseAndExtent(
        anchor.endContainer,
        anchor.endOffset,
        from.node,
        from.offset,
      )
    else
      selection?.setBaseAndExtent(
        anchor.startContainer,
        anchor.startOffset,
        to.node,
        to.offset,
      )
  }

  function autoScroll() {
    if (!isDragging) return
    if (scrollTowards(last.y)) extend()
    frame = win.requestAnimationFrame(autoScroll)
  }

  function onMouseMove(event: MouseEvent) {
    if (!(event.buttons & 1)) return stop()
    last = { x: event.clientX, y: event.clientY }
    if (!isDragging) {
      if (Math.hypot(last.x - start.x, last.y - start.y) < DRAG_THRESHOLD)
        return
      isDragging = true
      frame = win.requestAnimationFrame(autoScroll)
    }
    extend()
  }

  function onMouseDown(event: MouseEvent) {
    stop()
    const path = event.composedPath()
    const target = path[0] as Element
    if (
      event.button !== 0 ||
      event.ctrlKey ||
      event.defaultPrevented ||
      !path.includes(container)
    )
      return
    // `closest()` stops at a shadow root, and the path doesn't.
    const elements = path.filter(
      (node): node is HTMLElement => (node as Node).nodeType === 1,
    )
    if (elements.some((el) => el.matches(INTERACTIVE))) return
    const inside = elements.slice(0, elements.indexOf(container))
    if (inside.some((el) => el.querySelector(":scope > .fl-layer"))) return
    if (target === container && isOnScrollbar(event)) return
    // Text the rows draw themselves keeps the browser's own selection.
    if (
      Array.from(target.childNodes).some(
        (node) => node.nodeType === 3 && (node as Text).data.trim(),
      )
    )
      return
    const press = () =>
      pointAt(event.clientX, event.clientY, event.detail === 2)
    if (!press()) return
    // The browser would otherwise put its own selection in the empty rows.
    event.preventDefault()
    moveFocus(elements)
    // A focus or blur handler can change the rows.
    const point = press()
    if (!point) return
    onStart()
    const selection = event.shiftKey ? selected() : undefined
    // A reset leaves the old selection on the layer itself.
    const extended = selection?.anchorNode === layer ? undefined : selection
    unit = undefined
    anchor = doc.createRange()
    if (extended) anchor.setStart(extended.anchorNode!, extended.anchorOffset)
    else anchor.setStart(point.node, point.offset)
    anchor.collapse(true)
    start = last = { x: event.clientX, y: event.clientY }
    doc.addEventListener("mousemove", onMouseMove)
    doc.addEventListener("mouseup", stop)
    win.addEventListener("blur", stop)
    if (extended) return extend()
    // A later shift-click extends from here.
    doc.getSelection()?.collapse(point.node, point.offset)
    if (event.detail < 2) return
    unit = event.detail === 2 ? "word" : "row"
    const span = spanAt(point, unit)
    if (!span) return
    anchor.setStart(span[0].node, span[0].offset)
    anchor.setEnd(span[1].node, span[1].offset)
    extend()
  }

  function isOnScrollbar(event: MouseEvent) {
    const rect = container.getBoundingClientRect()
    const x = event.clientX - rect.left - container.clientLeft
    const y = event.clientY - rect.top - container.clientTop
    return (
      x < 0 ||
      y < 0 ||
      x >= container.clientWidth ||
      y >= container.clientHeight
    )
  }

  // Preventing the default also stops the browser from moving focus.
  function moveFocus(elements: HTMLElement[]) {
    const focusable = elements.find((el) => el.matches("[tabindex]"))
    if (focusable) focusable.focus({ preventScroll: true })
    else (doc.activeElement as HTMLElement | null)?.blur()
  }

  function onCopy(event: ClipboardEvent) {
    // Firefox keeps a field's selection apart from the document's.
    if ((event.composedPath()[0] as Element).matches?.("input,textarea")) return
    const selection = selected()
    if (
      event.defaultPrevented ||
      !selection ||
      selection.isCollapsed ||
      !event.clipboardData
    )
      return
    if (!layer.contains(selection.focusNode)) return
    event.clipboardData.setData("text/plain", textOf(selection.getRangeAt(0)))
    event.preventDefault()
  }

  // On the root, so handlers in the rows run first and can prevent this.
  root.addEventListener("mousedown", onMouseDown as EventListener)
  doc.addEventListener("copy", onCopy)
  return () => {
    stop()
    root.removeEventListener("mousedown", onMouseDown as EventListener)
    doc.removeEventListener("copy", onCopy)
  }
}
