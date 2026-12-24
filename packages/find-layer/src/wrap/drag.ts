type Point = [node: Node, offset: number]

interface DragHost {
  container: HTMLElement
  layer: HTMLElement
  pane: Element
  rowAtY: (y: number) => HTMLElement | undefined
  rowElementOf: (node: Node) => HTMLElement | undefined
  viewEdges: () => [number, number]
}

interface Press {
  event: MouseEvent
  target: Element
  /** The layer's text nearest the press, or the word or message for more clicks. */
  text: Range | undefined
  /** Where the browser started the selection, in the app's row. */
  own?: Point
  isInApp?: boolean
  isInChat?: boolean
  /** Where the selection ended before a click with Shift. */
  before?: Point
}

const FIELD = "input,textarea,select,[contenteditable]"

const startOf = (range: Range): Point => [
  range.startContainer,
  range.startOffset,
]
const endOf = (range: Range): Point => [range.endContainer, range.endOffset]

const hasOwnText = (el: Element | null) =>
  Array.from(el?.childNodes ?? []).some(
    (node) => node.nodeType === 3 && (node as Text).data.trim(),
  )

// Chromium shows a selection inside a shadow root only to that root.
export function selectionIn(root: Node) {
  const { getSelection } = root as Document
  return getSelection
    ? getSelection.call(root)
    : root.ownerDocument!.getSelection()
}

