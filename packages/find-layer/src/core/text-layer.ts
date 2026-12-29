import { hiddenCss, injectStyles, protectHidden } from "./styles"
import { warnOnDragInDev, watchInDev } from "./dev-warnings"
import { checkText, cleanCell, warnRowSizeInDev } from "./row-options"
import { cellsIn, textIn, textOf } from "./selected-text"
import { supportsUntilFound } from "./support"
import { touchSelection } from "./touch-selection"
import type { TextPoint } from "./extend-selection"

export type RowText = string | readonly string[]

export interface TextLayerOptions {
  /**
   * The element whose top edge is row 0's top edge, such as a virtualizer's
   * inner element sized to the whole list. The layer is appended to it.
   */
  container: HTMLElement
  /** The element that scrolls the list, or `window`. */
  scrollElement: HTMLElement | Window
  /** How many rows the list has. */
  count: number
  /**
   * The text of a row: one string, or one string per cell. With `wrap`, it can
   * also be a node with the markup the app draws, which the layer copies.
   */
  getText: (index: number) => RowText | Node
  /**
   * Pass `wrapText` from `find-layer/wrap` for rows whose text wraps, such as
   * chat messages. The options for cells and groups don't apply then.
   */
  wrap?: (options: TextLayerOptions) => TextLayer
  /** With `wrap`, derive the class for font, padding and width from the item, independent of its position. */
  getRowClass?: (index: number) => string
  /** With `wrap`, return a stable `id` based on the item for the app's `aria-owns` reference. */
  getRowId?: (index: number) => string
  /** With `wrap`, tells the list the height of a row it hasn't drawn yet, before Find scrolls there. */
  setRowSize?: (index: number, size: number) => void
  /** Every row's height in pixels, when rows share one height. */
  rowHeight?: number
  /** Where a row starts, in pixels from the container's top, for rows of different heights. */
  getRowStart?: (index: number) => number
  /** A row's height in pixels, for rows of different heights. */
  getRowSize?: (index: number) => number
  /** Where cells sit: a CSS `grid-template-columns` value, or each cell's distance in pixels from the list's left side (right side in right-to-left lists). */
  columns?: string | readonly number[]
  /** Space between a cell's left edge and its text, in pixels: one number, or one per cell. */
  cellPadding?: number | readonly number[]
  /** Rows per hidden group; 100 by default, and fewer when rows have many cells. */
  groupSize?: number
  /**
   * Which cells go in the layer, by position; all by default. Cells left out
   * aren't drawn or found by the layer, so the rows draw them, and the layer
   * gets lighter.
   */
  searchable?: readonly boolean[]
  /** Rows beyond the visible ones to lay out in cells. */
  overscan?: number
  /** How many rows may keep column spacers or height struts before idle time merges the oldest back. */
  maxSplitRows?: number
  /** When to merge a hidden group's cells back into one text node. */
  merge?: "lazy" | "eager" | "never"
  /**
   * Cut rows as they enter the view (`"view"`) or spend more memory to cut
   * every row at build time and avoid text changes while scrolling (`"all"`).
   */
  split?: "view" | "all"
  /**
   * Lets people select and copy the layer's text. Pass `mouseSelection` from
   * `find-layer/mouse-selection`. `appText()` turns it on, and `false` keeps it off.
   */
  selectable?: Selectable | false
  /**
   * Keeps the text the app draws in its rows. The layer is then transparent
   * and only carries the highlights. Pass `appText()` from `find-layer/app-text`.
   */
  visibleText?: VisibleTextOption
  /** Scrolls a row into view; defaults to centering it in the scroll element. */
  scrollToRow?: (index: number) => void
  /** Find in page or a text fragment revealed a row, or a group when the row isn't known yet. */
  onReveal?: (detail: RevealDetail) => void
  /** Adds the layer's base styles to its document or shadow root. */
  injectStyles?: boolean
  /**
   * Hides the layer from screen readers, for lists whose rows and cells carry
   * the text as `aria-label`s. Find in page still searches it.
   */
  ariaHidden?: boolean
}

