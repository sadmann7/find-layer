import { supportsUntilFound } from "./support"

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
  /** The text of a row: one string, or one string per cell. */
  getText: (index: number) => RowText
  /** Every row's height in pixels, when rows share one height. */
  rowHeight?: number
  /** Where a row starts, in pixels from the container's top, for rows of different heights. */
  getRowStart?: (index: number) => number
  /** A row's height in pixels, for rows of different heights. */
  getRowSize?: (index: number) => number
  /** Where cells sit: a CSS `grid-template-columns` value, or each cell's left edge in pixels. */
  columns?: string | readonly number[]
  /** Space between a cell's left edge and its text, in pixels: one number, or one per cell. */
  cellPadding?: number | readonly number[]
  /** Rows per hidden group. */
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
  /** Lets people select and copy the layer's text. Pass `mouseSelection` from `find-layer/mouse-selection`. */
  selectable?: (host: SelectionHost) => () => void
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

/** What a layer hands `mouseSelection`. It's internal and can change in any release. */
export interface SelectionHost {
  container: HTMLElement
  scrollElement: HTMLElement | Window
  layer: HTMLElement
  rowAt(y: number): number
  cellsOf(row: number): CellSpan[] | undefined
  rowOf(node: Node, offset: number): number | undefined
  sync(): void
  onStart(): void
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
  /** Rebuilds every row, after a sort or filter. Loses the find bar's place, as on any page. */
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
  stats(): TextLayerStats
  destroy(): void
}

interface Group {
  el: HTMLElement
  first: number
  count: number
  splitFrom: number
  splitRows: number
  hasStruts: boolean
  holdsFind: boolean
  lastShown: number
  measured: boolean
  hasLightTabs: boolean
}

interface Spacer extends HTMLElement {
  _cell: number
  _width: number
}

interface Pos {
  node: Text
  offset: number
}

const TAB = 9
const NEWLINE = 10
const LIGHT_TAB = 11
const LIGHT = "fl-light"
const LIGHT_MIN_ROWS = 20000
// Built by scripts/blank-font.ts: every character is one empty glyph, so
// laying out text in it needs no shaping and no fallback fonts.
const BLANK_FONT =
  "AAEAAAAKAIAAAwAgT1MvMnFIcjcAAACsAAAAYGNtYXAALrs+AAABDAAAAIxnbHlmAAAAAAAAAZgAAAAEaGVhZFJX17IAAAGcAAAANmhoZWEDIgEwAAAB1AAAACRobXR4A+gAAAAAAfgAAAAMbG9jYQAAAAAAAAIEAAAACG1heHAABAABAAACDAAAACBuYW1lAY0SAAAAAiwAAABEcG9zdAADAAEAAAJwAAAAIAAEAfQBkAAFAAACigJYAAAASwKKAlgAAAFeADIA+gAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAABmbGF5AEAAIP//AyD/OAAAAyAAyAAAAAEAAAAAAfQCvAAAACAAAQAAAAIAAwABAAAAFAADAAoAAAA0AAQAIAAAAAQABAABAAAAIP//AAAAIP///+EAAQAAAAAADQAAAAAAWAAAAAAAAAAGAAAAAAAAAAoAAAABAAAACwAAAAsAAAACAAAADAAAAIQAAAABAAAAhQAAAIUAAAACAAAAhgAA1/8AAAABAADgAAAQ//8AAAABAAAAAAABAAAAAQAA80GWzV8PPPUAAwPoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAACAAAAAAAAAAEAAAMg/zgAAAH0AAAAAAAAAAEAAAAAAAAAAAAAAAAAAAADAfQAAAH0AAAAAAAAAAAAAAAAAAAAAQAAAAMAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAQANgADAAEECQABAA4AAAADAAEECQACAA4AAAADAAEECQAEAA4AAAADAAEECQAGAA4AAABmAGwAYgBsAGEAbgBrAAMAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAA="
const blankFonts = new WeakSet<Document>()
const SPACER = "fl-sp"
const STRUT = "fl-st"
const STYLE_ID = "find-layer-styles"
const STEP_SETTLE_MS = 1000
const ROWS_PER_PARENT = 100
const sheets = new WeakMap<Document, CSSStyleSheet>()

// The layer sits above the rows so their backgrounds never cover the text.
// Groups skip style containment: with it, Firefox 162 doesn't lay out a group's
// text after hidden="until-found" is removed until something inside changes.
export const textLayerCss = `
.fl-layer{position:absolute;top:0;left:0;right:0;z-index:1;contain:strict;pointer-events:none}
.fl-group{position:absolute;left:var(--fl-left,0);right:calc(-1*var(--fl-left,0px));contain:size layout paint;white-space:pre;tab-size:0;-moz-tab-size:0}
.fl-flow>.fl-group:not(.fl-ruler){position:relative;box-sizing:border-box}
.fl-flow>.fl-group[hidden]{display:block!important}
.fl-group[aria-hidden=true]:not(.fl-ruler){color:transparent;content-visibility:auto}
.fl-layer [hidden]>.fl-group{position:static;text-wrap:nowrap}
.fl-group[hidden]{-webkit-text-size-adjust:100%;text-size-adjust:100%}
.fl-group.fl-light{font-family:fl-blank}
.fl-sp{display:inline}
.fl-st{display:inline-block;width:0;vertical-align:middle}
.fl-ruler{display:grid!important;visibility:hidden;height:0;top:0;left:0;right:0}
.fl-group:focus{outline:none}
`

function injectStyles(container: HTMLElement) {
  const doc = container.ownerDocument
  const win = doc.defaultView
  const root = container.getRootNode()
  const shadow =
    win?.ShadowRoot && root instanceof win.ShadowRoot ? root : undefined
  if ((shadow ?? doc).getElementById(STYLE_ID)) return
  if (
    shadow &&
    win &&
    "adoptedStyleSheets" in shadow &&
    typeof win.CSSStyleSheet?.prototype.replaceSync === "function"
  ) {
    try {
      // A constructed sheet can only be adopted in its own document.
      let sheet = sheets.get(doc)
      if (!sheet) {
        sheet = new win.CSSStyleSheet()
        sheet.replaceSync(textLayerCss)
        sheets.set(doc, sheet)
      }
      if (!shadow.adoptedStyleSheets.includes(sheet)) {
        shadow.adoptedStyleSheets = [...shadow.adoptedStyleSheets, sheet]
      }
      return
    } catch {
      // Some implementations expose the API but reject adoption.
    }
  }
  const style = doc.createElement("style")
  style.id = STYLE_ID
  style.textContent = textLayerCss
  const parent = shadow ?? doc.head
  parent.append(style)
}

function cleanCell(text: string): string {
  if (
    text.indexOf("\t") < 0 &&
    text.indexOf("\n") < 0 &&
    text.indexOf("\r") < 0
  )
    return text
  return text.replace(/[\t\n\r]/g, " ")
}

function lineOf(text: RowText): string {
  if (typeof text === "string") return cleanCell(text)
  let line = ""
  for (let c = 0; c < text.length; c++)
    line += (c ? "\t" : "") + cleanCell(text[c])
  return line
}

function cellsOf(text: RowText): string[] {
  return typeof text === "string" ? [cleanCell(text)] : text.map(cleanCell)
}

const UNCLEAN = /[\t\n\r\v]/

// A row of a block that was never drawn, with U+000B in place of each tab.
function lightLineOf(text: RowText): string {
  const cells = typeof text === "string" ? [text] : text
  let line = ""
  for (let c = 0; c < cells.length; c++) {
    const cell = cells[c]
    line +=
      (c ? "\v" : "") +
      (UNCLEAN.test(cell) ? cell.replace(/[\t\n\r\v]/g, " ") : cell)
  }
  return line
}

