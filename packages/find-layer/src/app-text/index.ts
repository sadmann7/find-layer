import { scaleOf } from "../core/scale"
import { injectStyles } from "../core/styles"
import type {
  CellMove,
  Spacer,
  VisibleText,
  VisibleTextHost,
  VisibleTextOption,
} from "../core/text-layer"

export interface AppTextOptions {
  /**
   * A CSS selector for the cells that hold the text, inside the scroll element.
   * Only needed when the layer's container doesn't hold the rows.
   */
  cells?: string
}

// `anchor` is where a column's text starts, centers or ends, for an `align` of
// 0, 0.5 or 1.
interface Column {
  anchor: number
  align: number
}

interface DrawnText {
  text: string
  start: number
  width: number
  middle: number
}

interface Cell {
  index: number
  /** Only in blocks the layer has cut. */
  spacer?: Spacer
  node: Text
  from: number
  data: string
  text: string
}

interface Match {
  cell: Cell
  drawn: DrawnText
  /** Where the drawn text starts in the cell's text, or -1 when it holds more than that. */
  at: number
}

const TAG = "fl-text"
const COPY = TAG + ":not([inert])"
const ATTRIBUTE = "data-text"
const ALTERNATIVE = `""/attr(${ATTRIBUTE})`
const STYLE_ID = "find-layer-app-text-styles"
const SETTLE_MS = 100
const MAX_WAIT_MS = 1000
const SKIPPED =
  "input,textarea,select,script,style,svg,iframe,[contenteditable]:not([contenteditable=false]),.fl-layer," +
  TAG

const SELECTION_CSS =
  "::selection{color:transparent;background:color-mix(in srgb,Highlight 30%,transparent)}"

// Chromium and WebKit leave generated content out of Find. Firefox only skips
// it when it's inert, which also hides it from screen readers, so there an inert
// element draws the text and the one around it has only its alternative text.
export const appTextCss = `
.fl-app{color:transparent;line-height:0;text-shadow:none;forced-color-adjust:none}
.fl-app ${SELECTION_CSS}
fl-text::before{content:attr(${ATTRIBUTE})}
@supports (-moz-appearance:none) and (content:${ALTERNATIVE}){${COPY}::before{content:${ALTERNATIVE}}}
`

const plain = (text: string) => text.replace(/\s+/g, " ").trim()

// Shared, so a new layer knows the rows an app kept from an earlier one.
const copies = new WeakMap<Text, HTMLElement>()
// Texts just emptied here, which another layer's observer still hears about.
const emptied = new Set<Node>()

const isNear = (a: number, b: number) => Math.abs(a - b) < 0.75

/**
 * Keeps the text an app draws in its rows, with its own colors, fonts and
 * alignment, as the `visibleText` option of a text layer.
 */
export function appText({ cells }: AppTextOptions = {}): VisibleTextOption {
  return Object.assign((host: VisibleTextHost) => keepAppText(host, cells), {
    rootCss: SELECTION_CSS,
  })
}