export interface RevealDetail {
  /** The revealed row, when the browser put the selection on the match. */
  row: number | undefined
  /** The first row of the revealed group. */
  groupStart: number
  /** The number of rows in the revealed group. */
  groupCount: number
}

export interface CellSpan {
  node: Text
  start: number
  end: number
}

type Selectable = (host: SelectionHost) => () => void

/** What a layer hands `mouseSelection`. It's internal and can change in any release. */
export interface SelectionHost {
  container: HTMLElement
  scrollElement: HTMLElement | Window
  layer: HTMLElement
  blocks(): HTMLElement[]
  rowAt(y: number): number
  cellsOf(row: number): CellSpan[] | undefined
  rowOf(node: Node, offset: number): number | undefined
  sync(): void
  onStart(): void
  onSelect(): void
  leaveGrid(group: Element): void
  appCells?: string
  shadowRoots(): ShadowRoot[]
  composedRange(selection: Selection): StaticRange | undefined
  isBlank(selection: Selection): boolean
  nearestIn(
    cells: CellSpan[],
    x: number,
    y: number,
    isUnder?: boolean,
  ): TextPoint
}

/** What a layer hands `appText`. It's internal and can change in any release. */
export interface VisibleTextHost extends SelectionHost {
  injectStyles: boolean
  isRtl(): boolean
  /** Where each cell's text starts, going by the layer's options. */
  edges(): number[]
  /** The spacers of blocks in view. The others are placed again when they show. */
  shownSpacers(): Spacer[]
  setSteps(steps: number[]): void
  placeAgain(): void
  gridFont(): string | undefined
}

/** What `appText` returns. It's internal and can change in any release. */
export interface VisibleTextOption {
  (host: VisibleTextHost): VisibleText
  /** Styles for blocks in shadow roots, which the page's styles don't reach. */
  rootCss: string
  selectable: Selectable
}

/** What `appText` hands a layer. It's internal and can change in any release. */
export interface VisibleText {
  place(spacers: Spacer[], isMeasured: boolean): void
  placeRows(a: number, b: number, isAgain?: boolean): void
  destroy(): void
}

/** What the adapters and hooks read from a layer, which can change in any release. */
export interface LayerRows {
  inView(): number[]
  heldText(index: number): string
  latestText(index: number): string
  batch?(edit: () => void): void
}

export interface TextLayerStats {
  groups: number
  shownGroups: number
  splitRows: number
  nodes: number
}

export interface TextLayer {
  /** The layer element, for styling. */
  readonly element: HTMLElement
  /** Whether find in page can reach rows that aren't drawn in this browser. */
  readonly reachesHiddenRows: boolean
  /** The row count the layer holds. */
  readonly count: number
  /** Re-reads the scroll position and lays out the rows in view. */
  sync(): void
  /** Re-reads row positions and column edges, after a resize or a row height change. */
  measure(): void
  /** A row's text changed. Only the changed cells are edited, in place. */
  update(index: number): void
  /** `count` rows were inserted before `index`. */
  insert(index: number, count?: number): void
  /** `count` rows starting at `index` were removed. */
  remove(index: number, count?: number): void
  /** Rows were appended or dropped at the end, as in a growing log. */
  setCount(count: number): void
  /** Rebuilds every row, after a sort or a large filter. Find loses its match. */
  reset(count?: number): void
  /** The row a node inside the layer belongs to. */
  rowOf(node: Node, offset?: number): number | undefined
  /** The row the selection starts in, if it's inside the layer. */
  rowOfSelection(): number | undefined
  /** Selects text in a cell, for handing an app search result to the browser's find. */
  select(
    index: number,
    cell: number,
    start: number,
    end: number,
  ): Range | undefined
  /**
   * Moves focus to the block holding a row, keeping the selection, so a newly
   * typed find query starts there. In Safari the selection moves to the
   * empty tab or line break before it, so the find bar counts from it.
   */
  focusRow(index: number): void
  /** Changes where cells sit. */
  setColumns(columns: string | readonly number[] | undefined): void
  rows: LayerRows
  stats(): TextLayerStats
  destroy(): void
}