// Names and empty space belong to the app's rows, which all come before the
// layer in the page. A selection from one to the other covers every row, so an
// end in an app row moves to the nearest text of that message.
export function followDrag(host: DragHost): () => void {
  const { container, layer, pane, rowAtY, rowElementOf, viewEdges } = host
  const doc = container.ownerDocument
  const win = doc.defaultView!
  const root = layer.getRootNode() as Document
  let press: Press | undefined
  let selectStart: Event | undefined
  let pointer: MouseEvent
  let frame = 0

  const isInApp = (node: Node | null) =>
    container.contains(node) && !layer.contains(node)

  // Off the list, the browser can pick text from any message.
  const isAppPoint = (target: Node | null, node: Node | null) =>
    isInApp(target) ||
    isInApp(node) ||
    (!layer.contains(target) && layer.contains(node))

  // Firefox leaves the last message out of a copy that starts on an element, so
  // a row without text uses the end of the text before it.
  function edgeOf(row: Node, isEnd: boolean, isBlank = false): Point {
    const { SHOW_TEXT, FILTER_ACCEPT, FILTER_SKIP } = NodeFilter
    const walker = doc.createTreeWalker(layer, SHOW_TEXT, (node) =>
      node.nodeValue!.trim() ? FILTER_ACCEPT : FILTER_SKIP,
    )
    walker.currentNode = row
    const own = isEnd ? walker.lastChild() : walker.firstChild()
    walker.currentNode = row
    const before = isBlank || !own ? walker.previousNode() : null
    const text = before ?? own ?? walker.nextNode()
    if (!text) return [row, 0]
    return [text, before || (own && isEnd) ? text.nodeValue!.length : 0]
  }

  const isBlank = (row: HTMLElement) =>
    !row.offsetHeight || !row.textContent.trim()

  function caretAt(x: number, y: number): Point | undefined {
    const shadowRoots = root === doc ? [] : [root as unknown as ShadowRoot]
    const caret = doc.caretPositionFromPoint?.(x, y, { shadowRoots })
    if (caret) return [caret.offsetNode, caret.offset]
    const range = doc.caretRangeFromPoint?.(x, y)
    return range ? startOf(range) : undefined
  }

  function textAt({ clientX, clientY }: MouseEvent): Point | undefined {
    const [top, bottom] = viewEdges()
    const y = Math.max(top, Math.min(clientY, bottom - 1))
    const row = rowAtY(y)
    if (!row) return undefined
    const box = row.getBoundingClientRect()
    const { pointerEvents, direction } = win.getComputedStyle(row)
    if (pointerEvents === "none" || row.closest("[hidden]")) return undefined
    if (isBlank(row)) return edgeOf(row, false, true)
    if (y < box.top || y >= box.bottom) return edgeOf(row, y >= box.top)
    const x = Math.max(box.left + 1, Math.min(clientX, box.right - 1))
    const caret = caretAt(x, y)
    if (caret && row.contains(caret[0])) return caret
    // Something the app draws covers the text there.
    const isRight = x > (box.left + box.right) / 2
    return edgeOf(row, isRight === (direction === "ltr"))
  }

  function rangeAt(point: Point | undefined, clicks: number) {
    if (!point) return undefined
    const range = doc.createRange()
    range.setStart(...point)
    const row = rowElementOf(point[0])!
    if (clicks > 2) {
      range.setStart(...edgeOf(row, false))
      range.setEnd(...edgeOf(row, true))
    }
    if (clicks !== 2) return range
    const [node, offset] = point
    const word = new Intl.Segmenter(undefined, { granularity: "word" })
      .segment(node.nodeValue ?? "")
      .containing(offset)
    if (word?.isWordLike) {
      range.setStart(node, word.index)
      range.setEnd(node, word.index + word.segment.length)
    }
    return range
  }

  function select(selection: Selection, anchor: Point, focus: Point) {
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
    const now = [anchorNode, anchorOffset, focusNode, focusOffset]
    if ([...anchor, ...focus].some((value, i) => value !== now[i]))
      selection.setBaseAndExtent(...anchor, ...focus)
  }

  function correct() {
    const selection = selectionIn(root)
    if (!press || selection?.rangeCount !== 1) return
    const { event, target } = press
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
    if (event.defaultPrevented || selectStart?.defaultPrevented) return
    // Extending with Shift doesn't always fire selectstart.
    if (!selectStart && (!event.shiftKey || selection.isCollapsed)) return
    // A button can keep the browser from extending the selection.
    if (focusNode === press.before?.[0] && focusOffset === press.before[1])
      return
    if (press.isInApp === undefined) {
      press.isInApp =
        isInApp(target) ||
        isInApp(anchorNode) ||
        (target.contains(container) && layer.contains(anchorNode))
      if (isInApp(anchorNode)) press.own = [anchorNode!, anchorOffset]
      // The browser can move the start later: to the wrong side of a pressed
      // word, or in Chromium to another message.
      if (!press.isInApp)
        press.text = !layer.contains(anchorNode)
          ? undefined
          : event.detail > 1
            ? selection.getRangeAt(0).cloneRange()
            : rangeAt([anchorNode!, anchorOffset], 1)
    }

    const over = root.elementFromPoint(pointer.clientX, pointer.clientY)
    const { text, own } = press
    const isInside = container.contains(over)
    const isDrag = !event.shiftKey
    // Another chat on the page holds the start and corrects the end itself.
    const isOwn = !!text || layer.contains(anchorNode)
    if (isDrag && !isOwn && anchorNode!.parentElement?.closest(".fl-layer"))
      return
    // Past the edge of the chat, the browser selects every message on that side.
    const isPast = press.isInChat && !isInside && isDrag && !!text
    const isOverApp = isPast || isAppPoint(over, focusNode)
    const hasMoved =
      text && rowElementOf(anchorNode!) !== rowElementOf(text.startContainer)
    if (!isOverApp && !press.isInApp && !hasMoved) return
    let focus: Point | undefined =
      isOverApp || layer.contains(over)
        ? textAt(pointer)
        : [focusNode!, focusOffset]
    // Firefox reports an end outside the shadow root that holds the chat.
    if (focus?.[0].getRootNode() !== root) return
    // A reset removes the text the drag started in.
    if (text?.startContainer === layer) return
    if (!text) {
      if (press.isInApp) return
      if (focus[0] !== focusNode || focus[1] !== focusOffset)
        selection.extend(...focus)
      return
    }

    const side = text.comparePoint(...focus)
    // Dragging over one name selects no message, so the name stays selected.
    if (
      (!side || target === over) &&
      (hasOwnText(target) || hasOwnText(over)) &&
      own &&
      // Firefox can end on the container, before every message.
      focusNode !== container &&
      (isInside || isInApp(focusNode)) &&
      (anchorNode === own[0] || isInApp(focusNode))
    ) {
      if (anchorNode !== own[0])
        select(selection, own, [focusNode!, focusOffset])
      return
    }
    if (!side) return select(selection, startOf(text), endOf(text))
    const row = event.detail > 2 && rowElementOf(focus[0])
    if (row) focus = edgeOf(row, side > 0)
    select(selection, side < 0 ? endOf(text) : startOf(text), focus)
  }

  function follow() {
    correct()
    frame = win.requestAnimationFrame(follow)
  }

  function stop() {
    win.cancelAnimationFrame(frame)
    toggleDrag("removeEventListener")
  }

  function onMouseMove(event: MouseEvent) {
    // The browser moves the selection after this, so it's still at the press.
    correct()
    pointer = event
    if (!(event.buttons & 1)) stop()
  }

  function onMouseUp(event: MouseEvent) {
    pointer = event
    const dbg = (label: string) => {
      const sel = selectionIn(root)
      const d = (n: any) =>
        n && (n.nodeType === 3 ? n.data.slice(0, 11) : n.nodeName + "#" + n.id)
      const [top, bottom] = viewEdges()
      const y = Math.max(top, Math.min(event.clientY, bottom - 1))
      const row = rowAtY(y)
      const over = root.elementFromPoint(event.clientX, event.clientY)
      ;(win as any).L?.push(
        `${label} sel ${d(sel?.anchorNode)}:${sel?.anchorOffset}>${d(sel?.focusNode)}:${sel?.focusOffset} over ${d(over)} y ${y} row ${row?.textContent?.slice(0, 11)} hidden ${!!row?.closest("[hidden]")} pe ${row && win.getComputedStyle(row).pointerEvents} textAt ${textAt(event)?.map((v) => (typeof v === "object" ? d(v) : v))} isInChat ${press?.isInChat} text ${!!press?.text} ss ${!!selectStart}`,
      )
    }
    dbg("UP before")
    correct()
    dbg("UP after")
    stop()
  }

  function onSelectStart(event: Event) {
    selectStart = event
  }

  function onMouseDown(event: MouseEvent) {
    stop()
    if (event.button) return
    const target = event.target as Element
    selectStart = undefined
    pointer = event
    if (target.closest(FIELD)) {
      press = undefined
      return
    }
    if (event.shiftKey) {
      const selection = selectionIn(root)
      const { anchorNode, anchorOffset, focusNode, focusOffset } = selection!
      press = { target, text: undefined, ...press, event }
      press.before = focusNode ? [focusNode, focusOffset] : undefined
      press.isInApp = isInApp(anchorNode)
      // WebKit can move the start to the other end of the selection.
      if (!press.isInApp) {
        press.own = undefined
        if (!layer.contains(anchorNode)) press.text = undefined
        // A word or message from earlier clicks stays whole.
        else if (press.text?.comparePoint(anchorNode!, anchorOffset) !== 0)
          press.text = rangeAt([anchorNode!, anchorOffset], 1)
      }
    } else {
      const isNear = isInApp(target) || target.contains(container)
      const row = rowAtY(event.clientY)
      const clicks =
        hasOwnText(target) || (row && isBlank(row)) ? 1 : event.detail
      const text = isNear ? rangeAt(textAt(event), clicks) : undefined
      // Checked now, since the app can remove the row once it scrolls away.
      const isInChat = container.contains(target) || pane.contains(target)
      press = { event, target, text, isInChat }
    }
    toggleDrag("addEventListener")
    frame = win.requestAnimationFrame(follow)
  }

  function toggleDrag(method: "addEventListener" | "removeEventListener") {
    root[method]("selectstart", onSelectStart, true)
    win[method]("mousemove", onMouseMove as EventListener, true)
    win[method]("mouseup", onMouseUp as EventListener, true)
    win[method]("dragstart", stop, true)
  }

  root.addEventListener("mousedown", onMouseDown, true)
  return () => {
    stop()
    root.removeEventListener("mousedown", onMouseDown, true)
  }
}