function keepAppText(
  host: VisibleTextHost,
  selector: string | undefined,
): VisibleText {
  const { container, scrollElement, layer } = host
  const doc = container.ownerDocument
  const win = doc.defaultView!
  const scroller =
    "tagName" in scrollElement ? (scrollElement as HTMLElement) : undefined
  const root = selector ? (scroller ?? doc.body) : container
  const isWebKit = win.navigator.vendor === "Apple Computer, Inc."
  const template = doc.createElement(TAG)
  if (
    win.CSS.supports("-moz-appearance", "none") &&
    win.CSS.supports("content", ALTERNATIVE)
  ) {
    const drawn = doc.createElement(TAG)
    drawn.inert = true
    drawn.setAttribute("aria-hidden", "true")
    template.append(drawn)
  }
  const margins = new WeakMap<Spacer, number>()
  const widths = new WeakMap<Spacer, number>()
  const range = doc.createRange()
  const columns: (Column | undefined)[] = []
  let timer = 0
  let frame = 0
  let askedAt = 0
  let shift = 0
  const scrollLeft = () => (scroller ? scroller.scrollLeft : win.scrollX)
  let lastLeft = scrollLeft()

  if (host.injectStyles) injectStyles(container, STYLE_ID, appTextCss)
  layer.classList.add("fl-app")

  // The app's framework still owns the text node, so it stays in place, empty.
  // When the app writes to it again, the observer moves the new text over.
  function convert(node: Text, isAdded: boolean) {
    const text = node.data
    let copy = copies.get(node)
    if (!text && copy && isAdded) {
      if (node.nextSibling !== copy) node.after(copy)
      return
    }
    if (!text.trim()) {
      copy?.remove()
      copies.delete(node)
      return
    }
    if (!copy) {
      copy = template.cloneNode(true) as HTMLElement
      copies.set(node, copy)
    }
    copy.setAttribute(ATTRIBUTE, text)
    copy.firstElementChild?.setAttribute(ATTRIBUTE, text)
    if (node.nextSibling !== copy) node.after(copy)
    emptied.add(node)
    node.data = ""
    // Queued after the write, so it runs behind the observers the write wakes.
    queueMicrotask(() => emptied.delete(node))
  }

  const isSkipped = (el: Element | null) =>
    !el || !!el.closest(SKIPPED) || !!(selector && !el.closest(selector))

  function convertIn(el: Element) {
    if (selector && !el.closest(selector)) {
      for (const cell of el.querySelectorAll(selector))
        if (!isSkipped(cell)) convertIn(cell)
      return
    }
    // Collected first, because converting adds elements to walk into.
    const texts: Text[] = []
    const walker = el.querySelector(SKIPPED)
      ? doc.createTreeWalker(
          el,
          NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
          (node) =>
            node.nodeType === 1 && (node as Element).matches(SKIPPED)
              ? NodeFilter.FILTER_REJECT
              : NodeFilter.FILTER_ACCEPT,
        )
      : doc.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    while (walker.nextNode())
      if (walker.currentNode.nodeType === 3)
        texts.push(walker.currentNode as Text)
    for (const text of texts) convert(text, true)
  }

  function restoreIn(el: Element) {
    for (const copy of el.querySelectorAll(COPY)) {
      const node = copy.previousSibling as Text | null
      if (!node || copies.get(node) !== copy) continue
      if (!node.data) node.data = copy.getAttribute(ATTRIBUTE)!
      copies.delete(node)
      copy.remove()
    }
  }

  // The layer cuts its text on every scroll, so its own changes aren't observed.
  function watch(el: Element) {
    if (el === layer) return
    if (!el.contains(layer))
      return observer.observe(el, {
        childList: true,
        characterData: true,
        subtree: true,
        attributeFilter: ["contenteditable"],
      })
    observer.observe(el, { childList: true })
    for (const child of el.children) watch(child)
  }

  function onMutations(records: MutationRecord[]) {
    let hasChanged = false
    for (const { type, target, addedNodes, removedNodes } of records) {
      if (type === "attributes") {
        // An editor reads and writes the text itself.
        if ((target as Element).closest(SKIPPED)) restoreIn(target as Element)
        else convertIn(target as Element)
        hasChanged = true
        continue
      }
      if (type === "characterData") {
        const isOwn = emptied.has(target) && !(target as Text).data
        if (isOwn || isSkipped(target.parentElement)) continue
        convert(target as Text, false)
        hasChanged = true
        continue
      }
      for (const node of removedNodes) {
        if (node.isConnected) continue
        if (node.nodeType === 3) copies.get(node as Text)?.remove()
        // Grids that reuse rows can write to them before they're back.
        else if (selector && node.nodeType === 1) watch(node as Element)
      }
      for (const node of addedNodes) {
        if (!node.isConnected) continue
        if (node.nodeType === 1 && target.contains(layer))
          watch(node as Element)
        if (node.nodeType === 3) {
          if (isSkipped(node.parentElement)) continue
          convert(node as Text, true)
        } else if (node.nodeType === 1 && !(node as Element).closest(SKIPPED))
          convertIn(node as Element)
        else continue
        hasChanged = true
      }
    }
    // The records left are this function's own changes.
    observer.takeRecords()
    if (hasChanged) requestAlign()
  }

  // Aligning reads the page's layout, so it waits for a pause in scrolling. Until
  // then, new rows go by where the last ones had their text.
  function requestAlign() {
    const now = performance.now()
    if (!timer) askedAt = now
    else if (now - askedAt > MAX_WAIT_MS) return
    win.clearTimeout(timer)
    timer = win.setTimeout(align, columns.length ? SETTLE_MS : 0)
  }

  function nextSpacer(spacer: Spacer): Spacer | undefined {
    let node = spacer.nextSibling
    while (node?.nodeType === 3 && !(node as Text).data.includes("\n"))
      node = node.nextSibling
    const next = node as Spacer | null
    return next && next._cell > spacer._cell ? next : undefined
  }

  function measureCell(spacer: Spacer): number {
    const node = spacer.nextSibling as Text | null
    if (node?.nodeType !== 3) return 0
    const { data } = node
    const from = data.startsWith("\t") ? 1 : 0
    const end = data.indexOf("\n", from)
    range.setStart(node, from)
    range.setEnd(node, end < 0 ? data.length : end)
    return range.getBoundingClientRect().width / scaleOf(layer, "width")
  }

  function expectedStart(cell: number, width: number): number {
    const column = columns[cell]
    if (column) return column.anchor - column.align * width
    const edges = host.edges()
    return edges[Math.min(cell, edges.length - 1)] ?? 0
  }

  function rowsOf(spacers: Iterable<Spacer>): Set<Spacer> {
    const rows = new Set<Spacer>()
    for (const spacer of spacers) {
      let first: Node | null = spacer
      while (first && (first as Spacer)._cell !== 0)
        first = first.previousSibling
      if (first) rows.add(first as Spacer)
    }
    return rows
  }

  function placeRow(first: Spacer, starts?: Map<Spacer, number>) {
    let end = 0
    for (let spacer: Spacer | undefined = first; spacer;) {
      const width = widths.get(spacer) ?? 0
      const next = nextSpacer(spacer)
      const start = starts?.get(spacer) ?? expectedStart(spacer._cell, width)
      const margin = start - end
      if (margins.get(spacer) !== margin) {
        margins.set(spacer, margin)
        spacer.style.marginInlineStart = margin + "px"
      }
      end = start + (next?._width ?? 0)
      spacer = next
    }
  }

  function place(spacers: Spacer[], isMeasured: boolean) {
    if (isMeasured)
      for (const spacer of spacers) {
        const next = nextSpacer(spacer)
        // WebKit's advance after a tab can be wider than the text it draws.
        widths.set(
          spacer,
          next && !isWebKit ? next._width : measureCell(spacer),
        )
        const before = spacer.previousElementSibling as Spacer | null
        if (spacer._cell && before)
          widths.set(before, isWebKit ? measureCell(before) : spacer._width)
      }
    else requestAlign()
    for (const row of rowsOf(spacers)) placeRow(row)
  }

  function drawnRows(limit = Infinity): Map<number, DrawnText[]> {
    const rows = new Map<number, DrawnText[]>()
    const isRtl = host.isRtl()
    const scale = scaleOf(layer, "width")
    const scaleY = scaleOf(layer)
    const box = layer.getBoundingClientRect()
    for (const copy of root.querySelectorAll(COPY)) {
      const rect = copy.getBoundingClientRect()
      if (!rect.width || rect.bottom <= box.top || rect.top >= box.bottom)
        continue
      const middle = ((rect.top + rect.bottom) / 2 - box.top) / scaleY
      const row = host.rowAt(middle + shift)
      let texts = rows.get(row)
      if (!texts) {
        if (rows.size === limit) break
        rows.set(row, (texts = []))
      }
      texts.push({
        text: plain(copy.getAttribute(ATTRIBUTE)!),
        start: (isRtl ? box.right - rect.right : rect.left - box.left) / scale,
        width: rect.width / scale,
        middle,
      })
    }
    return rows
  }

  function layerCells(row: number): Cell[] {
    const cells: Cell[] = []
    const inGrid = host.isInGrid(row)
    for (const [index, span] of (host.cellsOf(row) ?? []).entries()) {
      const { node, start, end } = span
      const data = node.data.slice(start, end)
      const cell = { node, from: start, data, text: plain(data) }
      if (inGrid) {
        cells.push({ index, ...cell })
        continue
      }
      let before = node.previousSibling
      while (before?.nodeType === 3 && !(before as Text).data)
        before = before.previousSibling
      const spacer = before as Spacer | null
      if (spacer?._cell === undefined) continue
      cells.push({ index: spacer._cell, spacer, ...cell })
    }
    return cells
  }

  // A value can repeat in a row, so of the cells a drawn text could be, the one
  // nearest to where its column was last seen wins, then the next in order.
  function matchRow(row: number, texts: DrawnText[]): Match[] {
    const matches: Match[] = []
    const left = layerCells(row).filter((cell) => cell.text)
    let last = -1
    for (const drawn of texts) {
      let found: Match | undefined
      let least = Infinity
      for (const cell of left) {
        const at = cell.text.indexOf(drawn.text)
        if (at < 0 && !drawn.text.includes(cell.text)) continue
        const { index } = cell
        const column = columns[index]
        let distance = index > last ? index - last : 1000 + index
        if (column)
          distance = Math.abs(
            column.anchor - drawn.start - column.align * drawn.width,
          )
        if (cell.text !== drawn.text) distance += 1e6
        if (distance >= least) continue
        least = distance
        found = { cell, drawn, at }
      }
      if (!found) continue
      last = found.cell.index
      left.splice(left.indexOf(found.cell), 1)
      matches.push(found)
    }
    return matches
  }

  function learnColumns(matches: Match[]): boolean {
    const samples = new Map<number, DrawnText[]>()
    for (const { cell, drawn } of matches) {
      if (cell.text !== drawn.text) continue
      const items = samples.get(cell.index)
      if (items) items.push(drawn)
      else samples.set(cell.index, [drawn])
    }
    let hasMoved = false
    for (const [i, items] of samples) {
      const old = columns[i]
      const anchorOf = ({ start, width }: DrawnText, align: number) =>
        start + align * width
      const align =
        [old?.align ?? 0, 0, 1, 0.5].find((side) =>
          items.every((item) =>
            isNear(anchorOf(item, side), anchorOf(items[0], side)),
          ),
        ) ?? 0
      const anchor = anchorOf(items[0], align)
      if (old?.align === align && isNear(old.anchor, anchor)) continue
      columns[i] = { anchor, align }
      hasMoved = true
    }
    return hasMoved
  }

  function align() {
    win.clearTimeout(timer)
    timer = 0
    if (!layer.isConnected) return
    const matches = Array.from(drawnRows(), ([row, texts]) =>
      matchRow(row, texts).map((match) => ({ row, ...match })),
    ).flat()
    const hasMoved = learnColumns(matches)
    if (hasMoved) host.moveColumns()
    const starts = new Map<Spacer, number>()
    const moves: CellMove[] = []
    const shifts: number[] = []
    const scale = scaleOf(layer, "width")
    const scaleY = scaleOf(layer)
    const { top } = layer.getBoundingClientRect()
    for (const match of matches) {
      const { row, drawn, at } = match
      // Moving the columns can have moved the text along its node.
      const cell = match.cell.spacer
        ? match.cell
        : layerCells(row).find(({ index }) => index === match.cell.index)!
      const { index, spacer, node, from, data } = cell
      const side = columns[index]?.align ?? 0
      let width = 0
      if (spacer) width = widths.get(spacer) ?? 0
      else if (side) {
        range.setStart(node, from)
        range.setEnd(node, from + data.length)
        width = range.getBoundingClientRect().width / scale
      }
      // WebKit rounds the box of part of a text node out to whole pixels.
      if (
        isWebKit &&
        Math.abs(width - drawn.width) < 2 &&
        cell.text === drawn.text
      )
        width = drawn.width
      let start = drawn.start + side * (drawn.width - width)
      if (at > 0) {
        // The app draws this cell in parts, and this one starts further in.
        range.setStart(node, from)
        let before = cell.text.slice(0, at).replaceAll(" ", "").length
        let end = 0
        while (before || !data[end].trim()) if (data[end++].trim()) before--
        range.setEnd(node, from + end)
        start = drawn.start - range.getBoundingClientRect().width / scale
      } else if (shifts.length < 20) {
        range.setStart(node, from)
        range.setEnd(node, from + data.length)
        const rect = range.getBoundingClientRect()
        const middle = ((rect.top + rect.bottom) / 2 - top) / scaleY
        if (rect.height) shifts.push(drawn.middle - middle)
      }
      if (spacer) starts.set(spacer, start)
      else moves.push({ row, cell: index, start })
    }
    if (moves.length) host.moveCells(moves)
    const rows = rowsOf(starts.keys())
    if (hasMoved)
      for (const row of rowsOf(host.shownSpacers()))
        if (!rows.has(row)) placeRow(row)
    for (const row of rows) placeRow(row, starts)
    shifts.sort((a, b) => a - b)
    const change = shifts[shifts.length >> 1] ?? 0
    if (Math.abs(change) < 0.5) return
    shift += change
    layer.style.top = shift + "px"
  }

  // Pinned columns move over the others when the list scrolls sideways. A few
  // rows tell how far.
  function followColumns() {
    frame = 0
    if (!layer.isConnected) return
    const matches = Array.from(drawnRows(3), ([row, texts]) =>
      matchRow(row, texts),
    ).flat()
    if (!learnColumns(matches)) return
    host.moveColumns()
    for (const row of rowsOf(host.shownSpacers())) placeRow(row)
  }

  function onScroll() {
    if (timer) requestAlign()
    const left = scrollLeft()
    if (left === lastLeft) return
    lastLeft = left
    requestAlign()
    frame ||= win.requestAnimationFrame(followColumns)
  }

  const observer = new win.MutationObserver(onMutations)
  convertIn(root)
  if (isWebKit && selector) {
    // WebKit forgets a subgrid's columns when text in it changes, until the grid
    // around it changes too. react-data-grid's rows are subgrids of its scroller.
    const nudge = root.appendChild(doc.createElement(TAG))
    void nudge.offsetWidth
    nudge.remove()
  }
  watch(root)
  scrollElement.addEventListener("scroll", onScroll, { passive: true })
  requestAlign()

  return {
    place,
    edgeOf: (cell) =>
      columns[cell]?.align ? undefined : columns[cell]?.anchor,
    startOf: (cell, getWidth) =>
      expectedStart(cell, columns[cell]?.align ? getWidth() : 0),
    destroy() {
      onMutations(observer.takeRecords())
      win.clearTimeout(timer)
      win.cancelAnimationFrame(frame)
      observer.disconnect()
      scrollElement.removeEventListener("scroll", onScroll)
      restoreIn(root)
    },
  }
}
