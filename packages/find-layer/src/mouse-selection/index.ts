import { scaleOf, viewEdgesOf } from "../core/scale"
import type { CellSpan, SelectionHost } from "../core/text-layer"

interface TextPoint {
  node: Text
  offset: number
}

const DRAG_THRESHOLD = 3
const STAND_IN_SIZE = 2000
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
  const isWebKit = win.navigator.vendor === "Apple Computer, Inc."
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
  let drawFrame = 0
  let boxes: HTMLElement[] = []
  let hosts: HTMLElement[] = []
  const positioned = new Set<HTMLElement>()
  const drawn = new Set<HTMLElement>()

  // Firefox's blocks sit in shadow roots, where a DOM Range can't span two.
  const rootsOf = () =>
    Array.from(layer.children).flatMap((el) => el.shadowRoot ?? [])
  const hostOf = (node: Node) => {
    const own = node.getRootNode()
    return own !== root && own instanceof win.ShadowRoot ? own.host : undefined
  }

  function isBefore(a: TextPoint, b: TextPoint) {
    const [from, to] = [hostOf(a.node), hostOf(b.node)]
    if (from !== to && from && to)
      return !!(from.compareDocumentPosition(to) & 4)
    const range = doc.createRange()
    range.setStart(b.node, b.offset)
    return range.comparePoint(a.node, a.offset) < 0
  }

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
  function partOf(group: HTMLElement, range: AbstractRange): string {
    const { startContainer, startOffset, endContainer, endOffset } = range
    const part = doc.createRange()
    part.selectNodeContents(group)
    if (group.contains(startContainer))
      part.setStart(startContainer, startOffset)
    if (group.contains(endContainer)) part.setEnd(endContainer, endOffset)
    return host.textOf(part.toString())
  }

  // The same range in the list's own tree, around the roots its ends are in.
  function lightRange(range: AbstractRange): Range {
    const light = doc.createRange()
    const from = hostOf(range.startContainer)
    const to = hostOf(range.endContainer)
    light.setStart(range.startContainer, range.startOffset)
    if (from) light.setStartBefore(from)
    if (to) light.setEndAfter(to)
    else light.setEnd(range.endContainer, range.endOffset)
    return light
  }

  function groupsIn(range: AbstractRange): HTMLElement[] {
    const light = lightRange(range)
    return groupsOf().filter((group) => {
      const host = hostOf(group)
      if (!light.intersectsNode(host ?? group)) return false
      const own = doc.createRange()
      own.selectNodeContents(group.getRootNode())
      if (host && host === hostOf(range.startContainer))
        own.setStart(range.startContainer, range.startOffset)
      if (host && host === hostOf(range.endContainer))
        own.setEnd(range.endContainer, range.endOffset)
      return own.intersectsNode(group)
    })
  }

  const textOf = (range: AbstractRange) =>
    groupsIn(range)
      .map((group) => partOf(group, range))
      .join("\n")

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
      el.style.contentVisibility = "visible"
      el.style.setProperty("display", "block", "important")
      drawn.add(el)
    }
  }

  // A block's last line break isn't drawn, so an empty last row needs another.
  const endsEmpty = (text: string) => !text || text.endsWith("\n")

  // Drawing every group is slow in long lists, so plain blocks hold the text of
  // the hidden ones for a frame.
  function standIn(groups: HTMLElement[]) {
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
      let hidden: HTMLElement | undefined
      for (let el = group; el !== layer; el = el.parentElement!)
        if (isHidden(el)) hidden = el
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
        hidden.before(box)
      }
      const text = host.textOf(group.textContent!)
      lines.push(text)
      size += text.length
      if (size >= STAND_IN_SIZE) flush()
    }
    flush()
  }

  // Firefox leaves shadow roots out of a copy that starts or ends outside them.
  function standInRoots(range: AbstractRange) {
    drawFrame ||= win.requestAnimationFrame(restore)
    const covered = new Map<HTMLElement, string[]>()
    for (const group of groupsIn(range)) {
      const host = hostOf(group) as HTMLElement
      const parts = covered.get(host) ?? []
      covered.set(host, [...parts, partOf(group, range)])
    }
    for (const [host, parts] of covered) {
      const text = parts.join("\n")
      const box = doc.createElement("div")
      box.style.cssText = "position:relative;height:0;white-space:pre"
      box.textContent = endsEmpty(text) ? text + "\n" : text
      // On the side of the root the selection covers.
      if (host === hostOf(range.startContainer)) host.after(box)
      else host.before(box)
      host.style.display = "none"
      boxes.push(box)
      hosts.push(host)
    }
  }

  function restore() {
    win.cancelAnimationFrame(drawFrame)
    drawFrame = 0
    for (const box of boxes) box.remove()
    for (const host of hosts) host.style.display = "contents"
    hosts = []
    for (const el of positioned) el.style.position = el.style.contain = ""
    for (const el of drawn) el.style.contentVisibility = el.style.display = ""
    boxes = []
    positioned.clear()
    drawn.clear()
    sync()
  }

  const groupsOf = () =>
    [layer, ...rootsOf()].flatMap((parent) =>
      Array.from(
        parent.querySelectorAll<HTMLElement>(".fl-group:not(.fl-ruler)"),
      ).filter((el) => !el.shadowRoot),
    )

  // Firefox reports a selection with an end in a root as a caret, except here.
  function composedRange(selection: Selection): AbstractRange | undefined {
    const shadowRoots = rootsOf()
    if (!shadowRoots.length || !selection.rangeCount) return
    if (root !== doc) shadowRoots.push(root as ShadowRoot)
    const ends = selection.getComposedRanges({ shadowRoots })[0]
    const { startContainer, startOffset, endContainer, endOffset } = ends
    const isInside = (node: Node) => !!hostOf(node) || root.contains(node)
    if (isInside(startContainer) && isInside(endContainer)) return ends
    const own = selectedRange(selection)
    if (!own) return
    return {
      collapsed: ends.collapsed,
      startContainer: isInside(startContainer)
        ? startContainer
        : own.startContainer,
      startOffset: isInside(startContainer) ? startOffset : own.startOffset,
      endContainer: isInside(endContainer) ? endContainer : own.endContainer,
      endOffset: isInside(endContainer) ? endOffset : own.endOffset,
    }
  }

  // Where the selection started, to extend it from there.
  function selectedAnchor(): TextPoint | undefined {
    const selection = doc.getSelection()
    if (!selection?.rangeCount) return
    const ends = composedRange(selection)
    if (ends && hostOf(ends.startContainer) && hostOf(ends.endContainer))
      return selection.direction === "backward"
        ? { node: ends.endContainer as Text, offset: ends.endOffset }
        : { node: ends.startContainer as Text, offset: ends.startOffset }
    const { anchorNode, anchorOffset } = selection
    // A reset leaves the old selection on the layer itself.
    return anchorNode !== layer && layer.contains(anchorNode)
      ? { node: anchorNode as Text, offset: anchorOffset }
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
    if (anchor?.startContainer === layer || !anchor?.startContainer.isConnected)
      return stop()
    const point = anchor && pointAt(last.x, last.y, unit === "word")
    if (!anchor || !point) return
    const [from, to] = (unit && spanAt(point, unit)) ?? [point, point]
    const selection = doc.getSelection()
    const { startContainer, startOffset } = anchor
    if (isBefore(from, { node: startContainer as Text, offset: startOffset }))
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
    const extended = event.shiftKey ? selectedAnchor() : undefined
    unit = undefined
    anchor = doc.createRange()
    if (extended) anchor.setStart(extended.node, extended.offset)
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
    if (root === doc || (own && root.contains(own.commonAncestorContainer)))
      return own
    if (selection.type === "Caret") return undefined
    // Blink reports a selection that ends in a shadow root as collapsed, and
    // one with both ends in shadow roots as none.
    if (own && !own.collapsed && !own.intersectsNode(outermost()))
      return undefined
    const range = doc.createRange()
    range.selectNodeContents(root)
    const ends = selection.getComposedRanges?.({
      shadowRoots: [root as ShadowRoot],
    })[0]
    if (ends && root.contains(ends.startContainer))
      range.setStart(ends.startContainer, ends.startOffset)
    if (ends && root.contains(ends.endContainer))
      range.setEnd(ends.endContainer, ends.endOffset)
    return range
  }

  // WebKit keeps the ends it found when it selected the page.
  function onSelectStart(event: Event) {
    const groups = groupsOf()
    if (event.target !== doc.body || !groups.length) return
    draw(groups[0])
    draw(groups[groups.length - 1])
  }

  function onCopy(event: ClipboardEvent) {
    // Firefox keeps a field's selection apart from the document's.
    if ((event.composedPath()[0] as Element).matches?.("input,textarea")) return
    const selection = doc.getSelection()
    if (event.defaultPrevented || !event.clipboardData || !selection) return
    if (drawFrame) restore()
    const groups = groupsOf()
    if (!groups.length) return
    const composed = composedRange(selection)
    if (rootsOf().length && (!composed || composed.collapsed)) return
    if (
      composed &&
      hostOf(composed.startContainer) &&
      hostOf(composed.endContainer)
    ) {
      event.clipboardData.setData("text/plain", textOf(composed))
      event.preventDefault()
      return
    }
    // Plain blocks beside the roots hold their text for a frame.
    if (composed) return standInRoots(composed)
    const range = selectedRange(selection)
    if (!range || range.collapsed || !range.intersectsNode(layer)) return
    if (root === doc) {
      const first = groups[0]
      const last = groups[groups.length - 1]
      draw(first)
      draw(last)
      // Blink clips a page-wide selection to the drawn text and caches that
      // range, but `containsNode()` looks again.
      const isClipped = (text: Node | null) =>
        !!text &&
        selection.containsNode(text, true) &&
        !range.intersectsNode(text)
      if (isClipped(first.firstChild)) range.setStart(first, 0)
      if (isClipped(last.lastChild)) range.setEnd(last, last.childNodes.length)
    }
    const ends = [range.startContainer, range.endContainer].filter((node) =>
      layer.contains(node),
    )
    if (ends.length === 2) {
      event.clipboardData.setData("text/plain", textOf(range))
      event.preventDefault()
      return
    }
    // The browser copies the rest, so the page around the list keeps its format.
    const covered = groups.filter((group) => range.intersectsNode(group))
    host.leaveGrids(
      covered.filter(
        (group) => !isHidden(group) || ends.some((n) => group.contains(n)),
      ),
    )
    for (const group of covered)
      if (ends.some((node) => group.contains(node))) draw(group)
    standIn(covered)
    // Blink copies nothing from a page that is all shadow root if the selection
    // is read here.
    if (!isWebKit || root !== doc || !ends.length) return
    const { focusNode, focusOffset } = selection
    if (focusNode) selection.extend(focusNode, focusOffset)
  }

  // On the root, so handlers in the rows run first and can prevent this.
  root.addEventListener("mousedown", onMouseDown as EventListener)
  doc.addEventListener("copy", onCopy)
  if (isWebKit) doc.addEventListener("selectstart", onSelectStart)
  return () => {
    stop()
    root.removeEventListener("mousedown", onMouseDown as EventListener)
    doc.removeEventListener("copy", onCopy)
    doc.removeEventListener("selectstart", onSelectStart)
  }
}