interface Group {
  el: HTMLElement
  first: number
  count: number
}

export interface Spacer extends HTMLElement {
  _cell: number
  _width: number
  _drawsTab: boolean
}

const STYLE_ID = "find-layer-styles"
const ROW = "flrow"
const CELL = "flcell"

export const textLayerCss = `${hiddenCss}
.fl-layer{position:absolute;top:0;left:0;right:0;z-index:1;contain:size layout style;pointer-events:none;overflow-anchor:none}
.fl-group{position:absolute;left:0;right:0;contain:size layout;white-space:pre;tab-size:0}
.fl-group[hidden]{-webkit-text-size-adjust:100%;text-size-adjust:100%}
.fl-group[aria-hidden]{content-visibility:auto}
.fl-group:focus{outline:none}
flrow{display:block;height:var(--fl-row)}
.fl-group:not([hidden])>flrow{display:grid;grid-template-columns:var(--fl-columns);align-content:center}
.fl-group:not([hidden])>flrow>flcell{display:block;padding-inline-start:var(--fl-pad)}
`

function commonEnds(a: string, b: string): [number, number] {
  let p = 0
  const max = Math.min(a.length, b.length)
  while (p < max && a[p] === b[p]) p++
  let s = 0
  while (s < max - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++
  return [p, s]
}

export function createTextLayer(options: TextLayerOptions): TextLayer {
  warnRowSizeInDev?.(options)
  if (options.wrap) return options.wrap(options)
  const {
    container,
    scrollElement,
    overscan = 3,
    cellPadding = 0,
    groupSize = 100,
    searchable,
    onReveal,
  } = options
  const getText = options.getText as (index: number) => RowText
  const doc = container.ownerDocument
  const win = (doc.defaultView ?? window) as Window & typeof globalThis
  const scroller =
    scrollElement === win || scrollElement === doc.scrollingElement
      ? undefined
      : (scrollElement as HTMLElement)
  const fixed = !options.getRowStart
  const rowHeight = options.rowHeight ?? 24
  const reaches = supportsUntilFound()
  const isWebKit = win.navigator.vendor === "Apple Computer, Inc."
  // Older Chrome, Edge and Firefox search blocks the browser skips on its own.
  const hidden = reaches || isWebKit ? "hidden" : "aria-hidden"
  let { count, columns } = options
  let groups: Group[] = []
  const shown = new Set<Group>()
  let pinned: Group | undefined
  let isPending = false
  let cellCount = 1
  let rowsInView = [0, -1]
  let staleFrom = Infinity
  let destroyed = false

  if (options.injectStyles !== false)
    injectStyles(container, STYLE_ID, textLayerCss)
  const layer = doc.createElement("div")
  layer.className = "fl-layer"
  // Safari's Find doesn't scroll to a match in text it can't select.
  if (isWebKit) layer.style.webkitUserSelect = "text"
  if (options.ariaHidden) layer.ariaHidden = "true"
  if (fixed) {
    layer.style.lineHeight = rowHeight + "px"
    layer.style.setProperty("--fl-row", rowHeight + "px")
  }
  if (typeof cellPadding === "number")
    layer.style.setProperty("--fl-pad", cellPadding + "px")
  container.append(layer)
  const unprotect =
    options.injectStyles !== false ? protectHidden(layer) : undefined

  const rowSize = (i: number) =>
    fixed ? rowHeight : (options.getRowSize!(i) ?? rowHeight)

  // A list can add a row before it knows where the row starts.
  function rowStart(i: number) {
    if (fixed) return i * rowHeight
    let first = i
    let top = options.getRowStart!(i)
    while (first && !(top > 0)) top = options.getRowStart!(--first)
    top ||= 0
    while (first < i) top += rowSize(first++)
    return top
  }

  function lastIndex(n: number, isBefore: (index: number) => boolean) {
    let lo = 0
    let hi = n - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (isBefore(mid)) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  const groupIndexOf = (row: number) =>
    lastIndex(groups.length, (k) => groups[k].first <= row)

  const rowAt = (y: number) =>
    fixed
      ? Math.max(0, Math.min(count - 1, Math.floor(y / rowHeight)))
      : lastIndex(count, (i) => rowStart(i) <= y)

  function rowElement(i: number) {
    const g = groups[groupIndexOf(i)]
    return g?.el.children[i - g.first] as HTMLElement | undefined
  }

  function readRow(i: number): string[] {
    const text = getText(i)
    if (typeof text === "string")
      return [searchable?.[0] === false ? "" : cleanCell(text)]
    checkText(text, i)
    if ("nodeType" in text)
      throw new Error(
        "find-layer: getText can only return a node with the wrap option",
      )
    return text
      .filter((_, c) => searchable?.[c] !== false)
      .map((cell) => cleanCell(cell ?? ""))
  }

  function fillRow(row: HTMLElement, cells: string[]) {
    if (cells.length === 1 && !searchable) return row.replaceChildren(cells[0])
    row.replaceChildren(
      ...cells.map((text, k) => {
        const cell = doc.createElement(CELL)
        // The tab keeps Find from matching across two cells of a hidden row.
        cell.append(k < cells.length - 1 ? text + "\t" : text)
        const c = searchable ? keptColumn(k) : k
        if (searchable) cell.style.gridColumn = c + 1 + ""
        if (typeof cellPadding !== "number")
          cell.style.paddingInlineStart = (cellPadding[c] ?? 0) + "px"
        return cell
      }),
    )
    if (cellCount < cells.length) {
      cellCount = cells.length
      setTracks()
    }
  }

  function keptColumn(k: number) {
    let c = -1
    while (k >= 0) if (searchable![++c] !== false) k--
    return c
  }

  function makeRows(first: number, n: number) {
    const fragment = doc.createDocumentFragment()
    for (let i = first; i < first + n; i++) {
      const row = doc.createElement(ROW)
      fillRow(row, readRow(i))
      fragment.append(row)
    }
    return fragment
  }

  function setHidden(g: Group, isHidden: boolean) {
    if (isHidden) {
      g.el.setAttribute(
        hidden,
        reaches ? "until-found" : hidden === "hidden" ? "" : "true",
      )
      shown.delete(g)
    } else {
      g.el.removeAttribute(hidden)
      shown.add(g)
    }
  }

  function addGroups(first: number, n: number, at: number) {
    const added: Group[] = []
    const fragment = doc.createDocumentFragment()
    for (let i = first; i < first + n; i += groupSize) {
      const g = {
        el: doc.createElement("div"),
        first: i,
        count: Math.min(groupSize, first + n - i),
      }
      g.el.className = "fl-group"
      setHidden(g, true)
      g.el.append(makeRows(i, g.count))
      fragment.append(g.el)
      added.push(g)
    }
    layer.insertBefore(fragment, groups[at]?.el ?? null)
    groups = groups.slice(0, at).concat(added, groups.slice(at))
  }

  function build() {
    layer.replaceChildren()
    groups = []
    shown.clear()
    pinned = undefined
    isPending = false
    addGroups(0, count, 0)
    setTracks()
    staleFrom = 0
  }

  function setTracks() {
    layer.style.setProperty(
      "--fl-columns",
      typeof columns === "string"
        ? columns
        : columns
          ? columns
              .slice(1)
              .map((x, c) => x - (columns as number[])[c] + "px ")
              .join("") + "minmax(0,1fr)"
          : `repeat(${searchable?.length ?? cellCount},minmax(0,1fr))`,
    )
  }

  function place(g: Group) {
    const top = rowStart(g.first)
    const last = g.first + g.count - 1
    g.el.style.top = top + "px"
    g.el.style.height = rowStart(last) + rowSize(last) - top + "px"
    if (!fixed && shown.has(g))
      Array.from(g.el.children, (row, j) => {
        ;(row as HTMLElement).style.height = rowSize(g.first + j) + "px"
      })
  }

  function flush() {
    for (; staleFrom < groups.length; staleFrom++) place(groups[staleFrom])
    staleFrom = Infinity
  }

  // The part of the list in view, in the list's own pixels.
  function view() {
    const { top, height } = layer.getBoundingClientRect()
    const scale = height / layer.offsetHeight || 1
    const box = scroller?.getBoundingClientRect()
    return [box?.top ?? 0, box?.bottom ?? win.innerHeight].map(
      (y) => (y - top) / scale,
    )
  }

  const selectionIn = (g: Group) => {
    const range = selected()
    return (
      !!range &&
      (g.el.contains(range.startContainer) || g.el.contains(range.endContainer))
    )
  }

  function show(g: Group) {
    if (shown.has(g)) return
    setHidden(g, false)
    if (!fixed) place(g)
  }

  function sync() {
    if (destroyed) return
    flush()
    if (!groups.length) return
    const [top, bottom] = view()
    const a = Math.max(0, rowAt(top) - overscan)
    const b = Math.min(count - 1, rowAt(bottom) + overscan)
    rowsInView = [a, b]
    const from = groupIndexOf(a)
    const inWindow = new Set(groups.slice(from, groupIndexOf(b) + 1))
    if (pinned && inWindow.has(pinned)) pinned = undefined
    for (const g of inWindow) show(g)
    const focused = (layer.getRootNode() as Document).activeElement
    for (const g of shown) {
      if (inWindow.has(g) || g === pinned || g.el === focused || selectionIn(g))
        continue
      setHidden(g, true)
      // Rows added to a block stay in it until it's hidden, so Find keeps its match.
      if (g.count > groupSize * 2) {
        const k = groups.indexOf(g)
        addGroups(g.first, g.count, k + 1)
        groups.splice(k, 1)
        g.el.remove()
        staleFrom = k
        flush()
      }
    }
  }

  function changed(from: number) {
    layer.style.height =
      (count ? rowStart(count - 1) + rowSize(count - 1) : 0) + "px"
    // Drawn rows move right away, and the other blocks wait for a microtask.
    for (const g of shown) place(g)
    if (staleFrom === Infinity) queueMicrotask(sync)
    staleFrom = Math.min(staleFrom, from)
  }

  function shift(from: number, delta: number) {
    count += delta
    for (let k = from; k < groups.length; k++) groups[k].first += delta
  }

  function insert(index: number, n = 1) {
    if (n <= 0) return
    index = Math.max(0, Math.min(index, count))
    const k = groupIndexOf(index)
    const g = groups[k]
    const isEnd = index === count
    const room = !g ? 0 : isEnd ? Math.max(0, groupSize - g.count) : n
    const grown =
      !isEnd && index === g.first && n >= groupSize ? 0 : Math.min(n, room)
    if (grown)
      g.el.insertBefore(
        makeRows(index, grown),
        g.el.children[index - g.first] ?? null,
      )
    if (grown < n) addGroups(index + grown, n - grown, isEnd && g ? k + 1 : k)
    if (grown) g.count += grown
    const added = grown < n ? Math.ceil((n - grown) / groupSize) : 0
    shift(isEnd ? groups.length : k + added + (grown ? 1 : 0), n)
    if (isEnd) count = index + n
    changed(k)
    if (g && shown.has(g)) sync()
  }

  function remove(index: number, n = 1) {
    index = Math.max(0, index)
    n = Math.min(n, count - index)
    if (n <= 0) return
    const first = groupIndexOf(index)
    let k = first
    let left = n
    while (left > 0) {
      const g = groups[k]
      const from = Math.max(0, index - g.first)
      const removed = Math.min(left, g.count - from)
      left -= removed
      if (removed === g.count) {
        g.el.remove()
        shown.delete(g)
        if (pinned === g) pinned = undefined
        groups.splice(k, 1)
        continue
      }
      const range = doc.createRange()
      range.setStart(g.el, from)
      range.setEnd(g.el, from + removed)
      range.deleteContents()
      g.count -= removed
      if (!from) g.first = index
      k++
    }
    shift(k, -n)
    changed(first)
  }

  function update(i: number) {
    const row = rowElement(i)
    if (!row || i >= count) return
    const next = readRow(i)
    const held = cellsIn(row)
    if (held.length !== next.length) return fillRow(row, next)
    held.forEach((node, c) => {
      const old = textOf(node)
      if (old === next[c]) return
      // Only the changed middle is replaced, so a match elsewhere in the cell
      // keeps its range.
      const [p, s] = commonEnds(old, next[c])
      node.replaceData(
        p,
        old.length - p - s,
        next[c].slice(p, next[c].length - s),
      )
    })
  }

  function groupOf(node: Node | null | undefined) {
    const el = (
      node?.nodeType === 1 ? (node as Element) : node?.parentElement
    )?.closest(".fl-group")
    return el ? groups.find((g) => g.el === el) : undefined
  }

  function rowOf(node: Node, offset = 0): number | undefined {
    const g = groupOf(node)
    if (!g) return
    if (node === g.el) return g.first + Math.min(offset, g.count - 1)
    let row = node
    while (row.parentNode !== g.el) row = row.parentNode!
    return g.first + Array.prototype.indexOf.call(g.el.children, row)
  }

  // WebKit moves both ends of a selection in a shadow root to its host.
  function selected(): AbstractRange | undefined {
    const sel = doc.getSelection()
    if (!sel?.rangeCount) return
    const root = layer.getRootNode()
    return (
      (root !== doc &&
        sel.getComposedRanges?.({ shadowRoots: [root as ShadowRoot] })[0]) ||
      sel.getRangeAt(0)
    )
  }

  function rowOfSelection() {
    const range = selected()
    return range && rowOf(range.startContainer, range.startOffset)
  }

  function scrollToMatch() {
    const row = rowOfSelection()
    if (destroyed || row === undefined || selected()!.collapsed) return
    isPending = false
    const [top, bottom] = view()
    if (rowStart(row) >= top && rowStart(row) + rowSize(row) <= bottom) return
    const reveal = (block: ScrollLogicalPosition) =>
      rowElement(row)?.scrollIntoView({ block, behavior: "instant" })
    if (!options.scrollToRow) return reveal("center")
    options.scrollToRow(row)
    // The app scrolls its list, but Safari leaves the page around it where it was.
    if (isWebKit) win.requestAnimationFrame(() => reveal("nearest"))
  }

  function onBeforeMatch(event: Event) {
    const g = groupOf(event.target as Element)
    if (!g) return
    pinned = g
    show(g)
    isPending = isWebKit
    onReveal?.({
      row: rowOfSelection(),
      groupStart: g.first,
      groupCount: g.count,
    })
    win.requestAnimationFrame(scrollToMatch)
  }

  function onSelectionChange() {
    if (isPending) scrollToMatch()
  }

  function onCopy(event: ClipboardEvent) {
    const range = selected()
    if (event.defaultPrevented || !range || range.collapsed) return
    const from = groupOf(range.startContainer)
    const to = groupOf(range.endContainer)
    if (!from || !to) return
    event.clipboardData!.setData(
      "text/plain",
      groups
        .slice(groups.indexOf(from), groups.indexOf(to) + 1)
        .map((g) => textIn(g.el, range))
        .join("\n")
        .replaceAll("\u00a0", " "),
    )
    event.preventDefault()
  }

  // Keys can arrive faster than the scroll events that draw the next rows.
  function onKeyDown({ shiftKey, key }: KeyboardEvent) {
    if (!shiftKey || !key.startsWith("Arrow")) return
    const { focusNode, focusOffset } =
      (layer.getRootNode() as Document).getSelection?.() ?? doc.getSelection()!
    const row = focusNode && rowOf(focusNode, focusOffset)
    if (row == null) return
    for (const i of [row - 1, row + 1]) {
      const near = rowElement(Math.max(0, Math.min(count - 1, i)))
      if (near) show(groupOf(near)!)
    }
  }

  function select(index: number, c: number, start: number, end: number) {
    const row = rowElement(index)
    const cell =
      row &&
      cellsIn(row)[
        searchable
          ? c - searchable.slice(0, c).filter((x) => x === false).length
          : c
      ]
    if (!cell || searchable?.[c] === false) return
    pinned = groupOf(cell)!
    show(pinned)
    const range = doc.createRange()
    range.setStart(cell, Math.min(textOf(cell).length, start))
    range.setEnd(cell, Math.min(textOf(cell).length, end))
    const sel = doc.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
    return range
  }

  function focusRow(index: number) {
    const row = rowElement(index)
    if (!row) return
    const range = selected()
    pinned = groupOf(row)!
    show(pinned)
    // Blink searches from the selection, and ignores aria-hidden around focus.
    if (options.ariaHidden && win.navigator.vendor === "Google Inc.") return
    pinned.el.tabIndex = -1
    pinned.el.focus({ preventScroll: true })
    if (!range) return
    let { startContainer: node, startOffset: at } = range
    let { endContainer: end, endOffset: to } = range
    // Safari skips a match equal to the selection, and only counts right from the tab before it.
    if (isWebKit) {
      const texts = doc.createTreeWalker(pinned.el, 4)
      texts.currentNode = node
      let tab = texts.previousNode() as Text | null
      while (tab && !tab.data.endsWith("\t"))
        tab = texts.previousNode() as Text | null
      if (tab) {
        node = tab
        at = tab.length
      }
      end = node
      to = at
      at = Math.max(0, at - 1)
    }
    doc.getSelection()!.setBaseAndExtent(node, at, end, to)
  }

  build()
  changed(0)
  const observer = new win.ResizeObserver(sync)
  observer.observe(scroller ?? container)
  const target: EventTarget = scroller ?? win
  target.addEventListener("scroll", sync, { passive: true })
  layer.addEventListener("beforematch", onBeforeMatch)
  doc.addEventListener("selectionchange", onSelectionChange)
  win.addEventListener("copy", onCopy)
  doc.addEventListener("keydown", onKeyDown)
  const host = {
    container,
    scrollElement,
    layer,
    blocks: () => groups.map((g) => g.el),
    rowAt,
    cellsOf: (i: number) => {
      const row = rowElement(i)
      return (
        row &&
        cellsIn(row).map((node) => ({
          node,
          start: 0,
          end: textOf(node).length,
        }))
      )
    },
    rowOf,
    sync,
  }
  const removeSelection = (options.selectable || warnOnDragInDev)?.(
    host as unknown as SelectionHost,
  )
  const removeTouch =
    options.selectable !== false && win.navigator.vendor === "Google Inc."
      ? touchSelection(host as unknown as SelectionHost)
      : undefined
  sync()
  const rows: LayerRows = {
    inView: () => rowsInView,
    heldText: (i) =>
      cellsIn(rowElement(i)!)
        .map((cell) => cell.data)
        .join("")
        .trimEnd(),
    latestText: (i) => readRow(i).join("\t").trimEnd(),
  }
  const stopWatching = watchInDev?.(layer, scroller ?? container, rows, false)

  return {
    get element() {
      flush()
      return layer
    },
    reachesHiddenRows: reaches || hidden !== "hidden",
    get count() {
      return count
    },
    sync,
    measure() {
      changed(0)
      sync()
    },
    update,
    insert,
    remove,
    setCount(next) {
      if (next > count) insert(count, next - count)
      else remove(next, count - next)
    },
    reset(next = count) {
      count = next
      build()
      changed(0)
      sync()
    },
    rowOf,
    rowOfSelection,
    select,
    focusRow,
    setColumns(next) {
      columns = next
      setTracks()
    },
    rows,
    stats: () => ({
      groups: groups.length,
      shownGroups: shown.size,
      splitRows: 0,
      nodes: layer.querySelectorAll("*").length,
    }),
    destroy() {
      destroyed = true
      stopWatching?.()
      removeSelection?.()
      removeTouch?.()
      observer.disconnect()
      target.removeEventListener("scroll", sync)
      doc.removeEventListener("selectionchange", onSelectionChange)
      win.removeEventListener("copy", onCopy)
      doc.removeEventListener("keydown", onKeyDown)
      layer.remove()
      unprotect?.()
    },
  }
}