// A font made from bytes needs no request and no font-src permission.
function addBlankFont(doc: Document, win: Window & typeof globalThis): boolean {
  if (blankFonts.has(doc)) return true
  try {
    const bytes = Uint8Array.from(win.atob(BLANK_FONT), (c) => c.charCodeAt(0))
    doc.fonts.add(new win.FontFace("fl-blank", bytes))
    doc.fonts.add(new win.FontFace("fl-tab", bytes, { unicodeRange: "U+B" }))
  } catch {
    return false
  }
  blankFonts.add(doc)
  return true
}

const isElement = (node: Node | null, className: string): node is HTMLElement =>
  !!node &&
  node.nodeType === 1 &&
  (node as Element).classList.contains(className)

const now = () => performance.now()

function textNodes(el: HTMLElement): Text[] {
  const out: Text[] = []
  for (let n = el.firstChild; n; n = n.nextSibling)
    if (n.nodeType === 3) out.push(n as Text)
  return out
}

function selectBreakBefore(el: HTMLElement, range: Range) {
  const texts = textNodes(el)
  let ti = texts.indexOf(range.startContainer as Text)
  let offset = range.startOffset
  for (; ti >= 0; ti--, offset = Infinity) {
    const data = texts[ti].data
    for (let i = Math.min(offset, data.length) - 1; i >= 0; i--) {
      const c = data.charCodeAt(i)
      if (c === TAB || c === NEWLINE) {
        range.setStart(texts[ti], i)
        range.setEnd(texts[ti], i + 1)
        return
      }
    }
  }
  range.collapse(true)
}

function commonEnds(a: string, b: string): [number, number] {
  let p = 0
  const max = Math.min(a.length, b.length)
  while (p < max && a.charCodeAt(p) === b.charCodeAt(p)) p++
  let s = 0
  while (
    s < max - p &&
    a.charCodeAt(a.length - 1 - s) === b.charCodeAt(b.length - 1 - s)
  )
    s++
  return [p, s]
}

