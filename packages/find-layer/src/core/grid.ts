import { extendSelection } from "./extend-selection"
import { addFonts, MAX_STEP_EMS, stepsOf, WIDE_EMS } from "./grid-fonts"
import {
  breakAt,
  GRID_TEXT,
  MAX_APP_TEXT_CELLS,
  MAX_GRID_CELLS,
  MISSING_CELL,
  missingCells,
  NEWLINE,
} from "./grid-format"
import { partOf, replaceSeparators } from "./selected-text"
import type { CellSpan, Group } from "./text-layer"

export interface GridHost {
  win: Window & typeof globalThis
  layer: HTMLElement
  fontSample: HTMLElement
  scroller: HTMLElement | undefined
  resizeObserver: ResizeObserver | undefined
  keepsDrawn: boolean
  isAppText: boolean
  hasOwnCopy: boolean
  shown: Set<Group>
  isOn(): boolean
  hasNoSelection(): boolean
  rowsInView(): number[]
  cellsIn(g: Group, row: number): CellSpan[] | undefined
  cellsOf(row: number): CellSpan[] | undefined
  rowOf(node: Node, offset: number): number | undefined
  selectedRange(selection: Selection): AbstractRange
  syncSelected(): void
}

export type Grid = ReturnType<typeof gridFormat>

// Chromium drops glyphs wider than this in device pixels.
const MAX_GLYPH = 32000
const SELECTED = "fl-selected"

const now = () => performance.now()

const isSame = (a: StaticRangeInit, b: StaticRangeInit) =>
  a.startContainer === b.startContainer &&
  a.startOffset === b.startOffset &&
  a.endOffset === b.endOffset

const hasGridStyle = (style: CSSStyleDeclaration) =>
  style.direction !== "rtl" &&
  /^(start|left|)$/.test(style.textAlign) &&
  !parseFloat(style.letterSpacing)

function textNodes(el: HTMLElement): Text[] {
  const out: Text[] = []
  for (let n = el.firstChild; n; n = n.nextSibling)
    if (n.nodeType === 3) out.push(n as Text)
  return out
}

function gridBreaks(g: Group) {
  const breaks: {
    node: Text
    data: string
    offset: number
    isRow: boolean
  }[] = []
  for (const node of textNodes(g.body)) {
    const { data } = node
    for (let k = 0; k < data.length; k++) {
      const c = breakAt(true, data, k)
      if (c) breaks.push({ node, data, offset: k, isRow: c === NEWLINE })
    }
  }
  return breaks
}

function leaveGrid(g: Group) {
  if (!g.isGrid) return
  const breaks = gridBreaks(g)
  for (let k = breaks.length - 1; k >= 0; k--) {
    const { node, data, offset, isRow } = breaks[k]
    const isGone = !k || data[offset + 1] === MISSING_CELL
    const text = isGone ? "" : isRow ? "\n" : "\t"
    const length = data.indexOf(GRID_TEXT, offset) + 1 - offset
    // Inserting first keeps a range that starts after the separator in place.
    node.insertData(offset, text)
    node.deleteData(offset + text.length, length)
  }
  g.isGrid = false
  g.el.classList.remove("fl-grid")
  delete g.el.dataset.read
  g.body.parentElement!.ariaHidden = null
  return true
}

