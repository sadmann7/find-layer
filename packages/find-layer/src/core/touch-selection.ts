import type { SelectionHost } from "./text-layer"
import { allowsSelection, INTERACTIVE } from "./user-select"

// Shorter than a long press, and longer than most taps. In a long list, taking
// touches restyles every block, which would delay taps and scrolls.
const HOLD_MS = 200

export function touchSelection(host: SelectionHost): () => void {
  const { container, scrollElement, layer, rowOf } = host
  const doc = container.ownerDocument
  const win = doc.defaultView!
  let holdTimer: ReturnType<typeof setTimeout> | undefined
  let isTaking = false
  let hasSelected = false

  function takeTouches(next: boolean) {
    clearTimeout(holdTimer)
    if (next === isTaking) return
    isTaking = next
    layer.style.pointerEvents = next ? "auto" : ""
  }

  function holdsSelection() {
    const root = layer.getRootNode() as Document
    const { anchorNode, anchorOffset, focusNode, focusOffset, isCollapsed } =
      (root.getSelection?.() ?? doc.getSelection())!
    const isInLayer = (node: Node | null, offset: number) =>
      !!node && rowOf(node, offset) !== undefined
    return (
      !isCollapsed &&
      (isInLayer(anchorNode, anchorOffset) || isInLayer(focusNode, focusOffset))
    )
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
    const { pointerType, isPrimary } = event as PointerEvent
    clearTimeout(holdTimer)
    hasSelected = false
    if (pointerType !== "touch") return takeTouches(false)
    if (!isPrimary) return
    const path = event.composedPath()
    holdTimer = setTimeout(() => {
      if (canSelect(path)) takeTouches(true)
    }, HOLD_MS)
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
  const onPointerUp = () => takeTouches(hasSelected && holdsSelection())
  // Dragging a selection handle only finds text that takes touches.
  const onPointerCancel = () => takeTouches(isTaking && holdsSelection())

  function onSelectionChange() {
    if (isTaking && !holdsSelection()) takeTouches(false)
  }

  function onPointerOver(event: PointerEvent) {
    if (event.pointerType !== "touch") takeTouches(false)
  }

  const scrollTarget: EventTarget = scrollElement
  scrollTarget.addEventListener("pointerdown", onPointerDown, true)
  layer.addEventListener("pointerover", onPointerOver)
  layer.addEventListener("selectstart", onSelectStart)
  layer.addEventListener("contextmenu", onContextMenu)
  win.addEventListener("pointerup", onPointerUp, true)
  win.addEventListener("pointercancel", onPointerCancel, true)
  doc.addEventListener("selectionchange", onSelectionChange)
  return () => {
    clearTimeout(holdTimer)
    scrollTarget.removeEventListener("pointerdown", onPointerDown, true)
    win.removeEventListener("pointerup", onPointerUp, true)
    win.removeEventListener("pointercancel", onPointerCancel, true)
    doc.removeEventListener("selectionchange", onSelectionChange)
  }
}