export function createTextLayer(options: TextLayerOptions): TextLayer {
  const {
    container,
    scrollElement,
    getText,
    groupSize: requestedGroupSize = 100,
    overscan = 3,
    cellPadding = 0,
    maxSplitRows = 1500,
    split = "view",
    onReveal,
  } = options
  const groupSize = Math.max(1, Math.floor(requestedGroupSize) || 1)
  const cutAll = split === "all"
  const merge = cutAll ? "never" : (options.merge ?? "lazy")
  const doc = container.ownerDocument
  const win = (doc.defaultView ?? window) as Window & typeof globalThis
  const isWindow =
    scrollElement === win || scrollElement === doc.scrollingElement
  const fixed = options.getRowStart === undefined
  const rowHeight = options.rowHeight ?? 24
  const reaches = supportsUntilFound()
  const isApple = win.navigator.vendor === "Apple Computer, Inc."
  const isWebKit = reaches && isApple
  // iPadOS reports a Mac user agent, so touch points tell iOS Safari apart.
  const isIOS = isWebKit && win.navigator.maxTouchPoints > 0
  let nestGroups = false
  let count = options.count
  let columns = options.columns
  let hiddenAttribute = "hidden"
  let hiddenValue = reaches ? "until-found" : ""
  let groupTemplate: HTMLElement
  let lightTemplate: HTMLElement
  let cellCount = 1
  let allCells = 1
  let kept: number[] | undefined
  let columnEdges: number[] = []
  let groups: Group[] = []
  const shown = new Set<Group>()
  let splitTotal = 0
  let pinned: Group | undefined
  let pendingMatch: Group | undefined
  let findGroups = new WeakSet<Group>()
  let lastRevealAt = -Infinity
  let lastScrollAt = -Infinity
  let mergeQueued = false
  let settleQueued = false
  let completeQueued = false
  const incomplete = new Set<Group>()
  const oversized = new Set<Group>()
  // Only Blink needs idle completion to keep its find highlights. Only Blink
  // has ::search-text, and unlike navigator.userAgentData it's also there on
  // plain-http pages.
  const completeShown =
    !isWebKit && reaches && !!win.CSS?.supports?.("selector(::search-text)")
  // Blink lays out all hidden text before its first search, and every tab
  // costs it a text run. Blocks that were never drawn keep cells apart with
  // U+000B in a blank font instead: like a tab it can't be typed into the
  // find bar and doesn't match a space, and it is shaped with its cell.
  const canBeLight = completeShown && !cutAll
  let slowEditsAt = -Infinity
  let hasSpacing: boolean | undefined
  let destroyed = false

  if (options.injectStyles !== false) injectStyles(container)

  const layer = doc.createElement("div")
  layer.className = "fl-layer"
  let inFlow = fixed && reaches && !isWebKit && Number.isInteger(rowHeight)
  if (inFlow) layer.classList.add("fl-flow")
  if (options.ariaHidden) layer.setAttribute("aria-hidden", "true")
  if (fixed) layer.style.lineHeight = rowHeight + "px"
  const ruler = doc.createElement("div")
  ruler.className = "fl-group fl-ruler"
  ruler.setAttribute("aria-hidden", "true")
  layer.append(ruler)
  container.append(layer)

  const rowStart = (i: number) =>
    fixed ? i * rowHeight : options.getRowStart!(i)
  const rowSize = (i: number) => (fixed ? rowHeight : options.getRowSize!(i))
  let height = 0
  let warned = false

  function totalSize() {
    height = count ? rowStart(count - 1) + rowSize(count - 1) : 0
    return height
  }

  function placeGroup(g: Group) {
    const top = rowStart(g.first)
    const last = g.first + g.count - 1
    if (!inFlow) g.el.style.top = top + "px"
    g.el.style.height =
      (g.count ? rowStart(last) + rowSize(last) - top : 0) + "px"
  }

  function appendGroup(fragment: DocumentFragment, g: Group, offset: number) {
    if (!nestGroups) return fragment.append(g.el)
    if (offset % ROWS_PER_PARENT === 0) {
      const parent = doc.createElement("div")
      parent.setAttribute("hidden", "until-found")
      fragment.append(parent)
    }
    fragment.lastElementChild!.append(g.el)
  }

  function hideParent(parent: HTMLElement) {
    while (parent !== layer) {
      const outer = parent.parentElement!
      if (!parent.firstChild) parent.remove()
      else if (parent.hidden || parent.querySelector(":scope > :not([hidden])"))
        return
      else parent.setAttribute("hidden", "until-found")
      parent = outer
    }
  }

  function hideGroup(g: Group) {
    g.el.setAttribute(hiddenAttribute, hiddenValue)
    drawHidden(g, false)
    if (nestGroups) hideParent(g.el.parentElement!)
    g.holdsFind = false
    shown.delete(g)
    if (pendingMatch === g) pendingMatch = undefined
  }

  // CSS resets often give every [hidden] element display: none.
  function drawHidden(g: Group, isDrawn: boolean) {
    g.el.style.contentVisibility = isDrawn ? "visible" : ""
    g.el.style.setProperty(
      "display",
      isDrawn ? "block" : "",
      isDrawn ? "important" : "",
    )
  }

  // Blink skips beforematch in a block without the attribute, and cutting a
  // row after find lands in it drops the highlight. A block that still has
  // uncut rows is drawn with the attribute on, so find reveals it first.
  function showGroup(g: Group) {
    restore(g)
    if (nestGroups && !shown.has(g)) {
      measureGroup(g)
      for (
        let parent = g.el.parentElement!;
        parent !== layer;
        parent = parent.parentElement!
      )
        parent.removeAttribute("hidden")
    }
    // A nested group is one row and its text is never cut.
    if (completeShown && !nestGroups && needsSplit(g)) {
      drawHidden(g, true)
      if (!g.el.hasAttribute("hidden"))
        g.el.setAttribute("hidden", "until-found")
    } else {
      drawHidden(g, false)
      if (g.el.hasAttribute(hiddenAttribute))
        g.el.removeAttribute(hiddenAttribute)
    }
    shown.add(g)
  }

  // Each edit walks every live range, and the find bar keeps one per match.
  // Putting a block's tabs back takes two edits per tab, so it waits when
  // that would take 8 ms. The probe runs for several steps of a coarse timer.
  function restoreIsSlow(g: Group): boolean {
    const t = now()
    if (t - slowEditsAt < 1000) return true
    const edits = 2 * g.count * (cellCount - 1)
    const limit = Math.max(0.4, 400 / edits)
    for (let i = (limit * edits) / 8; i > 0; i--) {
      ruler.appendChild(doc.createTextNode("")).remove()
      if (now() - t <= limit) continue
      slowEditsAt = t
      return true
    }
    return false
  }

  // Puts tabs back before a block is drawn. Inserting the tab before deleting
  // the separator keeps a range that starts right after it in place. While
  // that is slow the separators stay, drawn with no width by a font put
  // before the list's own, until the block is shown again.
  function restore(g: Group) {
    if (!g.hasLightTabs) return
    const style = g.el.style
    if (restoreIsSlow(g)) {
      if (style.fontFamily) return
      g.el.classList.remove(LIGHT)
      const computed = win.getComputedStyle(g.el)
      // A lone generic monospace family has its own default size.
      style.fontSize = computed.fontSize
      style.fontFamily = "fl-tab," + computed.fontFamily
      g.el.classList.add(LIGHT)
      return
    }
    g.el.classList.remove(LIGHT)
    style.removeProperty("font-family")
    style.removeProperty("font-size")
    for (let node = g.el.firstChild; node; node = node.nextSibling) {
      if (node.nodeType !== 3) continue
      const text = node as Text
      const data = text.data
      for (let k = data.indexOf("\v"); k >= 0; k = data.indexOf("\v", k + 1)) {
        text.insertData(k, "\t")
        text.deleteData(k + 1, 1)
      }
    }
    g.hasLightTabs = false
  }

  // Letter spacing widens a tab more than the separator.
  function isLightNow(rows: number): boolean {
    if (!canBeLight || nestGroups || cellCount < 2 || rows < LIGHT_MIN_ROWS)
      return false
    if (hasSpacing === undefined) {
      const spacing = win.getComputedStyle(layer).letterSpacing
      if (!spacing) return false
      hasSpacing = spacing !== "normal" && spacing !== "0px"
    }
    return !hasSpacing && addBlankFont(doc, win)
  }

  const isTab = (g: Group, c: number) =>
    c === TAB || (g.hasLightTabs && c === LIGHT_TAB)

  const tabOf = (g: Group) => (g.hasLightTabs ? "\v" : "\t")

  function linesOf(first: number, n: number, isLight: boolean): string[] {
    const line = isLight ? lightLineOf : lineOf
    // oxlint-disable-next-line unicorn/no-new-array -- Array.from is slower here.
    const lines = new Array<string>(n)
    for (let j = 0; j < n; j++) lines[j] = line(textOf(first + j))
    return lines
  }

  function makeGroup(first: number, lines: string[], isLight: boolean): Group {
    const template = isLight ? lightTemplate : groupTemplate
    const el = template.cloneNode(false) as HTMLElement
    el.append(lines.join("\n"))
    const g: Group = {
      el,
      first,
      count: lines.length,
      splitFrom: 0,
      splitRows: 0,
      hasStruts: false,
      holdsFind: false,
      lastShown: 0,
      measured: true,
      hasLightTabs: isLight,
    }
    if (!nestGroups) placeGroup(g)
    if (cutAll) cutWhole(g)
    return g
  }

  function build() {
    while (ruler.nextSibling) ruler.nextSibling.remove()
    groups = []
    shown.clear()
    splitTotal = 0
    pinned = undefined
    pendingMatch = undefined
    oversized.clear()
    incomplete.clear()
    const sample = count ? getText(0) : ""
    allCells = typeof sample === "string" ? 1 : sample.length
    kept =
      options.searchable && (allCells > 1 || options.searchable[0] === false)
        ? Array.from({ length: allCells }, (_, c) => c).filter(
            (c) => options.searchable![c] !== false,
          )
        : undefined
    cellCount = kept ? kept.length : allCells
    // Without beforematch, cutting cells after Find scrolls loses its highlight.
    if (
      !reaches &&
      !isApple &&
      fixed &&
      win.CSS?.supports?.("content-visibility", "auto")
    ) {
      const render = count > 0 && cellCount === 1
      hiddenAttribute = render ? "aria-hidden" : "hidden"
      hiddenValue = render ? "true" : ""
    }
    // Wrapping rows need separate boxes. A hidden parent lets the browser skip
    // their layout together.
    nestGroups =
      groupSize === 1 && allCells === 1 && !fixed && !cutAll && reaches
    groupTemplate = doc.createElement("div")
    groupTemplate.className = "fl-group"
    groupTemplate.setAttribute(hiddenAttribute, hiddenValue)
    lightTemplate = groupTemplate.cloneNode(false) as HTMLElement
    lightTemplate.classList.add(LIGHT)
    const fragment = doc.createDocumentFragment()
    const isLight = isLightNow(count)
    for (let first = 0; first < count; first += groupSize) {
      const g = makeGroup(
        first,
        linesOf(first, Math.min(groupSize, count - first), isLight),
        isLight,
      )
      groups.push(g)
      appendGroup(fragment, g, first)
    }
    layer.append(fragment)
    layer.style.height = totalSize() + "px"
    readColumns()
  }

  function groupIndexOfRow(i: number): number {
    let lo = 0
    let hi = groups.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (groups[mid].first <= i) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  function groupOfElement(el: Element | null): Group | undefined {
    const groupEl = el?.closest(".fl-group")
    if (!groupEl || !layer.contains(groupEl)) return undefined
    for (const g of shown) if (g.el === groupEl) return g
    for (const g of groups) if (g.el === groupEl) return g
    return undefined
  }

  function textOf(i: number): RowText {
    const text = getText(i)
    if (!kept) return text
    if (typeof text === "string") return kept[0] === 0 ? text : ""
    return kept.map((c) => text[c] ?? "")
  }

  const paddingOf = (c: number) =>
    typeof cellPadding === "number" ? cellPadding : (cellPadding[c] ?? 0)

  function readColumns() {
    let edges: number[]
    if (allCells < 2) edges = []
    else if (columns !== undefined && typeof columns !== "string") {
      const base = columns[0] ?? 0
      edges = columns.map((x) => x - base)
    } else {
      ruler.style.gridTemplateColumns =
        columns ?? `repeat(${allCells}, minmax(0, 1fr))`
      while (ruler.childElementCount < allCells)
        ruler.append(doc.createElement("i"))
      while (ruler.childElementCount > allCells)
        ruler.lastElementChild!.remove()
      const kids = Array.from(ruler.children) as HTMLElement[]
      const base = kids[0].offsetLeft
      edges = kids.map((k) => k.offsetLeft - base)
    }
    // The groups start at the first kept cell's text. The layer and the ruler
    // keep the list's width, so a resize never resizes them again from here.
    const cells = kept ?? Array.from({ length: allCells }, (_, c) => c)
    const starts = cells.map(
      (c) => (edges[Math.min(c, edges.length - 1)] ?? 0) + paddingOf(c),
    )
    const offset = starts[0] ?? 0
    layer.style.setProperty("--fl-left", offset ? offset + "px" : "")
    columnEdges = cellCount < 2 ? [] : starts.map((x) => x - offset)
  }

  // The cells of row j, as spans of text nodes, plus where the row starts
  // (its newline, or the group's start) and ends.
  function rowSpan(
    g: Group,
    j: number,
  ): { start: Pos; end: Pos; cells: CellSpan[] } | undefined {
    const texts = textNodes(g.el)
    if (!texts.length) return undefined
    let ti = 0
    let k = 0
    if (j > 0) {
      let row = 0
      let found = false
      for (; ti < texts.length && !found; ti++) {
        const data = texts[ti].data
        for (
          let nl = data.indexOf("\n");
          nl >= 0;
          nl = data.indexOf("\n", nl + 1)
        ) {
          if (++row === j) {
            k = nl
            found = true
            break
          }
        }
      }
      if (!found) return undefined
      ti--
    }
    const start: Pos = { node: texts[ti], offset: k }
    const cells: CellSpan[] = []
    let node = texts[ti]
    let cellStart = j > 0 ? k + 1 : 0
    for (;;) {
      const data = node.data
      let p = cellStart
      while (
        p < data.length &&
        !isTab(g, data.charCodeAt(p)) &&
        data.charCodeAt(p) !== NEWLINE
      )
        p++
      if (p < data.length) {
        cells.push({ node, start: cellStart, end: p })
        if (data.charCodeAt(p) === NEWLINE)
          return { start, end: { node, offset: p }, cells }
        cellStart = p + 1
        continue
      }
      const next = texts[++ti]
      if (!next) {
        cells.push({ node, start: cellStart, end: p })
        return { start, end: { node, offset: p }, cells }
      }
      const first = next.data.charCodeAt(0)
      if (cellStart === p && !isTab(g, first) && first !== NEWLINE) {
        node = next
        cellStart = 0
        continue
      }
      cells.push({ node, start: cellStart, end: p })
      if (first === NEWLINE)
        return { start, end: { node: next, offset: 0 }, cells }
      node = next
      cellStart = isTab(g, first) ? 1 : 0
    }
  }

  // Uses only splitText() and element inserts, which keep live ranges, so the
  // find bar's match and the selection survive. Cuts go before each tab: a range
  // that starts at a cut stays in the earlier node, which Firefox's index misses.
  function splitRows(g: Group, a: number, b: number, spacers: Spacer[]) {
    a = Math.max(0, a)
    b = Math.min(g.count - 1, b)
    const wantStruts = !fixed && !g.hasStruts
    if (cellCount < 2 && !wantStruts) return
    let row = 0
    let cell = 0
    const cuts: {
      node: Text
      offset: number
      tab: boolean
      row: number
      cell: number
    }[] = []
    outer: for (let node = g.el.firstChild; node; node = node.nextSibling) {
      if (node.nodeType !== 3) continue
      const text = node as Text
      const data = text.data
      for (let k = 0; k < data.length; k++) {
        const c = data.charCodeAt(k)
        if (c === NEWLINE) {
          row++
          cell = 0
          if (row > b && !wantStruts) break outer
          if (wantStruts && (k > 0 || !isElement(text.previousSibling, STRUT)))
            cuts.push({ node: text, offset: k, tab: false, row, cell })
        } else if (isTab(g, c)) {
          cell++
          if (
            row >= a &&
            row <= b &&
            (k > 0 || !isElement(text.previousSibling, SPACER))
          )
            cuts.push({ node: text, offset: k, tab: true, row, cell })
        }
      }
    }
    const sel = isWebKit && cuts.length ? doc.getSelection() : null
    const range =
      sel &&
      !sel.isCollapsed &&
      g.el.contains(sel.anchorNode) &&
      g.el.contains(sel.focusNode)
        ? sel.getRangeAt(0)
        : undefined
    const backwards =
      range &&
      sel?.anchorNode === range.endContainer &&
      sel.anchorOffset === range.endOffset
    for (let i = cuts.length - 1; i >= 0; i--) {
      const cut = cuts[i]
      const tail = cut.offset > 0 ? cut.node.splitText(cut.offset) : cut.node
      if (cut.tab) {
        const spacer = doc.createElement("b") as unknown as Spacer
        spacer.className = SPACER
        if (isWebKit) spacer.style.display = "inline-block"
        spacer._cell = cut.cell
        spacer._width = 0
        g.el.insertBefore(spacer, tail)
        spacers.push(spacer)
        if (fixed && cut.cell === 1) {
          g.splitRows++
          splitTotal++
        }
      } else {
        g.el.insertBefore(makeStrut(g.first + cut.row - 1), tail)
      }
    }
    if (wantStruts) {
      if (!isElement(g.el.lastChild, STRUT))
        g.el.append(makeStrut(g.first + g.count - 1))
      // Struts cut every row in the group, including rows with column spacers.
      splitTotal += g.count - g.splitRows
      g.splitRows = g.count
      g.hasStruts = true
    }
    // WebKit updates the DOM Range on splitText but can leave the visible
    // selection in the shortened node. Keep the user's selection direction.
    if (range && sel && !range.collapsed) {
      const { startContainer, startOffset, endContainer, endOffset } = range
      const anchor = backwards ? endContainer : startContainer
      const focus = backwards ? startContainer : endContainer
      if (sel.anchorNode !== anchor || sel.focusNode !== focus) {
        if (backwards)
          sel.setBaseAndExtent(
            endContainer,
            endOffset,
            startContainer,
            startOffset,
          )
        else
          sel.setBaseAndExtent(
            startContainer,
            startOffset,
            endContainer,
            endOffset,
          )
      }
    }
  }

  function makeStrut(i: number): HTMLElement {
    const strut = doc.createElement("b")
    strut.className = STRUT
    strut.style.height = rowSize(i) + "px"
    return strut
  }

  // A spacer's left margin moves the next cell to its column. All widths are
  // read first, then all margins written, so layout runs once.
  function measureSpacers(spacers: Spacer[]) {
    if (!spacers.length) return
    const range = doc.createRange()
    for (const spacer of spacers) {
      const prev = spacer.previousSibling
      if (!prev || prev.nodeType !== 3) continue
      if (isWebKit) {
        // A range starting after a tab can miss part of WebKit's inline advance.
        const start =
          spacer._cell === 1
            ? spacer.parentElement!
            : spacer.previousElementSibling!
        spacer._width =
          spacer.getBoundingClientRect().left -
          start.getBoundingClientRect().left -
          (parseFloat(spacer.style.marginLeft) || 0)
        continue
      }
      const text = prev as Text
      const data = text.data
      const nl = data.lastIndexOf("\n")
      range.setStart(
        text,
        nl >= 0 ? nl + 1 : data.charCodeAt(0) === TAB ? 1 : 0,
      )
      range.setEnd(text, data.length)
      spacer._width = range.getBoundingClientRect().width
    }
    if (columnEdges.length) for (const spacer of spacers) placeSpacer(spacer)
  }

  function placeSpacer(spacer: Spacer) {
    const c = spacer._cell
    const left = columnEdges[Math.min(c, columnEdges.length - 1)] ?? 0
    const prevLeft = columnEdges[Math.min(c - 1, columnEdges.length - 1)] ?? 0
    spacer.style.marginLeft = left - prevLeft - spacer._width + "px"
  }

  function spacersIn(root: ParentNode): Spacer[] {
    return Array.from(
      root.querySelectorAll("." + SPACER),
    ) as unknown as Spacer[]
  }

  function mergeGroup(g: Group) {
    if (!g.splitRows && !g.hasStruts) return
    if (isWebKit && g.el.matches(":target")) return
    for (let node = g.el.firstChild; node;) {
      const next = node.nextSibling
      if (node.nodeType === 1) node.remove()
      node = next
    }
    // Normalizing and then cutting again drops Blink's current highlight.
    if (!oversized.has(g) || !findGroups.has(g)) g.el.normalize()
    splitTotal -= g.splitRows
    g.splitRows = 0
    g.splitFrom = 0
    g.hasStruts = false
  }

  function needsSplit(g: Group): boolean {
    return (cellCount > 1 && g.splitFrom < g.count) || (!fixed && !g.hasStruts)
  }

  // In "all" mode a group is cut while it's detached or before find holds
  // ranges in it; its spacers are measured when it first shows.
  function cutWhole(g: Group) {
    g.splitFrom = 0
    splitAll(g, [])
    g.measured = false
  }

  function ensureMeasured(g: Group, spacers: Spacer[]) {
    if (g.measured) return
    g.measured = true
    for (const spacer of spacersIn(g.el)) spacers.push(spacer)
  }

  function splitAll(g: Group, spacers: Spacer[]) {
    if (!needsSplit(g)) return
    splitRows(g, 0, g.count - 1, spacers)
    g.splitFrom = g.count
    incomplete.delete(g)
  }

  function keepsWhole(g: Group): boolean {
    return g.holdsFind || g.el.matches(":target")
  }

  function layoutUncutGroup(g: Group) {
    if (!g.splitRows && columnEdges.length > 1) {
      g.el.style.tabSize =
        columnEdges[columnEdges.length - 1] / (columnEdges.length - 1) + "px"
    }
    if (!fixed && !g.hasStruts)
      g.el.style.lineHeight = parseFloat(g.el.style.height) / g.count + "px"
  }

  // A find step in iOS Safari scrolls smoothly. Cutting the blocks it passes
  // makes a later step skip revealing a match found while its row was drawn,
  // so blocks shown during a step are cut once it settles.
  function deferCut(g: Group, t: number): boolean {
    if (!isIOS || t - lastRevealAt >= STEP_SETTLE_MS || !needsSplit(g))
      return false
    layoutUncutGroup(g)
    if (!settleQueued) {
      settleQueued = true
      setTimeout(() => {
        settleQueued = false
        sync()
      }, STEP_SETTLE_MS)
    }
    return true
  }

  function layoutRows(g: Group, a: number, b: number, spacers: Spacer[]) {
    if (!isWebKit) return splitRows(g, a, b, spacers)
    // WebKit's fragment is a StaticRange, and iOS find marks its match on the
    // text node it found. Keep both original nodes intact, and finish other
    // groups before they can become partially cut targets.
    if (keepsWhole(g)) return layoutUncutGroup(g)
    if (g.el.style.tabSize) g.el.style.removeProperty("tab-size")
    if (g.el.style.lineHeight) g.el.style.removeProperty("line-height")
    splitAll(g, spacers)
  }

  // Chrome attaches its find highlights to text nodes and drops the ones in
  // the part splitText() moves to a new node; it re-adds only the current
  // match's, and only right after beforematch. Cutting shown groups whole in
  // idle time leaves less to cut when find lands in them.
  function scheduleComplete() {
    if (completeQueued || !incomplete.size || destroyed) return
    completeQueued = true
    const run = (deadline?: IdleDeadline) => {
      completeQueued = false
      if (destroyed) return
      const spacers: Spacer[] = []
      for (const g of incomplete) {
        if (!shown.has(g) || !needsSplit(g)) {
          incomplete.delete(g)
          continue
        }
        // A few rows per step: with a dense query open each cut walks every
        // match range, so larger steps overrun the idle deadline.
        while (g.splitFrom < g.count) {
          splitRows(g, g.splitFrom, g.splitFrom + 4, spacers)
          g.splitFrom += 5
          if (deadline && deadline.timeRemaining() < 3) break
        }
        if (g.splitFrom >= g.count) {
          incomplete.delete(g)
          showGroup(g)
        }
        if (deadline && deadline.timeRemaining() < 3) break
      }
      measureSpacers(spacers)
      scheduleComplete()
    }
    if (typeof win.requestIdleCallback === "function")
      win.requestIdleCallback(run, { timeout: 500 })
    else setTimeout(run, 50)
  }

  function selectionGroupEl(): Element | null {
    const sel = doc.getSelection()
    if (!sel || !sel.rangeCount || !sel.anchorNode) return null
    const node = shadowSelection(sel)?.startContainer ?? sel.anchorNode
    const el = node.nodeType === 1 ? (node as Element) : node.parentElement
    return el?.closest(".fl-group") ?? null
  }

  // Timed in the layer: Firefox only visits ranges for nodes in the page.
  function removalMs(): number {
    const node = ruler.appendChild(doc.createTextNode(""))
    const t = now()
    node.remove()
    return now() - t
  }

  function retryMerge(ms: number) {
    mergeQueued = true
    setTimeout(() => {
      mergeQueued = false
      scheduleMerge()
    }, ms)
  }

  function holdsSelection(g: Group): boolean {
    const sel = doc.getSelection()
    if (!sel) return false
    const range = shadowSelection(sel)
    return (
      g.el.contains(range ? range.startContainer : sel.anchorNode) ||
      g.el.contains(range ? range.endContainer : sel.focusNode)
    )
  }

  function scheduleMerge() {
    if (
      destroyed ||
      merge !== "lazy" ||
      mergeQueued ||
      splitTotal <= maxSplitRows
    )
      return
    mergeQueued = true
    const run = (deadline?: IdleDeadline) => {
      mergeQueued = false
      if (destroyed) return
      const t = now()
      // Every merge walks each live range in the document, and the find bar
      // keeps one per match, so merging waits until find looks idle.
      if (t - lastRevealAt < 3000 || t - lastScrollAt < 1000) {
        retryMerge(1000)
        return
      }
      // A merge removes hundreds of nodes, which freezes the page for seconds
      // while a query with many matches is open.
      if (removalMs() > 0.5) {
        retryMerge(5000)
        return
      }
      const candidates = groups
        .filter(
          (g) =>
            !shown.has(g) &&
            g.splitRows > 0 &&
            g !== pinned &&
            !holdsSelection(g),
        )
        .sort((x, y) => x.lastShown - y.lastShown)
      for (const g of candidates) {
        if (splitTotal <= maxSplitRows * 0.75) break
        mergeGroup(g)
        if (deadline && deadline.timeRemaining() < 4) break
      }
      if (splitTotal > maxSplitRows) retryMerge(1000)
    }
    if (typeof win.requestIdleCallback === "function")
      win.requestIdleCallback(run, { timeout: 5000 })
    else setTimeout(run, 300)
  }

  function viewport(): { top: number; height: number } {
    if (isWindow)
      return {
        top: -container.getBoundingClientRect().top,
        height: win.innerHeight,
      }
    const el = scrollElement as HTMLElement
    if (el === container) return { top: el.scrollTop, height: el.clientHeight }
    const offset =
      container.getBoundingClientRect().top -
      el.getBoundingClientRect().top -
      el.clientTop
    return { top: -offset, height: el.clientHeight }
  }

  function rowAt(y: number): number {
    if (fixed) return Math.min(count - 1, Math.floor(y / rowHeight))
    let lo = 0
    let hi = count - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (rowStart(mid) <= y) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  // Blink keeps its match private and skips beforematch for visible text.
  function onFindKey(e: KeyboardEvent) {
    if (
      e.key === "F3" ||
      ((e.ctrlKey || e.metaKey) && !e.altKey && /^[fg]$/i.test(e.key))
    ) {
      for (const g of shown) findGroups.add(g)
    }
  }

  function sync() {
    if (destroyed || !count || !groups.length) return
    const view = viewport()
    // Rounding each block at fractional zoom can add up to a whole row.
    if (
      inFlow &&
      ((layer.currentCSSZoom || 1) !== 1 ||
        !Number.isInteger(win.devicePixelRatio))
    ) {
      inFlow = false
      layer.classList.remove("fl-flow")
      for (const g of groups) placeGroup(g)
    }
    if (!warned) {
      // Browser zoom lowers Chromium's Find limit. High-density displays
      // also raise devicePixelRatio, so the warning can come early.
      const el = scrollElement as HTMLElement
      const scroll = isWindow
        ? win.scrollY
        : el === container
          ? view.top
          : el.scrollTop * (el.currentCSSZoom || 1)
      const end = height * (layer.currentCSSZoom || 1) + scroll - view.top
      if (end * Math.max(1, win.devicePixelRatio) > 2 ** 24) {
        warned = true
        console.warn(
          `find-layer: at ${height}px, native Find may scroll to the wrong row or miss matches. Paginate or reduce row heights.`,
        )
      }
    }
    const a = Math.max(0, rowAt(Math.max(0, view.top)) - overscan)
    const b = Math.min(
      count - 1,
      rowAt(Math.max(0, view.top + view.height)) + overscan,
    )
    const ga = groupIndexOfRow(a)
    const gb = groupIndexOfRow(b)
    if (pinned && pinned.first + pinned.count > a && pinned.first <= b)
      pinned = undefined
    const t = now()
    const spacers: Spacer[] = []
    const inWindow = new Set<Group>()
    // Setting the attribute on a focused block would blur it.
    const focused = (layer.getRootNode() as Document | ShadowRoot).activeElement
    if (completeShown)
      for (const g of shown) if (g.el === focused) splitAll(g, spacers)
    for (let k = ga; k <= gb; k++) {
      const g = groups[k]
      inWindow.add(g)
      showGroup(g)
      g.lastShown = t
      ensureMeasured(g, spacers)
      if (!deferCut(g, t)) layoutRows(g, a - g.first, b - g.first, spacers)
    }
    const selected = selectionGroupEl()
    // oxlint-disable-next-line unicorn/no-useless-spread -- hideGroup() removes the group.
    for (const g of [...shown]) {
      if (inWindow.has(g) || g === pinned || g.el === selected) continue
      hideGroup(g)
      if (merge === "eager" && !holdsSelection(g)) mergeGroup(g)
    }
    if (completeShown) {
      for (const g of shown) {
        if (needsSplit(g)) incomplete.add(g)
        showGroup(g)
      }
    }
    measureSpacers(spacers)
    for (const g of oversized) if (canRebuild(g)) rebuildGroup(g)
    scheduleComplete()
    scheduleMerge()
  }

  function onScroll() {
    lastScrollAt = now()
    sync()
  }

  function rowOf(node: Node, offset = 0): number | undefined {
    const g = groupOfElement(
      node.nodeType === 1 ? (node as Element) : node.parentElement,
    )
    if (!g) return undefined
    let row = 0
    for (let n = g.el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType !== 3) {
        if (n === node) break
        continue
      }
      const data = (n as Text).data
      const upto = n === node ? Math.min(offset, data.length) : data.length
      for (
        let k = data.indexOf("\n");
        k >= 0 && k < upto;
        k = data.indexOf("\n", k + 1)
      )
        row++
      if (n === node) break
    }
    return g.first + Math.min(row, g.count - 1)
  }

  function webKitShadowRoot() {
    if (!isWebKit) return
    const root = layer.getRootNode()
    return root instanceof win.ShadowRoot ? root : undefined
  }

  function shadowSelection(sel: Selection) {
    // WebKit retargets both selection endpoints to the host's parent.
    const shadow = webKitShadowRoot()
    return shadow && sel.getComposedRanges({ shadowRoots: [shadow] })[0]
  }

  function rowOfSelection(): number | undefined {
    const sel = doc.getSelection()
    if (!sel || !sel.rangeCount) return undefined
    const composed = shadowSelection(sel)
    if (!layer.contains(composed?.startContainer ?? sel.anchorNode))
      return undefined
    const range = composed ?? sel.getRangeAt(0)
    return rowOf(range.startContainer, range.startOffset)
  }

  function rowInView(i: number): boolean {
    const view = viewport()
    const top = rowStart(i)
    return top >= view.top && top + rowSize(i) <= view.top + view.height
  }

  function scrollBy(delta: number) {
    if (isWindow) win.scrollBy(0, delta)
    else (scrollElement as HTMLElement).scrollTop += delta
  }

  function scrollToRow(i: number) {
    if (options.scrollToRow) return options.scrollToRow(i)
    const view = viewport()
    scrollBy(rowStart(i) - (view.height - rowSize(i)) / 2 - view.top)
  }

  // Centering a row taller than the view can push its match out of view.
  function showMatchInTallRow() {
    const box = doc.getSelection()!.getRangeAt(0).getBoundingClientRect()
    const el = scrollElement as HTMLElement
    const top = isWindow ? 0 : el.getBoundingClientRect().top + el.clientTop
    const { height } = viewport()
    if (box.top < top || box.bottom > top + height)
      scrollBy((box.top + box.bottom - height) / 2 - top)
  }

  function selectedMatch(g: Group): number | undefined {
    const sel = doc.getSelection()
    if (
      !sel ||
      sel.isCollapsed ||
      !g.el.contains(sel.anchorNode) ||
      !g.el.contains(sel.focusNode)
    )
      return
    return rowOfSelection()
  }

  function scrollToMatch(g: Group) {
    if (destroyed || !layer.contains(g.el)) return
    if (isWebKit && pendingMatch !== g) return
    const row = selectedMatch(g)
    if (row === undefined) return
    pendingMatch = undefined
    // WebKit can get here before its rows are cut, so the word's place isn't final.
    if (!isWebKit && rowSize(row) > viewport().height) showMatchInTallRow()
    else if (!rowInView(row)) scrollToRow(row)
  }

  function onSelectionChange() {
    const g = groupOfElement(selectionGroupEl())
    if (!g || (g !== pendingMatch && shown.has(g))) return
    const row = selectedMatch(g)
    if (row === undefined) return
    if (!shown.has(g)) {
      showGroup(g)
      pendingMatch = pinned = g
      g.lastShown = lastRevealAt = now()
      onReveal?.({ row, groupStart: g.first, groupCount: g.count })
    }
    scrollToMatch(g)
  }

  function onBeforeMatch(event: Event) {
    const g = groupOfElement(event.target as Element)
    if (!g) return
    if (nestGroups) measureGroup(g)
    if (completeShown) findGroups = new WeakSet([g])
    lastRevealAt = now()
    pinned = g
    const wasShown = shown.has(g)
    shown.add(g)
    g.lastShown = lastRevealAt
    const row = selectedMatch(g)
    // WebKit scrolls before revealing (304174). Leave its match intact
    // through dispatch and measure cells on scroll, once hidden is gone.
    if (isWebKit) {
      pendingMatch = g
      g.holdsFind = isIOS
      layoutUncutGroup(g)
      onReveal?.({ row, groupStart: g.first, groupCount: g.count })
      win.requestAnimationFrame(() => scrollToMatch(g))
      return
    }
    restore(g)
    const spacers: Spacer[] = []
    ensureMeasured(g, spacers)
    if (row !== undefined) {
      splitRows(g, row - g.first - overscan, row - g.first + overscan, spacers)
      if (completeShown && needsSplit(g)) incomplete.add(g)
      scheduleComplete()
    } else {
      // Chrome doesn't say which row matched, and re-adds the match's
      // highlight right after this event, so the whole group is cut now.
      splitAll(g, spacers)
    }
    measureSpacers(spacers)
    if (!wasShown) onReveal?.({ row, groupStart: g.first, groupCount: g.count })
    win.requestAnimationFrame(() => scrollToMatch(g))
  }

  function shiftGroups(from: number, delta: number) {
    for (let k = from; k < groups.length; k++) groups[k].first += delta
  }

  function update(index: number) {
    if (index < 0 || index >= count) return
    const g = groups[groupIndexOfRow(index)]
    const span = rowSpan(g, index - g.first)
    if (!span) return
    const cells = cellsOf(textOf(index))
    const next = g.hasLightTabs
      ? cells.map((cell) => cell.replaceAll("\v", " "))
      : cells
    const remeasure: Spacer[] = []
    for (let c = span.cells.length - 1; c >= 0; c--) {
      const cell = span.cells[c]
      if (c > 0 && c >= next.length) {
        const before = cell.node.previousSibling
        if (cell.start === 1 && isElement(before, SPACER)) {
          before.remove()
          if (!g.hasStruts && c === 1) {
            g.splitRows--
            splitTotal--
          }
        }
        cell.node.deleteData(cell.start - 1, cell.end - cell.start + 1)
        if (!cell.node.length && cell.node !== span.cells[c - 1].node)
          cell.node.remove()
        continue
      }
      const old = cell.node.data.slice(cell.start, cell.end)
      const value =
        c === span.cells.length - 1
          ? next.slice(c).join(tabOf(g))
          : (next[c] ?? "")
      if (old === value) continue
      // Only the changed middle is replaced, so a match elsewhere in the cell
      // keeps its range.
      const [p, s] = commonEnds(old, value)
      cell.node.replaceData(
        cell.start + p,
        old.length - p - s,
        value.slice(p, value.length - s),
      )
      const after = cell.node.nextSibling
      if (
        cell.start + value.length === cell.node.data.length &&
        isElement(after, SPACER)
      )
        remeasure.push(after as Spacer)
    }
    if (next.length > span.cells.length) {
      const row = index - g.first
      g.splitFrom = Math.min(g.splitFrom, row)
      if ((cutAll || shown.has(g)) && !deferCut(g, now()))
        layoutRows(g, row, row, remeasure)
    }
    if (!remeasure.length) return
    if (shown.has(g)) measureSpacers(remeasure)
    else g.measured = false
  }

  function addGroups(first: number, n: number, at: number, total: number) {
    let next: HTMLElement | undefined = groups[at]?.el
    let inside: HTMLElement | undefined
    if (nestGroups) {
      const prev = groups[at - 1]?.el
      if (
        prev &&
        !prev.nextSibling &&
        prev.parentElement!.childElementCount + n <= ROWS_PER_PARENT
      ) {
        inside = prev.parentElement!
        next = undefined
      } else if (next) {
        const parent = next.parentElement!
        // Splitting a full parent would move live matches. Only the new
        // rows get a wrapper, nested for a middle insert.
        if (parent.childElementCount + n <= ROWS_PER_PARENT) inside = parent
        else if (!next.previousSibling) next = parent
      }
    }
    const fragment = doc.createDocumentFragment()
    const added: Group[] = []
    const isLight = isLightNow(total)
    for (let off = 0; off < n; off += groupSize) {
      const g = makeGroup(
        first + off,
        linesOf(first + off, Math.min(groupSize, n - off), isLight),
        isLight,
      )
      added.push(g)
      if (inside) fragment.append(g.el)
      else appendGroup(fragment, g, off)
    }
    if (next) next.before(fragment)
    else (inside ?? layer).append(fragment)
    groups.splice(at, 0, ...added)
  }

  // Rebuilding drops the find bar's ranges in the group, so it waits until
  // the group is hidden and holds neither the current match nor the selection.
  function canRebuild(g: Group): boolean {
    return (
      !findGroups.has(g) &&
      !shown.has(g) &&
      g !== pinned &&
      g !== pendingMatch &&
      !holdsSelection(g) &&
      !(isWebKit && g.el.matches(":target"))
    )
  }

  function rebuildGroup(g: Group) {
    oversized.delete(g)
    const k = groups.indexOf(g)
    if (k < 0) return
    groups.splice(k, 1)
    addGroups(g.first, g.count, k, count)
    g.el.remove()
    splitTotal -= g.splitRows
    incomplete.delete(g)
  }

  function appendRows(g: Group, lines: string[]) {
    const texts = textNodes(g.el)
    const last = texts[texts.length - 1]
    last.insertData(last.data.length, "\n" + lines.join("\n"))
  }

  function insert(index: number, n = 1) {
    if (n <= 0) return
    index = Math.max(0, Math.min(index, count))
    if (!groups.length) {
      count += n
      build()
      sync()
      return
    }
    // Blocks stay at groupSize: appended rows fill the last block, then get
    // blocks of their own, and only small inserts go inside a block.
    const k = index === count ? groups.length - 1 : groupIndexOfRow(index)
    const g = groups[k]
    const j = index - g.first
    let grown = 0
    if (index === count) {
      grown = Math.min(n, Math.max(0, groupSize - g.count))
      if (grown) appendRows(g, linesOf(index, grown, g.hasLightTabs))
      if (grown < n) addGroups(index + grown, n - grown, k + 1, count + n)
    } else if (j === 0 && (nestGroups || g.count + n > groupSize * 2)) {
      addGroups(index, n, k, count + n)
      shiftGroups(k + Math.ceil(n / groupSize), n)
    } else {
      grown = n
      const own = linesOf(index, n, g.hasLightTabs).join("\n")
      if (j === 0) {
        // A range that starts at offset 0 would grow over data inserted
        // there, so rows added at a group's start get their own text node.
        g.el.insertBefore(doc.createTextNode(own + "\n"), g.el.firstChild)
      } else {
        const span = rowSpan(g, j)!
        span.start.node.insertData(span.start.offset, "\n" + own)
      }
      shiftGroups(k + 1, n)
      if (g.count + n > groupSize * 2 && hiddenAttribute === "hidden")
        oversized.add(g)
    }
    if (grown) {
      g.count += grown
      if (g.hasStruts) dropStruts(g)
      if (cutAll) cutWhole(g)
      else g.splitFrom = 0
    }
    count += n
    afterResize(k)
  }

  function dropStruts(g: Group) {
    splitTotal -= g.splitRows
    g.splitRows = 0
    for (const child of Array.from(g.el.children)) {
      if (child.classList.contains(STRUT)) child.remove()
      else if ((child as Spacer)._cell === 1) g.splitRows++
    }
    splitTotal += g.splitRows
    g.hasStruts = false
    // Hidden fragments need struts to stay eligible for lazy merging.
    if (merge === "lazy" && !shown.has(g) && !oversized.has(g))
      splitRows(g, 0, -1, [])
  }

  function remove(index: number, n = 1) {
    index = Math.max(0, index)
    n = Math.min(n, count - index)
    if (n <= 0) return
    let left = n
    const first = groupIndexOfRow(index)
    let k = first
    let a = index - groups[k].first
    while (left > 0 && k < groups.length) {
      const g = groups[k]
      const b = Math.min(g.count, a + left)
      const removed = b - a
      splitTotal -= g.splitRows
      if (a === 0 && b === g.count) {
        const parent = g.el.parentElement!
        g.el.remove()
        if (nestGroups) hideParent(parent)
        shown.delete(g)
        if (pinned === g) pinned = undefined
        if (pendingMatch === g) pendingMatch = undefined
        oversized.delete(g)
        incomplete.delete(g)
        groups.splice(k, 1)
      } else {
        const range = doc.createRange()
        if (a === 0) {
          const end = rowSpan(g, b)!.start
          range.setStartBefore(g.el.firstChild!)
          range.setEnd(end.node, end.offset + 1)
        } else {
          const start = rowSpan(g, a)!.start
          // Starting inside a fully deleted node leaves an empty cell after the surviving row.
          if (start.offset === 0) range.setStartBefore(start.node)
          else range.setStart(start.node, start.offset)
          if (b === g.count) range.setEndAfter(g.el.lastChild!)
          else {
            const end = rowSpan(g, b)!.start
            range.setEnd(end.node, end.offset)
          }
        }
        range.deleteContents()
        if (!g.el.firstChild || isElement(g.el.firstChild, STRUT))
          g.el.prepend("")
        if (a === 0) g.first = index
        g.count -= removed
        if (g.splitFrom > a) g.splitFrom = Math.max(a, g.splitFrom - removed)
        if (g.hasStruts) {
          g.splitRows = g.count
        } else if (g.splitRows) {
          g.splitRows = 0
          for (const spacer of spacersIn(g.el))
            if (spacer._cell === 1) g.splitRows++
        }
        splitTotal += g.splitRows
        k++
      }
      left -= removed
      a = 0
    }
    shiftGroups(k, -n)
    count -= n
    afterResize(first)
  }

  function afterResize(from: number) {
    if (nestGroups) {
      for (const g of shown) if (g.first >= from) measureGroup(g)
    } else {
      // In normal flow only the partial blocks at the two edges can change height.
      const end = inFlow ? Math.min(groups.length, from + 2) : groups.length
      for (let k = from; k < end; k++) placeGroup(groups[k])
    }
    layer.style.height = totalSize() + "px"
    sync()
  }

  function measureGroup(g: Group) {
    placeGroup(g)
    if (!g.hasStruts) return
    let row = 0
    for (let node = g.el.firstChild; node; node = node.nextSibling) {
      if (isElement(node, STRUT))
        node.style.height = rowSize(g.first + row) + "px"
      else if (node.nodeType === 3) {
        const data = (node as Text).data
        for (let k = data.indexOf("\n"); k >= 0; k = data.indexOf("\n", k + 1))
          row++
      }
    }
  }

  function measure() {
    const before = columnEdges.join()
    readColumns()
    if (columnEdges.join() !== before)
      for (const spacer of spacersIn(layer)) placeSpacer(spacer)
    for (const g of nestGroups ? shown : groups) measureGroup(g)
    layer.style.height = totalSize() + "px"
    sync()
  }

  function select(
    index: number,
    cell: number,
    start: number,
    end: number,
  ): Range | undefined {
    if (index < 0 || index >= count) return undefined
    const g = groups[groupIndexOfRow(index)]
    showGroup(g)
    pinned = g
    pendingMatch = undefined
    const spacers: Spacer[] = []
    ensureMeasured(g, spacers)
    layoutRows(g, index - g.first, index - g.first, spacers)
    measureSpacers(spacers)
    const target = rowSpan(g, index - g.first)?.cells[
      kept ? kept.indexOf(cell) : cell
    ]
    if (!target) return undefined
    const range = doc.createRange()
    range.setStart(target.node, Math.min(target.end, target.start + start))
    range.setEnd(target.node, Math.min(target.end, target.start + end))
    const sel = doc.getSelection()
    sel?.removeAllRanges()
    if (webKitShadowRoot())
      sel?.setBaseAndExtent(
        target.node,
        range.startOffset,
        target.node,
        range.endOffset,
      )
    else sel?.addRange(range)
    return range
  }

  // Firefox starts a new query at the focused element, so the row's block gets
  // focus and the selection is put back. WebKit skips a match equal to the
  // selection, so there the selection becomes the zero-width tab or line break
  // before the match, which WebKit counts from.
  function focusRow(index: number) {
    if (index < 0 || index >= count) return
    const g = groups[groupIndexOfRow(index)]
    const sel = doc.getSelection()
    const range =
      sel && sel.rangeCount && g.el.contains(sel.anchorNode)
        ? sel.getRangeAt(0).cloneRange()
        : undefined
    showGroup(g)
    pinned = g
    const spacers: Spacer[] = []
    ensureMeasured(g, spacers)
    measureSpacers(spacers)
    if (!g.el.hasAttribute("tabindex")) g.el.tabIndex = -1
    g.el.focus({ preventScroll: true })
    if (range) {
      if (isWebKit) selectBreakBefore(g.el, range)
      sel!.removeAllRanges()
      sel!.addRange(range)
    }
  }

  function setColumns(next: string | readonly number[] | undefined) {
    columns = next
    readColumns()
    for (const spacer of spacersIn(layer)) placeSpacer(spacer)
    if (isWebKit) for (const g of shown) if (keepsWhole(g)) layoutUncutGroup(g)
  }

  function stats(): TextLayerStats {
    let nodes = nestGroups
      ? layer.querySelectorAll("div:not(.fl-group)").length
      : 0
    for (const g of groups) nodes += 1 + g.el.childNodes.length
    return {
      groups: groups.length,
      shownGroups: shown.size,
      splitRows: splitTotal,
      nodes,
    }
  }

  const resizeObserver =
    typeof ResizeObserver === "undefined"
      ? undefined
      : new ResizeObserver(() => {
          const before = columnEdges.join()
          readColumns()
          if (columnEdges.join() !== before)
            for (const spacer of spacersIn(layer)) placeSpacer(spacer)
          sync()
        })
  const onFonts = () => {
    for (const g of groups) g.measured = false
    const spacers: Spacer[] = []
    for (const g of shown) ensureMeasured(g, spacers)
    measureSpacers(spacers)
  }

  build()
  const scrollTarget: EventTarget = isWindow ? win : scrollElement
  scrollTarget.addEventListener("scroll", onScroll, { passive: true })
  win.addEventListener("resize", sync)
  layer.addEventListener("beforematch", onBeforeMatch)
  if (completeShown) doc.addEventListener("keydown", onFindKey, true)
  if (isWebKit) doc.addEventListener("selectionchange", onSelectionChange)
  resizeObserver?.observe(layer)
  if (!isWindow && resizeObserver) {
    // Virtua can mount the layer while WebKit is delivering this scroller's resize.
    const observe = () => {
      if (!destroyed) resizeObserver.observe(scrollElement as HTMLElement)
    }
    if (isWebKit) win.requestAnimationFrame(observe)
    else observe()
  }
  doc.fonts?.addEventListener?.("loadingdone", onFonts)
  const removeSelection = options.selectable?.({
    container,
    scrollElement,
    layer,
    rowAt: (y) => (count ? rowAt(Math.max(0, y)) : 0),
    cellsOf(i) {
      const g = groups[groupIndexOfRow(i)]
      return g && shown.has(g) ? rowSpan(g, i - g.first)?.cells : undefined
    },
    rowOf,
    sync,
    onStart: () => (pendingMatch = undefined),
  })
  sync()

  return {
    element: layer,
    get reachesHiddenRows() {
      return reaches || hiddenAttribute === "aria-hidden"
    },
    get count() {
      return count
    },
    sync,
    measure,
    update,
    insert,
    remove,
    setCount(next) {
      if (next > count) insert(count, next - count)
      else if (next < count) remove(next, count - next)
    },
    reset(next = count) {
      count = next
      build()
      sync()
    },
    rowOf,
    rowOfSelection,
    select,
    focusRow,
    setColumns,
    stats,
    destroy() {
      destroyed = true
      removeSelection?.()
      scrollTarget.removeEventListener("scroll", onScroll)
      win.removeEventListener("resize", sync)
      layer.removeEventListener("beforematch", onBeforeMatch)
      if (completeShown) doc.removeEventListener("keydown", onFindKey, true)
      if (isWebKit)
        doc.removeEventListener("selectionchange", onSelectionChange)
      resizeObserver?.disconnect()
      doc.fonts?.removeEventListener?.("loadingdone", onFonts)
      layer.remove()
    },
  }
}
