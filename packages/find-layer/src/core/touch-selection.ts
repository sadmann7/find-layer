import type { SelectionHost } from "./text-layer"
import { allowsSelection, INTERACTIVE } from "./user-select"

// Shorter than a long press, and longer than most taps. In a long list, taking
// touches restyles every block, which would delay taps and scrolls.
const HOLD_MS = 200
const HANDLE_SIZE = 30
const DRAG_SLOP = 10

export function touchSelection(
  host: SelectionHost,
  isIOS: boolean,
): () => void {
  const { container, scrollElement, layer, cellsOf, rowOf } = host
  const doc = container.ownerDocument
  const win = doc.defaultView!
  let holdTimer: ReturnType<typeof setTimeout> | undefined
  let isTaking = false
  let wasTaking = false
  let hasSelected = false
  let grab: PointerEvent | undefined

  function takeTouches(next: boolean) {
    clearTimeout(holdTimer)
    if (next === isTaking) return
    isTaking = next
    layer.style.pointerEvents = next ? "auto" : ""
  }

  function getSelection() {
    const root = layer.getRootNode() as Document
    return (root.getSelection?.() ?? doc.getSelection())!
  }

  function holdsSelection() {
    const { anchorNode, focusNode, isCollapsed } = getSelection()
    return (
      !isCollapsed && (layer.contains(anchorNode) || layer.contains(focusNode))
    )
  }

  function isOnHandle(x: number, y: number) {
    if (!holdsSelection()) return false
    const rects = doc.getSelection()!.getRangeAt(0).getClientRects()
    if (!rects.length) return false
    // In right-to-left text, the start handle is on the right.
    return [rects[0], rects[rects.length - 1]].some(
      ({ left, right, top, bottom }) =>
        Math.min(Math.abs(x - left), Math.abs(x - right)) < HANDLE_SIZE &&
        y > top - HANDLE_SIZE &&
        y < bottom + HANDLE_SIZE,
    )
  }

  function pathAt(x: number, y: number) {
    const path: Element[] = []
    const root = layer.getRootNode() as Document
    let el = root.elementFromPoint(x, y)
    for (; el; el = el.parentElement) path.push(el)
    return path
  }

  function canSelect(path: EventTarget[]) {
    const outer = path.includes(container) ? container : scrollElement
    const inside = path
      .slice(0, path.indexOf(outer))
      .filter((node): node is Element => (node as Node).nodeType === 1)
    const target = path[0] as Element
    return (
      !target.matches("img,video,audio") &&
      !inside.some(
        (el) =>
          el.matches(INTERACTIVE) || el.querySelector(":scope > .fl-layer"),
      ) &&
      // The browser selects text the rows draw themselves.
      !Array.from(target.childNodes).some(
        (node) => node.nodeType === 3 && (node as Text).data.trim(),
      ) &&
      [target, layer].every(allowsSelection)
    )
  }

  function onPointerDown(event: Event) {
    const { pointerType, isPrimary, clientX, clientY } = event as PointerEvent
    clearTimeout(holdTimer)
    hasSelected = false
    if (pointerType !== "touch") return takeTouches(false)
    if (!isPrimary) return
    let path = event.composedPath()
    wasTaking = isTaking
    const isGrab = isIOS && isOnHandle(clientX, clientY)
    grab = isGrab ? (event as PointerEvent) : undefined
    // Safari picks what a tap hits when the finger lands, not when it lifts.
    if (isIOS && isTaking && !isGrab) {
      takeTouches(false)
      path = pathAt(clientX, clientY)
    }
    holdTimer = setTimeout(() => {
      if (!canSelect(path)) return
      host.onStart()
      takeTouches(true)
    }, HOLD_MS)
  }

  function onPointerMove({ pointerId, clientX, clientY }: PointerEvent) {
    if (
      pointerId !== grab?.pointerId ||
      Math.hypot(clientX - grab.clientX, clientY - grab.clientY) < DRAG_SLOP
    )
      return
    takeTouches(true)
    // Safari can report what a handle selected after the finger lifts.
    hasSelected = true
  }

  const onSelectStart = () => (hasSelected = true)

  // Chrome only offers Copy when this event lands on the text, and the app may
  // open a menu of its own from the row under it.
  function onContextMenu(event: MouseEvent) {
    if (!isTaking || (event as PointerEvent).pointerType !== "touch") return
    event.stopPropagation()
    takeTouches(false)
    const root = layer.getRootNode() as Document
    const row = root.elementFromPoint(event.clientX, event.clientY)
    takeTouches(true)
    if (row && !row.dispatchEvent(new win.PointerEvent("contextmenu", event)))
      event.preventDefault()
  }

  // The click after a tap goes to the row, even while other text is selected.
  const onPointerUp = () => {
    wasTaking = false
    takeTouches(hasSelected && holdsSelection())
  }
  // Dragging a selection handle only finds text that takes touches.
  const onPointerCancel = () =>
    takeTouches((isTaking || wasTaking) && holdsSelection())

  function onSelectionChange() {
    if (!isTaking) return
    if (holdsSelection()) hasSelected = true
    else takeTouches(false)
  }

  function onPointerOver(event: PointerEvent) {
    if (event.pointerType !== "touch") takeTouches(false)
  }

  const cellsAt = (node: Node, offset: number) =>
    node.nodeType === 3 ? (cellsOf(rowOf(node, offset) ?? -1) ?? []) : []

  // A drag in Chrome can leave a handle across a separator from its cell.
  // Moving it back from here hides both handles, so that waits for a copy.
  function onCopy() {
    if (!isTaking || !holdsSelection()) return
    const range = getSelection().getRangeAt(0)
    const { startContainer, startOffset, endContainer, endOffset } = range
    const first = cellsAt(startContainer, startOffset).find(
      ({ node, start, end }) =>
        range.comparePoint(node, end) >= 0 &&
        (node !== startContainer || end !== startOffset || start === end),
    )
    const last = cellsAt(endContainer, endOffset)
      .filter(
        ({ node, start }) =>
          range.comparePoint(node, start) <= 0 &&
          (node !== endContainer || start !== endOffset),
      )
      .at(-1)
    if (first && range.isPointInRange(first.node, first.start))
      range.setStart(first.node, first.start)
    if (last && range.isPointInRange(last.node, last.end))
      range.setEnd(last.node, last.end)
  }

  const scrollTarget: EventTarget = scrollElement
  scrollTarget.addEventListener("pointerdown", onPointerDown, true)
  layer.addEventListener("pointerover", onPointerOver)
  layer.addEventListener("selectstart", onSelectStart)
  layer.addEventListener("contextmenu", onContextMenu)
  win.addEventListener("pointermove", onPointerMove, true)
  win.addEventListener("pointerup", onPointerUp, true)
  win.addEventListener("pointercancel", onPointerCancel, true)
  doc.addEventListener("selectionchange", onSelectionChange)
  doc.addEventListener("copy", onCopy, true)
  return () => {
    clearTimeout(holdTimer)
    scrollTarget.removeEventListener("pointerdown", onPointerDown, true)
    win.removeEventListener("pointermove", onPointerMove, true)
    win.removeEventListener("pointerup", onPointerUp, true)
    win.removeEventListener("pointercancel", onPointerCancel, true)
    doc.removeEventListener("selectionchange", onSelectionChange)
    doc.removeEventListener("copy", onCopy, true)
  }
}
