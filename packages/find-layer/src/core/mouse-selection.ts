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
  onStart: () => void
}

const DRAG_THRESHOLD = 3
const INTERACTIVE =
  "a[href],button,input,textarea,select,summary,label,[contenteditable]:not([contenteditable=false]),[draggable=true],[role=button],[role=link],[role=checkbox],[role=switch],[role=slider]"

// Clicks pass through the layer to the rows, so the browser never starts a
// selection in it. The rows keep every event; only the selection is set here.
export function addMouseSelection(options: MouseSelectionOptions): () => void {
  const { container, layer, pointAt, spanAt, scrollTowards, textOf, onStart } = options
  const doc = container.ownerDocument
  const win = doc.defaultView!
  // A closed shadow root hides its nodes from listeners outside it.
  const root = container.getRootNode() instanceof win.ShadowRoot ? (container.getRootNode() as ShadowRoot) : doc
  // A live range follows the text when the layer cuts or joins its nodes.
  let anchor: Range | undefined
  let unit: "word" | "row" | undefined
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
    const point = anchor && pointAt(last.x, last.y, unit === "word")
    if (!anchor || !point) return
    const [from, to] = (unit && spanAt(point, unit)) ?? [point, point]
    const selection = doc.getSelection()
    if (anchor.comparePoint(from.node, from.offset) < 0)
      selection?.setBaseAndExtent(anchor.endContainer, anchor.endOffset, from.node, from.offset)
    else selection?.setBaseAndExtent(anchor.startContainer, anchor.startOffset, to.node, to.offset)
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
    if (event.button !== 0 || event.ctrlKey || event.defaultPrevented || !path.includes(container)) return
    // `closest()` stops at a shadow root, and the path doesn't.
    const elements = path.filter((node): node is HTMLElement => (node as Node).nodeType === 1)
    if (elements.some((el) => el.matches(INTERACTIVE))) return
    const inside = elements.slice(0, elements.indexOf(container))
    if (inside.some((el) => el.querySelector(":scope > .fl-layer"))) return
    if (target === container && isOnScrollbar(event)) return
    // Text the rows draw themselves keeps the browser's own selection.
    if (Array.from(target.childNodes).some((node) => node.nodeType === 3 && (node as Text).data.trim())) return
    const press = () => pointAt(event.clientX, event.clientY, event.detail === 2)
    if (!press()) return
    // The browser would otherwise put its own selection in the empty rows.
    event.preventDefault()
    moveFocus(elements)
    // A focus or blur handler can change the rows.
    const point = press()
    if (!point) return
    onStart()
    const selection = selected()
    unit = undefined
    anchor = doc.createRange()
    if (event.shiftKey && selection) anchor.setStart(selection.anchorNode!, selection.anchorOffset)
    else anchor.setStart(point.node, point.offset)
    anchor.collapse(true)
    start = last = { x: event.clientX, y: event.clientY }
    doc.addEventListener("mousemove", onMouseMove)
    doc.addEventListener("mouseup", stop)
    win.addEventListener("blur", stop)
    if (event.shiftKey && selection) return extend()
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
    return x < 0 || y < 0 || x >= container.clientWidth || y >= container.clientHeight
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
    if (event.defaultPrevented || !selection || selection.isCollapsed || !event.clipboardData) return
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