// Chromium 145 and later search a block fastest when its rows stay one run of
// text, so a font moves each cell to its column instead of an element.
export function gridFormat(host: GridHost) {
  const { win, layer, fontSample, shown, keepsDrawn } = host
  const doc = win.document
  const wideSample = doc.createElement("flfont")
  const maxCells = host.isAppText ? MAX_APP_TEXT_CELLS : MAX_GRID_CELLS
  const tryMove = extendSelection(host)
  let hasRoom = true
  let gridStyle: string[][] = []
  let slowEditAt = -Infinity
  let painted: StaticRange[] = []

  const canStyle = (style: CSSStyleDeclaration) =>
    hasRoom && hasGridStyle(style)

  // A glyph too wide for its line wraps each cell into the next CSS column.
  function placeSteps(style: CSSStyleDeclaration, edges: number[]) {
    if (!wideSample.isConnected) fontSample.append(wideSample)
    addFonts(doc)
    const wide = parseFloat(win.getComputedStyle(wideSample).width)
    if (!(wide >= 0)) return true
    const { devicePixelRatio } = win
    const unit = 64 * devicePixelRatio
    const size = Math.round((wide / WIDE_EMS) * unit) / unit
    const back = Math.ceil(Math.max(0, ...edges.map((x, c) => c - x)))
    // Chromium can cut an advance down to a whole device pixel.
    const nudge = 0.3 / devicePixelRatio
    const widths = edges.slice(0, maxCells).map((x, c) => x - c + back + nudge)
    const widest = Math.max(...widths)
    if (
      size < 0.8 * parseFloat(style.fontSize) ||
      widest > Math.min(MAX_STEP_EMS * size, MAX_GLYPH / devicePixelRatio)
    )
      hasRoom = false
    if (!canStyle(style)) return false
    if (host.isAppText)
      for (let c = widths.length; c < MAX_GRID_CELLS; c++)
        widths[c] = 2 ** (c - maxCells) / 2 + nudge
    const own = style.fontVariationSettings
    const steps = stepsOf(widths.map((width) => width / size))
    const next = [
      ["--fl-font", "fl-step," + style.fontFamily],
      ["--fl-steps", (own === "normal" ? steps : [own, ...steps]).join()],
      ["--fl-back", wide + back + "px"],
    ]
    if (next.join() !== gridStyle.join()) {
      gridStyle = next
      for (const g of shown) styleBlock(g)
    }
    return true
  }

  // Setting these on the layer would restyle every block.
  function styleBlock(g: Group) {
    if (!g.isGrid || g.gridStyle === gridStyle) return
    g.gridStyle = gridStyle
    for (const [name, value] of [
      ...gridStyle,
      ["--fl-n", g.cells > 1 ? g.cells + "" : "auto"],
    ])
      g.el.style.setProperty(name, value)
  }

  // Screen readers get the plain text of a block that Find keeps uncut.
  function read(g: Group) {
    if (keepsDrawn || !g.isGrid) return
    g.el.dataset.read = replaceSeparators(g.body.textContent!).slice(1)
    g.body.parentElement!.ariaHidden = "true"
  }

  function addMissingCells(g: Group, cells: number) {
    const more = missingCells(g.cells, cells)
    ;(g.body.lastChild as Text).appendData(more)
    const breaks = gridBreaks(g).filter(({ isRow }) => isRow)
    for (let k = breaks.length - 1; k > 0; k--) {
      const { node, offset } = breaks[k]
      node.insertData(offset, more)
    }
    g.cells = cells
    g.gridStyle = undefined
    if (shown.has(g)) styleBlock(g)
  }

  // Chromium calls a selection that ends in a shadow root collapsed outside it.
  function isSelected(inner: Node | null | undefined) {
    let node = host.hasNoSelection() ? null : inner
    while (node) {
      const root = node.getRootNode() as Document & { host?: Element }
      const sel = root.getSelection?.()
      if (sel?.containsNode(node, true) && (node !== inner || !sel.isCollapsed))
        return true
      node = root.host
    }
  }

  // Chromium checks every open Find match on each text edit, even off the page.
  function areEditsSlow(edits = 20) {
    if (now() - slowEditAt < 500) return true
    const text = doc.createTextNode("")
    for (let tries = 0; tries < 3; tries++) {
      const t = now()
      for (let i = 0; i < edits && now() - t <= 0.5; i++) text.deleteData(0, 0)
      if (now() - t <= 0.5) return false
    }
    slowEditAt = now()
    return true
  }

  // In a selected grid block, Shift with an arrow key would move by cell.
  function leaveIfNeeded(g: Group, isRead = !keepsDrawn && !shown.has(g)) {
    if (!g.isGrid) return
    if (
      !host.isOn() ||
      (isRead
        ? !areEditsSlow(100)
        : [g.el.previousSibling, g.el, g.el.nextSibling].some(isSelected) &&
          !areEditsSlow())
    )
      return leaveGrid(g)
  }

  function onSelect() {
    if ([...shown].filter((g) => leaveIfNeeded(g, !keepsDrawn)).length)
      host.syncSelected()
    else paintSelection()
  }

  const selectedBlocks = () =>
    [...shown].filter((g) => g.isGrid && isSelected(g.el))

  // Chromium marks every highlighted range again on each change.
  function paintSelection() {
    if (!hasRoom) return
    const selected = selectedBlocks()
    if (!selected.length && !painted.length) return
    const { highlights } = win.CSS
    let highlight = highlights.get(SELECTED)
    if (!highlight) highlights.set(SELECTED, (highlight = new win.Highlight()))
    const cells = selected.flatMap(selectedCells)
    if (
      cells.length === painted.length &&
      cells.every((cell, k) => isSame(cell, painted[k]))
    )
      return
    unpaint()
    painted = cells.map((cell) => new win.StaticRange(cell))
    for (const range of painted) highlight.add(range)
    const { color } = win.getComputedStyle(fontSample)
    const own = win.getComputedStyle(fontSample, "::selection")
    const isPlain =
      own.color === color && own.backgroundColor === "rgba(0, 0, 0, 0)"
    for (const { el } of selected) {
      el.style.setProperty("--fl-selected", isPlain ? "" : own.backgroundColor)
      el.style.setProperty("--fl-selected-text", isPlain ? "" : own.color)
    }
  }

  function unpaint() {
    for (const range of painted) win.CSS.highlights.get(SELECTED)?.delete(range)
  }

  function selectedCells(g: Group) {
    const range = partOf(g.el, host.selectedRange(doc.getSelection()!))
    const { startContainer, startOffset, endContainer, endOffset } = range
    const out: StaticRangeInit[] = []
    const [a, b] = host.rowsInView()
    const last = Math.min(b, g.first + g.count - 1)
    for (let i = Math.max(a, g.first); i <= last; i++)
      for (const { node, start, end } of host.cellsIn(g, i - g.first) ?? []) {
        const from =
          node === startContainer ? Math.max(start, startOffset) : start
        const to = node === endContainer ? Math.min(end, endOffset) : end
        if (from < to && range.intersectsNode(node))
          out.push({
            startContainer: node,
            startOffset: from,
            endContainer: node,
            endOffset: to,
          })
      }
    return out
  }

  function leaveAll(blocks: Group[]) {
    if (blocks.filter(leaveGrid).length) host.syncSelected()
  }

  function extend(event: KeyboardEvent, selection: Selection, g: Group) {
    if (!tryMove(event, selection)) leaveAll(shown.has(g) ? [g] : [g, ...shown])
  }

  function onDragStart({ dataTransfer }: DragEvent) {
    if (!dataTransfer || !selectedBlocks().length) return
    for (const type of ["text/plain", "text/html"]) {
      const text = dataTransfer.getData(type)
      if (text) dataTransfer.setData(type, replaceSeparators(text))
    }
  }

  function leaveBlocksBrowserCopies() {
    onSelect()
    const selected = host.hasOwnCopy ? [] : selectedBlocks()
    if (!selected.length) return
    const { startContainer, endContainer } = host.selectedRange(
      doc.getSelection()!,
    )
    if (!layer.contains(startContainer) || !layer.contains(endContainer))
      leaveAll(selected)
  }

  return {
    listen() {
      doc.addEventListener("copy", leaveBlocksBrowserCopies, true)
      doc.addEventListener("dragstart", onDragStart, true)
      host.resizeObserver?.observe(wideSample)
    },
    canStyle,
    placeSteps,
    styleBlock,
    font: () => gridStyle[1]?.[1],
    read,
    leave: leaveGrid,
    addMissingCells,
    isSelected,
    leaveIfNeeded,
    onSelect,
    paintSelection,
    isPainted: () => painted.length > 0,
    selectedBlocks,
    extend,
    destroy() {
      unpaint()
      doc.removeEventListener("copy", leaveBlocksBrowserCopies, true)
      doc.removeEventListener("dragstart", onDragStart, true)
    },
  }
}
