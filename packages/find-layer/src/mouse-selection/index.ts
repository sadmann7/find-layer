import { scaleOf, viewEdgesOf } from "../core/scale"
import { extendSelection, type TextPoint } from "../core/extend-selection"
import { partOf, textIn } from "../core/selected-text"
import {
  allowsSelection,
  CONTENT,
  FIELDS,
  INTERACTIVE,
} from "../core/user-select"
import type { CellSpan, SelectionHost } from "../core/text-layer"

const DRAG_THRESHOLD = 3
const STAND_IN_SIZE = 2000

const bodyOf = (group: HTMLElement) => group

/** Lets people select a list's text with the mouse and copy it, as the `selectable` option of a text layer. */
export function mouseSelection(host: SelectionHost): () => void {
  // Clicks pass through the layer to the rows, so the browser never starts a
  // selection in it. The rows keep every event; only the selection is set here.
  const {
    container,
    scrollElement,
    layer,
    blocks,
    rowAt,
    cellsOf,
    rowOf,
    sync,
  } = host
  const doc = container.ownerDocument
  const win = doc.defaultView!
  const isWindow =
    scrollElement === win || scrollElement === doc.scrollingElement
  const isWebKit = win.navigator.vendor === "Apple Computer, Inc."
  const isMac = win.navigator.platform.startsWith("Mac")
  // A closed shadow root hides its nodes from listeners outside it.
  const root =
    container.getRootNode() instanceof win.ShadowRoot
      ? (container.getRootNode() as ShadowRoot)
      : doc
  const { nearestIn } = extendSelection({
    layer,
    win,
    scroller: isWindow ? undefined : (scrollElement as HTMLElement),
    rowOf,
    cellsOf,
  })
  const shadowRoots = () => (root === doc ? [] : [root as ShadowRoot])
  const composedRange = (selection: Selection) =>
    selection.getComposedRanges?.({ shadowRoots: shadowRoots() })[0]

  function isBlank(selection: Selection) {
    if (selection.isCollapsed || selection.rangeCount > 1) return false
    const range = selection.getRangeAt(0)
    if (!range.intersectsNode(container) || range.intersectsNode(layer))
      return false
    // The text leaves out shadow roots, and a closed one can't be seen.
    const hasContent = (el: Element) =>
      el.matches(CONTENT) || !!el.shadowRoot || /^(?!fl).+-/.test(el.localName)
    return (
      !/[^\r\n]/.test(selection.toString()) &&
      !Array.from((root as ParentNode).querySelectorAll("*")).some(
        (el) => hasContent(el) && range.intersectsNode(el),
      )
    )
  }

  // A live range follows the text when the layer cuts or joins its nodes.
  let anchor: Range | undefined
  let unit: "word" | "row" | undefined
  let start = { x: 0, y: 0 }
  let last = { x: 0, y: 0 }
  let isDragging = false
  let frame = 0
  let drawFrame = 0
  let boxes: HTMLElement[] = []
  const positioned = new Set<HTMLElement>()
  const drawn = new Set<HTMLElement>()

  const viewEdges = () =>
    viewEdgesOf(isWindow ? undefined : (scrollElement as HTMLElement), win)

  // The browser can't say which character is under the pointer, because
  // clicks pass through the layer.
  function pointAt(
    x: number,
    y: number,
    isUnder = false,
  ): TextPoint | undefined {
    const [top, bottom] = viewEdges()
    const inView = Math.max(top, Math.min(y, bottom - 1))
    const offset = inView - layer.getBoundingClientRect().top
    const cells = cellsOf(rowAt(offset / scaleOf(layer)))
    return cells && nearestIn(cells, x, inView, isUnder)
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

  const hostOf = (node: Node) => {
    const own = node.getRootNode()
    return own !== root && own instanceof win.ShadowRoot
      ? (own.host as HTMLElement)
      : undefined
  }

  const hasRoots = () => !!hostOf(blocks()[0] ?? layer)

  const isHidden = (el: HTMLElement) => el.hidden && !el.style.contentVisibility

  // Styles alone draw a group, so its text nodes and `hidden` stay as Find left
  // them. Blink puts no line break between absolutely positioned blocks, and
  // WebKit skips text clipped by a group that has no height yet.
  function draw(group: HTMLElement) {
    drawFrame ||= win.requestAnimationFrame(restore)
    group.style.position = "relative"
    group.style.contain = "none"
    positioned.add(group)
    for (let el = group; el !== layer; el = el.parentElement!) {
      if (!isHidden(el)) continue
      if (el !== group) el.classList.add("fl-drawn")
      el.style.contentVisibility = "visible"
      el.style.setProperty("display", "block", "important")
      drawn.add(el)
    }
  }

  // A block's last line break isn't drawn, so an empty last row needs another.
  const endsEmpty = (text: string) => !text || text.endsWith("\n")

  // Drawing every group is slow in long lists, so plain blocks hold the text of
  // the hidden ones for a frame.
  function standIn(groups: HTMLElement[], range: AbstractRange) {
    drawFrame ||= win.requestAnimationFrame(restore)
    const makeBox = () => {
      const made = doc.createElement("div")
      made.style.cssText = "position:relative;height:0;white-space:pre"
      boxes.push(made)
      return made
    }
    let box: HTMLElement | undefined
    let lines: string[] = []
    let size = 0
    const flush = () => {
      if (!lines.length) return
      const block = doc.createElement("div")
      const text = lines.join("\n")
      block.textContent = endsEmpty(text) ? text + "\n" : text
      box!.append(block)
      lines = []
      size = 0
    }
    for (const group of groups) {
      const own = hostOf(group)
      let hidden = own
      for (let el = hidden ?? group; el !== layer; el = el.parentElement!)
        if (isHidden(el)) hidden = el
      if (own) {
        own.style.display = "none"
        positioned.add(own)
      }
      if (!hidden) {
        flush()
        box = undefined
        draw(group)
        if (endsEmpty(group.textContent!)) {
          const line = makeBox()
          line.textContent = "\n"
          group.after(line)
        }
        continue
      }
      if (box?.parentElement !== hidden.parentElement) {
        flush()
        box = makeBox()
        if (hostOf(range.startContainer)) hidden.after(box)
        else hidden.before(box)
      }
      if (isWebKit) {
        // Safari's rich text has the text of hidden blocks too.
        hidden.style.setProperty("display", "none", "important")
        drawn.add(hidden)
      }
      const text = textIn(group, range)
      lines.push(text)
      size += text.length
      if (size >= STAND_IN_SIZE) flush()
    }
    flush()
  }

  function restore() {
    win.cancelAnimationFrame(drawFrame)
    drawFrame = 0
    for (const box of boxes) box.remove()
    for (const el of positioned) {
      el.style.position = el.style.contain = ""
      if (el.shadowRoot) el.style.display = "contents"
    }
    for (const el of drawn) {
      el.classList.remove("fl-drawn")
      el.style.contentVisibility = el.style.display = ""
    }
    boxes = []
    positioned.clear()
    drawn.clear()
    sync()
  }

  // A reset leaves the old selection on the layer itself.
  function selectedAnchor(): Range | undefined {
    const selection = doc.getSelection()
    if (!selection?.rangeCount) return
    const range = doc.createRange()
    const ends = hasRoots() && composedRange(selection)
    if (!ends) range.setStart(selection.anchorNode!, selection.anchorOffset)
    else if (selection.direction === "backward")
      range.setStart(ends.endContainer, ends.endOffset)
    else range.setStart(ends.startContainer, ends.startOffset)
    range.collapse(true)
    return rowOf(range.startContainer, range.startOffset) === undefined
      ? undefined
      : range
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
    if (!anchor) return
    // A reset removes the text the drag started in.
    const row = rowOf(anchor.startContainer, anchor.startOffset)
    if (row === undefined) return stop()
    const point = pointAt(last.x, last.y, unit === "word")
    if (!point) return
    const [from, to] = (unit && spanAt(point, unit)) ?? [point, point]
    const selection = doc.getSelection()
    const isBefore =
      hostOf(anchor.startContainer) === hostOf(from.node)
        ? anchor.comparePoint(from.node, from.offset) < 0
        : rowOf(from.node, from.offset)! < row
    if (isBefore)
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

  function isOverRows(el: Element | null, { clientX, clientY }: MouseEvent) {
    if (container.contains(el)) return true
    const { appCells } = host
    if (!appCells || !el?.closest(appCells)) return false
    const { left, right, top, bottom } = layer.getBoundingClientRect()
    return (
      clientY >= top &&
      clientY < bottom &&
      (isWindow
        ? clientX >= left && clientX < right
        : (scrollElement as Element).contains(el))
    )
  }

  function isOverNestedList(el: Element, { clientX, clientY }: MouseEvent) {
    let part = el
    while (part.parentElement && !part.parentElement.contains(layer))
      part = part.parentElement
    const isInView = (own: Element) => {
      for (let node = own; node !== part; node = node.parentElement!) {
        const clips = win.getComputedStyle(node).overflowY !== "visible"
        if (node !== own && !clips) continue
        const { left, right, top, bottom } = node.getBoundingClientRect()
        if (clientX < left || clientX >= right) return false
        if (clientY < top || clientY >= bottom) return false
      }
      return own !== layer
    }
    return Array.from(part.querySelectorAll(".fl-layer")).some(isInView)
  }

  function onMouseDown(event: MouseEvent) {
    stop()
    const path = event.composedPath()
    const target = path[0] as Element
    const opensMenu = event.button === 2 || (isMac && event.ctrlKey)
    if (
      (!opensMenu && (event.button !== 0 || event.ctrlKey)) ||
      event.defaultPrevented ||
      !(path.includes(container) || isOverRows(target, event))
    )
      return
    // `closest()` stops at a shadow root, and the path doesn't.
    const elements = path.filter(
      (node): node is HTMLElement => (node as Node).nodeType === 1,
    )
    if (elements.some((el) => el.matches(INTERACTIVE))) return
    if (!allowsSelection(container)) return
    if (layer.matches(".fl-app") && !allowsSelection(target)) return
    const outer = path.includes(container) ? container : scrollElement
    const inside = elements.slice(0, elements.indexOf(outer as HTMLElement))
    if (inside.some((el) => el.querySelector(":scope > .fl-layer"))) return
    if (isOverNestedList(target, event)) return
    if (target === container && isOnScrollbar(event)) return
    // Text the rows draw themselves keeps the browser's own selection.
    if (
      Array.from(target.childNodes).some(
        (node) => node.nodeType === 3 && (node as Text).data.trim(),
      )
    )
      return
    if (opensMenu) {
      if (!isOnSelection(event)) return
      event.preventDefault()
      return moveFocus(elements)
    }
    const press = () =>
      pointAt(event.clientX, event.clientY, event.detail === 2)
    if (!press()) return
    // The browser would otherwise put its own selection in the empty rows.
    event.preventDefault()
    moveFocus(elements)
    // A focus or blur handler can change the rows.
    const point = press()
    if (!point) return
    const extended = event.shiftKey ? selectedAnchor() : undefined
    unit = undefined
    anchor = extended ?? doc.createRange()
    if (!extended) anchor.setStart(point.node, point.offset)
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

  function rangeOfSelection() {
    const selection = doc.getSelection()
    const range = selection && selectedRange(selection)
    const isEmpty =
      !range ||
      range.collapsed ||
      (selection.type === "None" && range.startContainer === root)
    return isEmpty ? undefined : range
  }

  function isOnSelection({ clientX, clientY }: MouseEvent) {
    const range = rangeOfSelection()
    if (!range) return false
    layer.style.pointerEvents = "auto"
    const caret = doc.caretPositionFromPoint?.(clientX, clientY, {
      shadowRoots: shadowRoots(),
    })
    const old = caret ? null : doc.caretRangeFromPoint?.(clientX, clientY)
    layer.style.pointerEvents = ""
    const node = caret?.offsetNode ?? old?.startContainer
    const offset = caret?.offset ?? old?.startOffset
    if (!node) return false
    const own = hostOf(node)
    if (!own) return range.isPointInRange(node, offset!)
    const composed = composedRange(doc.getSelection()!)!
    return (
      range.intersectsNode(own) &&
      partOf(node.getRootNode(), composed).isPointInRange(node, offset!)
    )
  }

  // The menu only offers Copy when the selected text is under its point.
  function onContextMenu(event: MouseEvent) {
    if (event.defaultPrevented || layer.style.pointerEvents) return
    const { clientX, clientY, button, pointerType } = event as PointerEvent
    const target = event.composedPath()[0] as Element
    const isMenuKey =
      button < 0 &&
      pointerType !== "touch" &&
      !(target.matches(INTERACTIVE) && target.matches(":focus"))
    const range = isMenuKey ? rangeOfSelection() : undefined
    const rect =
      range && layer.contains(range.startContainer) && range.getClientRects()[0]
    if (rect) {
      // Chromium can open the menu key's menu a row away from the selection.
      const scale = scaleOf(layer)
      const x = (clientX - rect.left - 1) / scale
      const y = (clientY - rect.top - rect.height / 2) / scale
      layer.style.translate = `${x}px ${y}px`
    } else {
      const under = root.elementFromPoint(clientX, clientY)
      if (
        !isOverRows(under, event) ||
        under!.closest(INTERACTIVE) ||
        !isOnSelection(event)
      )
        return
    }
    layer.style.pointerEvents = "auto"
    win.requestAnimationFrame(
      () => (layer.style.pointerEvents = layer.style.translate = ""),
    )
  }

  function isOnScrollbar(event: MouseEvent) {
    const rect = container.getBoundingClientRect()
    const x =
      (event.clientX - rect.left) / scaleOf(container, "width") -
      container.clientLeft
    const y =
      (event.clientY - rect.top) / scaleOf(container) - container.clientTop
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

  function outermost() {
    let node: Node = layer
    for (;;) {
      const root = node.getRootNode()
      if (!(root instanceof win.ShadowRoot)) return node
      node = root.host
    }
  }

  // The part of the selection in the list's own document or shadow root.
  function selectedRange(selection: Selection): Range | undefined {
    const own = selection.rangeCount
      ? selection.getRangeAt(0).cloneRange()
      : undefined
    if (
      !hasRoots() &&
      (root === doc || (own && root.contains(own.commonAncestorContainer)))
    )
      return own
    const ends = composedRange(selection)
    if (hasRoots() ? !ends || ends.collapsed : selection.type === "Caret")
      return undefined
    // Blink reports a selection that ends in a shadow root as collapsed, and
    // one with both ends in shadow roots as none.
    if (
      own &&
      !own.collapsed &&
      !layer.contains(hostOf(own.startContainer) ?? null) &&
      !own.intersectsNode(outermost())
    )
      return undefined
    const range = doc.createRange()
    range.selectNodeContents(root)
    if (!ends) return range
    const from = hostOf(ends.startContainer)
    const to = hostOf(ends.endContainer)
    if (from) range.setStartBefore(from)
    else if (root.contains(ends.startContainer))
      range.setStart(ends.startContainer, ends.startOffset)
    if (to) range.setEndAfter(to)
    else if (root.contains(ends.endContainer))
      range.setEnd(ends.endContainer, ends.endOffset)
    return range
  }

  // WebKit keeps the ends it found when it selected the page.
  function onSelectStart(event: Event) {
    const groups = blocks()
    if (event.target !== doc.body || !groups.length) return
    draw(groups[0])
    draw(groups[groups.length - 1])
  }

  function onCopy(event: ClipboardEvent) {
    const selection = doc.getSelection()
    // Firefox keeps a field's selection apart from the document's. WebKit doesn't,
    // and sends a copy of the page to a field that comes first.
    if (
      (event.composedPath()[0] as Element).matches?.(FIELDS) &&
      (!isWebKit || selection?.isCollapsed)
    )
      return
    if (event.defaultPrevented || !event.clipboardData || !selection) return
    if (isBlank(selection)) return event.preventDefault()
    if (drawFrame) restore()
    const groups = blocks()
    if (!groups.length) return
    const composed = hasRoots() ? composedRange(selection) : undefined
    const range = selectedRange(selection)
    if (!range || range.collapsed || !range.intersectsNode(layer)) return
    if (root === doc && !composed) {
      const first = groups[0]
      const last = groups[groups.length - 1]
      // Blink takes an end in a hidden uncut block for one in the block after it.
      for (const end of [range.startContainer, range.endContainer]) {
        const group = groups.find((el) => el.contains(end))
        if (group && bodyOf(group) !== group) draw(group)
      }
      draw(first)
      draw(last)
      // Blink clips a page-wide selection to the drawn text and caches that
      // range, but `containsNode()` looks again.
      const isClipped = (text: Node | null) =>
        !!text &&
        selection.containsNode(text, true) &&
        !range.intersectsNode(text)
      if (isClipped(bodyOf(first).firstChild)) range.setStart(first, 0)
      if (isClipped(bodyOf(last).lastChild))
        range.setEnd(last, last.childNodes.length)
    }
    const exact = composed ?? range
    const ends = [exact.startContainer, exact.endContainer].filter(
      (node) => layer.contains(node) || hostOf(node),
    )
    const covered = groups.filter(
      (group) =>
        range.intersectsNode(hostOf(group) ?? group) &&
        (!composed ||
          partOf(group.getRootNode(), composed).intersectsNode(group)),
    )
    // Hidden groups don't render, so the browser would leave them out of a copy.
    if (ends.length === 2) {
      const text = covered.map((group) => textIn(group, exact)).join("\n")
      event.clipboardData.setData("text/plain", text.replace(/\xa0/g, " "))
      event.preventDefault()
      return
    }
    // The browser copies the rest, so the page around the list keeps its format.
    for (const group of composed ? [] : covered)
      if (ends.some((node) => group.contains(node))) draw(group)
    standIn(covered, exact)
    // Blink copies nothing from a page that is all shadow root if the selection
    // is read here.
    if (!isWebKit || root !== doc || !ends.length) return
    const { focusNode, focusOffset } = selection
    if (focusNode) selection.extend(focusNode, focusOffset)
  }

  // On the root, so handlers in the rows run first and can prevent this.
  root.addEventListener("mousedown", onMouseDown as EventListener)
  doc.addEventListener("contextmenu", onContextMenu)
  doc.addEventListener("copy", onCopy)
  if (isWebKit) doc.addEventListener("selectstart", onSelectStart)
  return () => {
    stop()
    root.removeEventListener("mousedown", onMouseDown as EventListener)
    doc.removeEventListener("contextmenu", onContextMenu)
    doc.removeEventListener("copy", onCopy)
    doc.removeEventListener("selectstart", onSelectStart)
  }
}
