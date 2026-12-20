export interface TextPoint {
  node: Text
  offset: number
}

export interface MouseSelectionOptions {
  container: HTMLElement
  layer: HTMLElement
  /** The text position nearest a point in the viewport, or the character under it. */
  pointAt: (x: number, y: number, isUnder?: boolean) => TextPoint | undefined
  /** The word or row around a position. */
  spanAt: (point: TextPoint, unit: "word" | "row") => [TextPoint, TextPoint] | undefined
  /** Scrolls the list when the pointer is dragged past its top or bottom edge. */
  scrollTowards: (y: number) => boolean
  /** The selected text, with hidden rows included. */
  textOf: (range: Range) => string
}

const DRAG_THRESHOLD = 3
const INTERACTIVE =
  "a[href],button,input,textarea,select,summary,label,[contenteditable]:not([contenteditable=false]),[draggable=true],[role=button],[role=link],[role=checkbox],[role=switch],[role=slider]"

// Clicks pass through the layer to the rows, so the browser never starts a
// selection in it. The rows keep every event; only the selection is set here.
export function addMouseSelection(options: MouseSelectionOptions): () => void {
  const { container, layer, pointAt, spanAt, scrollTowards, textOf } = options
  const doc = container.ownerDocument
  const win = doc.defaultView!
  // A live range follows the text when the layer cuts or joins its nodes.
  let anchor: Range | undefined
  let start = { x: 0, y: 0 }
  let last = { x: 0, y: 0 }
  let isDragging = false
  let frame = 0

  const selected = () => {
    const selection = doc.getSelection()
    return selection?.rangeCount && layer.contains(selection.anchorNode) ? selection : undefined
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
    const point = anchor && pointAt(last.x, last.y)
    if (!anchor || !point) return
    doc.getSelection()?.setBaseAndExtent(anchor.startContainer, anchor.startOffset, point.node, point.offset)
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
      if (Math.hypot(last.x - start.x, last.y - start.y) < DRAG_THRESHOLD) return
      isDragging = true
      frame = win.requestAnimationFrame(autoScroll)
    }
    extend()
  }

  function onMouseDown(event: MouseEvent) {
    stop()
    const path = event.composedPath()
    const target = path[0] as Element
    if (event.button !== 0 || event.defaultPrevented || !path.includes(container) || target.closest(INTERACTIVE)) return
    // Text the rows draw themselves keeps the browser's own selection.
    if (Array.from(target.childNodes).some((node) => node.nodeType === 3 && (node as Text).data.trim())) return
    const point = pointAt(event.clientX, event.clientY, event.detail === 2)
    if (!point) return
    // The browser would otherwise put its own selection in the empty rows.
    event.preventDefault()
    moveFocus(target)
    const selection = selected()
    anchor = doc.createRange()
    if (event.shiftKey && selection) anchor.setStart(selection.anchorNode!, selection.anchorOffset)
    else anchor.setStart(point.node, point.offset)
    anchor.collapse(true)
    start = last = { x: event.clientX, y: event.clientY }
    doc.addEventListener("mousemove", onMouseMove)
    doc.addEventListener("mouseup", stop)
    win.addEventListener("blur", stop)
    if (event.shiftKey && selection) return extend()
    selection?.removeAllRanges()
    const span = event.detail > 1 && spanAt(point, event.detail === 2 ? "word" : "row")
    if (!span) return
    const [from, to] = span
    doc.getSelection()?.setBaseAndExtent(from.node, from.offset, to.node, to.offset)
    anchor.setStart(from.node, from.offset)
    anchor.collapse(true)
  }

  // Preventing the default also stops the browser from moving focus.
  function moveFocus(target: Element) {
    const focusable = target.closest<HTMLElement>("[tabindex]")
    if (focusable) focusable.focus({ preventScroll: true })
    else (doc.activeElement as HTMLElement | null)?.blur()
  }

  function onCopy(event: ClipboardEvent) {
    const selection = selected()
    if (event.defaultPrevented || !selection || selection.isCollapsed || !event.clipboardData) return
    if (!layer.contains(selection.focusNode)) return
    event.clipboardData.setData("text/plain", textOf(selection.getRangeAt(0)))
    event.preventDefault()
  }

  // On the document, so handlers in the rows run first and can prevent this.
  doc.addEventListener("mousedown", onMouseDown)
  doc.addEventListener("copy", onCopy)
  return () => {
    stop()
    doc.removeEventListener("mousedown", onMouseDown)
    doc.removeEventListener("copy", onCopy)
  }
}
