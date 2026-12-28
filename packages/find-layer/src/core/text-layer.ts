import {
  scaleOf,
  scrollAround,
  scrollerScale,
  viewEdgesOf,
  viewportOf,
} from "./scale"
import {
  hiddenCss,
  injectStyles,
  protectHidden,
  warnHiddenInDev,
} from "./styles"
import { warnOnDragInDev, watchInDev } from "./dev-warnings"
import { clearGhostSelection } from "./ghost-selection"
import { codeAt, extendSelection, type TextPoint } from "./extend-selection"
import { checkText, cleanCell, warnRowSizeInDev } from "./row-options"
import { partOf, replaceSeparators, textIn } from "./selected-text"
import { isBlinkFind, supportsUntilFound } from "./support"
import { FIELDS } from "./user-select"
import {
  MISSING_CELL,
  addFonts,
  codeOf,
  MAX_GRID_CELLS,
  MAX_APP_TEXT_CELLS,
  MAX_STEP_EMS,
  stepsOf,
  WIDE_EMS,
} from "./grid-fonts"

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
}

export interface TextLayerStats {
  groups: number
  shownGroups: number
  splitRows: number
  nodes: number
}

export interface KeepRows {
  /** "small" keeps the rows in view without `keys` or matching up columns. */
  rows: "small" | "view" | "all"
  /** The keys of the rows the layer holds, then those of the new rows. */
  keys?: [ArrayLike<unknown>, ArrayLike<unknown>]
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
  reset(count?: number, keep?: KeepRows): void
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
  body: HTMLElement
  isGrid: boolean
  gridStyle?: string[][]
  cells: number
  first: number
  count: number
  splitFrom: number
  splitRows: number
  hasStruts: boolean
  holdsFind: boolean
  hasCellNodes: boolean
  lastShown: number
  measured: boolean
}

export interface Spacer extends HTMLElement {
  _cell: number
  _width: number
  _drawsTab: boolean
}

interface Rows {
  lines: string[]
  inGrid: boolean
  cells: number
}

interface Pos {
  node: Text
  offset: number
}

const TAB = 9
const NEWLINE = 10
// Chromium makes an object for each tab or line break, but not for these.
const GRID_BREAK = 0x85
const GRID_ROW = "\x85\x80\x1f"
const GRID_ROW_CODE = "\x80"
const GRID_TEXT = "\x1f"
// Chromium reads a whole line to measure one match, so some rows start with "\n".
const GRID_LINE_CELLS = 30
const MAX_GRID_CELL_LENGTH = 1000
// Chromium drops glyphs wider than this in device pixels.
const MAX_GLYPH = 32000
const GRID_CELLS = 300
const MAX_ALIGNED = 10_000
// Below this many cells, the grid's faster search doesn't make up for its build.
const LONG_LIST_CELLS = 100_000
const NOT_PLAIN =
  // oxlint-disable-next-line no-control-regex
  /[\t-\r\x1f\x80-\x9f\u202a-\u202e\u2066-\u2069]|^[\p{M}\p{Cf}\p{EMod}\u0eb3\uff9e\uff9f]/u
const SELECTED = "fl-selected"
const gridTab = (code: string) => "\x85" + code + "\x1f"
const SPACER = "fl-sp"
const STRUT = "fl-st"
const BIDI = "fl-bidi"
const RTL_TEXT =
  /[\u200f\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff\ud802\ud803\ud83a\ud83b]/
const STYLE_ID = "find-layer-styles"
const STEP_SETTLE_MS = 1000
// Some apps draw their rows after the layer handles a scroll.
const COVER_SETTLE_MS = 100
const ROWS_PER_PARENT = 100
const MAX_READ_GROUPS = 50
const GROUPS_PER_ROOT = 10
const GROUPS_PER_BREAK = 100
const BREAK = "flbreak"
// Safari walks every text node after load, which stalls the page in long lists.
const WEBKIT_CELL_NODES = 100_000

// The layer sits above the rows so their backgrounds never cover the text.
// Groups skip style containment: with it, Firefox 162 doesn't lay out a group's
// text after hidden="until-found" is removed until something inside changes.
export const textLayerCss = `${hiddenCss}
.fl-layer{position:absolute;top:0;left:0;right:0;z-index:1;contain:strict;pointer-events:none;overflow-anchor:none}
.fl-group{position:absolute;left:var(--fl-left,0);right:calc(-1*var(--fl-left,0px));margin-inline-end:var(--fl-extra);contain:size layout paint;white-space:pre;tab-size:0}
.fl-flow>.fl-group:not(.fl-ruler){position:relative;box-sizing:border-box}
.fl-group[aria-hidden=true]:not(.fl-ruler){color:transparent;content-visibility:auto}
.fl-layer [hidden]>.fl-group{position:static;text-wrap:nowrap}
@supports selector(::search-text){.fl-layer [hidden]:not(.fl-drawn)>.fl-group{content-visibility:visible}}
.fl-group[hidden]{-webkit-text-size-adjust:100%;text-size-adjust:100%}
.fl-sp{display:inline}
.fl-bidi::before{content:var(--fl-mark,"\\200e")}.fl-rtl{--fl-mark:"\\200f"}
.fl-st{display:inline-block;width:0;vertical-align:middle}
.fl-ruler{display:grid!important;visibility:hidden;height:0;top:0;left:0;right:0}
flfont{position:absolute!important;max-width:none}flfont::before{content:"Aimw 01"}
@layer find-layer{flbreak{all:initial!important;display:block!important;pointer-events:none!important;-webkit-user-select:inherit!important;user-select:none!important}.fl-flow>flbreak{display:none!important}}
.fl-group:focus{outline:none}
flgrid,flrows{display:contents}
.fl-grid:not([hidden]) :is(flgrid,flrows){display:block;max-width:none}
.fl-grid ::selection{color:currentcolor;background:none}
.fl-grid ::highlight(fl-selected){color:var(--fl-selected-text,HighlightText);background:var(--fl-selected,Highlight)}
.fl-grid[hidden]{font-family:fl-blank!important}
.fl-grid[data-read]::before{content:attr(data-read);position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:pre}
.fl-grid:not([hidden])>flgrid{width:calc(var(--fl-n)*1px);columns:var(--fl-n);gap:0;column-fill:auto;column-height:var(--fl-row);column-wrap:wrap}
.fl-grid:not([hidden]) flrows{width:calc(1.9*var(--fl-back));font-variation-settings:var(--fl-steps);margin-inline-start:calc(-1*var(--fl-back));text-indent:0;font-family:var(--fl-font)!important;text-align:start;white-space:pre-wrap;text-wrap-style:auto;line-break:auto;overflow-wrap:normal;word-break:normal;orphans:1;widows:1}
flfont>flfont{white-space:pre;text-indent:0;font-family:fl-step}flfont>flfont::before{content:"\\1f"}
`

const trimEmptyCells = (text: string) => text.replace(/\t+$/, "")

const fitsGrid = (cell: string) =>
  cell?.length <= MAX_GRID_CELL_LENGTH && !NOT_PLAIN.test(cell)

const isElement = (node: Node | null, className: string): node is HTMLElement =>
  !!node &&
  node.nodeType === 1 &&
  (node as Element).classList.contains(className)

const rowBreakOf = (g: Group) => (g.isGrid ? GRID_ROW_CODE : "\n")

const breaksIn = (text: string, rowBreak = "\n") =>
  text.split(rowBreak).length - 1

function breakLines(lines: string[], first: number, cells: number) {
  const n = Math.ceil(GRID_LINE_CELLS / cells)
  for (let i = 0; i < lines.length; i++)
    if (first + i && (first + i) % n === 0) lines[i] = "\n" + lines[i].slice(1)
}

function breakAt(g: Group, text: string, at: number) {
  const c = text.charCodeAt(at)
  if (g.isGrid && (c === GRID_BREAK || c === NEWLINE))
    return text[at + 1] === GRID_ROW[1] ? NEWLINE : TAB
  return c === TAB || c === NEWLINE ? c : 0
}

const CONTENT = `${FIELDS},select,img,video,audio,iframe,object,embed`

const now = () => performance.now()

const isSame = (a: StaticRangeInit, b: StaticRangeInit) =>
  a.startContainer === b.startContainer &&
  a.startOffset === b.startOffset &&
  a.endOffset === b.endOffset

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
  while (p < max && a[p] === b[p]) p++
  let s = 0
  while (s < max - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++
  return [p, s]
}

// The heaviest set of equal cells that is in order in both rows.
function commonCells(a: string[], b: string[], weights: number[]) {
  const best = Array.from({ length: a.length + 1 }, () =>
    Array.from<number>({ length: b.length + 1 }).fill(0),
  )
  const takes = (i: number, j: number) =>
    a[i] === b[j] ? best[i + 1][j + 1] + 1000 + weights[i] : -1
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], takes(i, j))
  const pairs: number[][] = []
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (best[i][j] === takes(i, j)) pairs.push([i++, j++])
    else if (best[i][j] === best[i + 1][j]) i++
    else j++
  }
  return pairs
}

function longestRun(pairs: number[][]) {
  const tails: number[] = []
  const before: number[] = []
  pairs.forEach(([, j], k) => {
    let lo = 0
    let hi = tails.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (pairs[tails[mid]][1] < j) lo = mid + 1
      else hi = mid
    }
    before[k] = tails[lo - 1] ?? -1
    tails[lo] = k
  })
  const run: number[][] = []
  for (let k = tails.at(-1) ?? -1; k >= 0; k = before[k]) run.push(pairs[k])
  return run.toReversed()
}

export function createTextLayer(options: TextLayerOptions): TextLayer {
  warnRowSizeInDev?.(options)
  if (options.wrap) return options.wrap(options)
  const {
    container,
    scrollElement,
    overscan = 3,
    cellPadding = 0,
    maxSplitRows = 1500,
    split = "view",
    onReveal,
  } = options
  const getText = options.getText as (index: number) => RowText
  const selectable = options.selectable ?? options.visibleText?.selectable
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
  // The app can align each row's text its own way, so every cell gets a spacer.
  const placesAll = !!options.visibleText
  const firstCell = placesAll ? 0 : 1
  const maxGridCells = placesAll ? MAX_APP_TEXT_CELLS : MAX_GRID_CELLS
  let nestGroups = false
  // Firefox checks every open match in the same tree on each text change, so
  // blocks sit in small shadow roots of their own.
  let isRooted = false
  let rootSheet: CSSStyleSheet | undefined
  // iOS find and WebKit's text fragments keep the text node and offset of each
  // match, so a node can't be cut once it's searched. Cells start in their own
  // nodes instead, and showing a row only adds elements between them.
  let count = options.count
  let columns = options.columns
  let hiddenAttribute = "hidden"
  let hiddenValue = reaches ? "until-found" : ""
  let groupTemplate: HTMLElement
  let gridTemplate: HTMLElement
  let groupSize = 1
  let plainSize = 1
  let cellCount = 1
  let allCells = 1
  let kept: number[] = []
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
  // Only Blink needs idle completion to keep its find highlights.
  const completeShown = isBlinkFind(win)
  // Screen readers read the drawn blocks of the other lists.
  const keepsGrid = !!options.ariaHidden || placesAll
  let canUseGrid =
    completeShown &&
    fixed &&
    !cutAll &&
    !!doc.fonts &&
    win.CSS.supports("column-wrap", "wrap")
  let isGrid = false
  let hasTriedGrid = false
  let hasOddCell = false
  // Chromium lays out the page to answer this, so a sync asks once, up front.
  let hasNoSelection = false
  let gridStyle: string[][] = []
  let appSteps: number[] = []
  let isRtl = false
  let textStyle = ""
  let rtlEdits = 0
  let destroyed = false
  let madeGroups = 0
  let staleFrom = Infinity
  let isBatching = false
  let slowEditAt = -Infinity
  let isKeeping = false
  let alignsCells = false
  let painted: StaticRange[] = []
  let rowsInView = [0, -1]
  const readTexts = new Map<Group, string[]>()
  let lastTop = 0
  let extraWidth = 0
  let coverTimer: ReturnType<typeof setTimeout> | undefined
  let needsRefit = false

  if (options.injectStyles !== false)
    injectStyles(container, STYLE_ID, textLayerCss)

  const layer = doc.createElement("div")
  layer.className = "fl-layer"
  // Safari's Find doesn't scroll to a match in text it can't select.
  if (isWebKit) layer.style.webkitUserSelect = "text"
  // Safari 26.4 shipped grid lanes and started reporting page zoom in devicePixelRatio.
  let inFlow =
    fixed &&
    reaches &&
    Number.isInteger(rowHeight) &&
    (!isWebKit || win.CSS.supports("display", "grid-lanes"))
  if (inFlow) layer.classList.add("fl-flow")
  if (options.ariaHidden || placesAll) layer.setAttribute("aria-hidden", "true")
  if (fixed) {
    layer.style.lineHeight = rowHeight + "px"
    layer.style.setProperty("--fl-row", rowHeight + "px")
  }
  const ruler = doc.createElement("div")
  ruler.className = "fl-group fl-ruler"
  ruler.setAttribute("aria-hidden", "true")
  const widthSample = ruler.cloneNode() as HTMLElement
  widthSample.style.margin = "0"
  // Page styles for spans and undefined custom elements miss this tag.
  const fontSample = doc.createElement("flfont")
  ruler.append(fontSample)
  const wideSample = doc.createElement("flfont")
  layer.append(widthSample, ruler)
  container.append(layer)
  const unprotect =
    options.injectStyles !== false ? protectHidden(layer) : undefined

  const rowSize = (i: number) =>
    fixed ? rowHeight : (options.getRowSize!(i) ?? rowHeight)

  // A list can add a row before it knows where the row starts.
  function rowStart(i: number, from = 0, fromTop = 0) {
    if (fixed) return i * rowHeight
    let first = i
    let top = options.getRowStart!(i)
    while (first > from && !(top > 0)) top = options.getRowStart!(--first)
    if (from ? !(top > 0) : !top) top = fromTop
    while (first < i) top += rowSize(first++)
    return top
  }
  let height = 0
  let warned = false
  let warnHidden = reaches ? warnHiddenInDev : undefined

  function totalSize() {
    height = count ? rowStart(count - 1) + rowSize(count - 1) : 0
    return height
  }

  function placeGroup(g: Group, prevEnd?: number) {
    const from = prevEnd === undefined ? 0 : g.first
    const top = rowStart(g.first, from, prevEnd)
    const last = g.first + g.count - 1
    const end = rowStart(last, g.first, top) + rowSize(last)
    if (!inFlow) g.el.style.top = top + "px"
    g.el.style.height = end - top + "px"
    return end
  }

  function placeGroups(list: Group[]) {
    let end: number | undefined
    for (const g of list) end = placeGroup(g, end)
  }

  function appendGroup(fragment: DocumentFragment, g: Group) {
    if (!nestGroups && !isRooted) {
      // Moving or detaching an absolutely positioned element in WebKit and
      // Chromium walks its siblings up to one in normal flow, so a long list
      // needs a few of those.
      const needsBreaks = isWebKit || (completeShown && groupSize === 1)
      if (needsBreaks && ++madeGroups % GROUPS_PER_BREAK === 0)
        fragment.append(doc.createElement(BREAK))
      return fragment.append(g.el)
    }
    const last = fragment.lastElementChild
    let parent = last?.shadowRoot ?? last
    if (!parent || parent.childElementCount >= groupsPerParent()) {
      const el = doc.createElement("div")
      if (isRooted) attachRoot(el)
      else el.setAttribute("hidden", "until-found")
      fragment.append(el)
      parent = el.shadowRoot ?? el
    }
    parent.append(g.el)
  }

  const groupsPerParent = () => (isRooted ? GROUPS_PER_ROOT : ROWS_PER_PARENT)

  function styleRoots() {
    rootSheet ??= new win.CSSStyleSheet()
    rootSheet.replaceSync(
      `${textLayerCss}${options.visibleText?.rootCss ?? ""}.fl-group{padding:inherit;${inFlow ? "position:relative;box-sizing:border-box" : "box-sizing:inherit"}}`,
    )
  }

  // Page styles for .fl-group land on the host, and its blocks inherit them.
  function attachRoot(host: HTMLElement) {
    host.className = "fl-group"
    // Firefox would list the host as an unnamed section.
    host.role = "none"
    host.style.display = "contents"
    const root = host.attachShadow({ mode: "open" })
    root.adoptedStyleSheets = [rootSheet!]
    root.addEventListener("beforematch", (event) => {
      onBeforeMatch(event)
      host.dispatchEvent(new win.Event("beforematch", { bubbles: true }))
    })
  }

  function hideParent(parent: Node) {
    while (parent !== layer) {
      const el = (
        isRooted ? (parent as ShadowRoot).host : parent
      ) as HTMLElement
      const outer = el.parentNode!
      if (!parent.firstChild) el.remove()
      else if (
        isRooted ||
        el.hidden ||
        el.querySelector(":scope > :not([hidden])")
      )
        return
      else el.setAttribute("hidden", "until-found")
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
    leaveIfNeeded(g)
    if (nestGroups && !shown.has(g)) {
      measureGroup(g)
      for (
        let parent = g.el.parentElement!;
        parent !== layer;
        parent = parent.parentElement!
      )
        parent.removeAttribute("hidden")
    }
    // A nested group is one row, cut as soon as it shows.
    if (completeShown && !nestGroups && needsSplit(g)) {
      drawHidden(g, true)
      if (!g.el.hasAttribute("hidden"))
        g.el.setAttribute("hidden", "until-found")
    } else {
      drawHidden(g, false)
      if (g.el.hasAttribute(hiddenAttribute))
        g.el.removeAttribute(hiddenAttribute)
    }
    if (!shown.has(g)) readGrid(g)
    shown.add(g)
    styleGrid(g)
  }

  // Firefox drops a match that starts where its row is cut from the one before,
  // so with a spacer in front of each row, rows start in their own nodes.
  const cellTexts = (text: string) =>
    placesAll
      ? (text.match(isWebKit ? /\n|\t?[^\t\n]+|\t/g : /[^\n]*\n|[^\n]+/g) ?? [
          "",
        ])
      : text.split(fixed ? /(?=\t)/ : /(?=[\t\n])/)

  const gridTabs = Array.from({ length: MAX_GRID_CELLS }, (_, c) =>
    c ? gridTab(codeOf(c)) : "",
  )

  function lineOf(
    text: RowText,
    { isGrid, cells }: Pick<Group, "isGrid" | "cells">,
  ): string {
    const parts = typeof text === "string" ? [text] : text
    let line = isGrid ? GRID_ROW : ""
    for (let c = 0; c < parts.length; c++) {
      let cell = parts[c]
      if (!fitsGrid(cell)) {
        cell = cleanCell(cell)
        if (!fitsGrid(cell)) hasOddCell = true
      }
      if (c) line += isGrid ? gridTabs[c] : "\t"
      line += cell
    }
    return isGrid ? line + missingCells(parts.length, cells) : line
  }

  const missingCells = (from: number, to: number) =>
    gridTab(MISSING_CELL).repeat(Math.max(0, to - from))

  const isLong = (rows: number) =>
    keepsGrid || rows * cellCount >= LONG_LIST_CELLS

  function readRows(
    first: number,
    n: number,
    inGrid = isGrid && isLong(count),
  ): Rows {
    hasOddCell = false
    let lines: string[] = []
    // A wider row can lower groupSize while its group fills.
    while (lines.length < Math.min(n, groupSize)) {
      const before = cellCount
      const text = textOf(first + lines.length)
      if (inGrid && !isGrid) return readRows(first, n, false)
      if (inGrid && before < cellCount)
        lines = lines.map((line) => line + missingCells(before, cellCount))
      lines.push(lineOf(text, { isGrid: inGrid, cells: cellCount }))
    }
    return inGrid && hasOddCell
      ? readRows(first, n, false)
      : { lines, inGrid, cells: cellCount }
  }

  function readGroups(first: number, n: number, total = count): Rows[] {
    const read: Rows[] = []
    for (let k = 0; k < n; k += read.at(-1)!.lines.length) {
      if (startGrid(total)) placeSteps(win.getComputedStyle(fontSample))
      read.push(readRows(first + k, n - k, isGrid && isLong(total)))
    }
    return read
  }

  function makeGroup(
    first: number,
    { lines, inGrid, cells }: Rows,
    total: number,
  ): Group {
    const hasCellNodes = isWebKit
      ? total * cellCount <= WEBKIT_CELL_NODES
      : placesAll && !completeShown
    const el = (inGrid ? gridTemplate : groupTemplate).cloneNode(
      true,
    ) as HTMLElement
    let body = el
    if (inGrid) {
      body = el.firstChild!.firstChild as HTMLElement
      const n = Math.ceil(GRID_CELLS / cells)
      breakLines(lines, 0, cells)
      for (let k = 0; k < lines.length; k += n)
        body.append(lines.slice(k, k + n).join(""))
    } else {
      const text = lines.join("\n")
      if (hasCellNodes) el.append(...cellTexts(text))
      else el.append(text)
    }
    const g: Group = {
      el,
      body,
      isGrid: inGrid,
      cells,
      first,
      count: lines.length,
      splitFrom: 0,
      splitRows: 0,
      hasStruts: false,
      holdsFind: false,
      hasCellNodes,
      lastShown: 0,
      measured: true,
    }
    if (cutAll) cutWhole(g)
    return g
  }

  function build() {
    while (ruler.nextSibling) ruler.nextSibling.remove()
    groups = []
    readTexts.clear()
    shown.clear()
    splitTotal = 0
    pinned = undefined
    pendingMatch = undefined
    oversized.clear()
    incomplete.clear()
    isGrid = hasTriedGrid = false
    countCells(1)
    startGrid(count)
    // Only Gecko has an empty vendor.
    isRooted =
      reaches &&
      !win.navigator.vendor &&
      groupSize > 1 &&
      (!selectable ||
        (!!options.visibleText &&
          "getComposedRanges" in win.Selection.prototype))
    if (isRooted) styleRoots()
    const fragment = doc.createDocumentFragment()
    for (let first = 0; first < count;) {
      const rows = readRows(first, count - first)
      // Wrapping rows need separate boxes. A hidden parent lets the browser skip
      // their layout together.
      if (!first)
        nestGroups =
          groupSize === 1 &&
          allCells === 1 &&
          !fixed &&
          !cutAll &&
          !placesAll &&
          reaches
      startGrid(count)
      const g = makeGroup(first, rows, count)
      groups.push(g)
      appendGroup(fragment, g)
      first += g.count
    }
    if (!nestGroups) placeGroups(groups)
    layer.style.height = totalSize() + "px"
    const hadGrid = canUseGrid
    readColumns()
    if (hadGrid && !canUseGrid) return build()
    layer.append(fragment)
  }

  function startGrid(rows: number) {
    if (hasTriedGrid || !canUseGrid || !isLong(rows)) return
    hasTriedGrid = true
    isGrid = hasGridStyle(win.getComputedStyle(fontSample))
    countCells(allCells)
    if (isGrid) fontSample.append(wideSample)
    return isGrid
  }

  function countCells(cells: number) {
    allCells = cells
    kept = Array.from({ length: cells }, (_, c) => c).filter(
      (c) => options.searchable?.[c] !== false,
    )
    cellCount = kept.length
    if (cellCount > maxGridCells) isGrid = false
    // Showing a row lays out its whole block, so wide rows go in smaller blocks.
    const sizeFor = (cells: number) =>
      Math.max(
        1,
        Math.floor(
          options.groupSize ?? Math.max(10, Math.min(100, cells / cellCount)),
        ) || 1,
      )
    groupSize = sizeFor(isGrid ? GRID_CELLS : 2000)
    plainSize = keepsGrid ? groupSize : sizeFor(2000)
    if (groupSize < 2) isGrid = false
    // Text as tall as its row makes the line taller than its strut.
    if (!fixed && groupSize > 1) layer.style.lineHeight = "0"
    const before = hiddenAttribute
    // Without beforematch, cutting cells after Find scrolls loses its highlight.
    if (
      !reaches &&
      !isApple &&
      fixed &&
      win.CSS?.supports?.("content-visibility", "auto")
    ) {
      const render = count > 0 && cellCount === 1 && !placesAll
      hiddenAttribute = render ? "aria-hidden" : "hidden"
      hiddenValue = render ? "true" : ""
    }
    groupTemplate = doc.createElement("div")
    groupTemplate.className = "fl-group"
    groupTemplate.setAttribute(hiddenAttribute, hiddenValue)
    gridTemplate = groupTemplate.cloneNode() as HTMLElement
    gridTemplate.className += " fl-grid"
    gridTemplate
      .appendChild(doc.createElement("flgrid"))
      .append(doc.createElement("flrows"))
    if (before !== hiddenAttribute)
      for (const { el } of groups)
        if (el.hasAttribute(before)) {
          el.removeAttribute(before)
          el.setAttribute(hiddenAttribute, hiddenValue)
        }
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
    if (!groupEl) return undefined
    for (const g of shown) if (g.el === groupEl) return g
    for (const g of groups) if (g.el === groupEl) return g
    return undefined
  }

  function textOf(i: number): RowText {
    const text = getText(i)
    if (typeof text === "string")
      return options.searchable?.[0] === false ? "" : text
    checkText(text, i)
    if ("nodeType" in text)
      throw new Error(
        "find-layer: getText can only return a node with the wrap option",
      )
    if (text.length > allCells) {
      countCells(text.length)
      // build() reads the columns before its groups are in the layer.
      if (groups[0]?.el.isConnected) alignColumns()
    }
    return options.searchable ? kept.map((c) => text[c] ?? "") : text
  }

  function heldText(i: number) {
    const g = groups[groupIndexOfRow(i)]
    let texts = readTexts.get(g)
    if (!texts) {
      const text = textNodes(g.body)
        .map((node) => node.data)
        .join("")
      texts = (g.isGrid ? replaceSeparators(text).slice(1) : text).split("\n")
      if (readTexts.size >= MAX_READ_GROUPS) readTexts.clear()
      readTexts.set(g, texts)
    }
    return trimEmptyCells(texts[i - g.first])
  }

  const latestText = (i: number) =>
    trimEmptyCells(
      [getText(i)]
        .flat()
        .filter((_, c) => options.searchable?.[c] !== false)
        .map((cell) => cleanCell(cell ?? ""))
        .join("\t"),
    )

  const paddingOf = (c: number) =>
    typeof cellPadding === "number" ? cellPadding : (cellPadding[c] ?? 0)

  function readColumns() {
    setExtraWidth(overflowWidth())
    const style = win.getComputedStyle(fontSample)
    const { direction, width } = style
    isRtl = direction === "rtl"
    // The sample's width follows the font, and is "auto" while the list is hidden.
    if (textStyle !== (textStyle = direction + width))
      for (const g of groups) g.measured = false
    layer.classList.toggle("fl-rtl", isRtl)
    let edges: number[]
    if (allCells < 2) edges = []
    else if (columns !== undefined && typeof columns !== "string") {
      const base = columns[0] ?? 0
      edges = columns.map((x) => x - base)
    } else {
      ruler.style.marginInlineEnd = extraWidth
        ? container.clientWidth - rowWidth() + "px"
        : "0"
      ruler.style.gridTemplateColumns =
        columns ?? `repeat(${allCells}, minmax(0, 1fr))`
      while (ruler.childElementCount <= allCells)
        ruler.append(doc.createElement("i"))
      while (ruler.childElementCount > allCells + 1)
        ruler.lastElementChild!.remove()
      const kids = Array.from(ruler.children).slice(1) as HTMLElement[]
      const startOf = (k: HTMLElement) =>
        isRtl ? -k.offsetLeft - k.offsetWidth : k.offsetLeft
      const base = startOf(kids[0])
      edges = kids.map((k) => startOf(k) - base)
    }
    // The groups start at the first kept cell's text. The layer and the ruler
    // keep the list's width, so a resize never resizes them again from here.
    const starts = kept.map(
      (c) => (edges[Math.min(c, edges.length - 1)] ?? 0) + paddingOf(c),
    )
    const offset = placesAll ? 0 : (starts[0] ?? 0)
    layer.style.setProperty(
      "--fl-left",
      offset ? (isRtl ? -offset : offset) + "px" : "",
    )
    columnEdges = starts.map((x) => x - offset)
    if (isGrid) placeSteps(style)
  }

  function overflowWidth() {
    const width = container.scrollWidth - container.clientWidth
    // Both widths are rounded, so a pixel isn't overflow.
    return width > 1 ? width : 0
  }

  // Without paint containment, blocks can reach past the layer. Its layout
  // containment still keeps them from adding to the list's scroll range.
  function setExtraWidth(width: number) {
    if (width === extraWidth) return
    extraWidth = width
    layer.style.contain = width ? "size layout style" : ""
    layer.style.setProperty("--fl-extra", width ? -width + "px" : "")
  }

  function coverWideRows() {
    const width = overflowWidth()
    if (width > extraWidth) fitExtraWidth(width)
    clearTimeout(coverTimer)
    coverTimer = undefined
    queueFit()
  }

  function queueFit() {
    if (coverTimer !== undefined) {
      needsRefit = true
      return
    }
    coverTimer = setTimeout(() => {
      coverTimer = undefined
      if (needsRefit) {
        needsRefit = false
        queueFit()
      }
      const width = overflowWidth()
      if (destroyed || width === extraWidth) return
      fitExtraWidth(width)
      sync()
    }, COVER_SETTLE_MS)
  }

  function fitExtraWidth(width: number) {
    if (width === extraWidth) return
    setExtraWidth(width)
    alignColumns()
  }

  function rowWidth() {
    const rows = Array.from(container.children).filter((el) => el !== layer)
    // Some virtualizers put their rows in a wrapper as wide as the list.
    if (rows.length === 1 && count > 1) rows.push(...rows[0].children)
    const widths = rows.map((el) => (el as HTMLElement).offsetWidth || 0)
    return Math.max(container.clientWidth, ...widths)
  }

  const hasGridStyle = (style: CSSStyleDeclaration) =>
    style.direction !== "rtl" &&
    /^(start|left|)$/.test(style.textAlign) &&
    !parseFloat(style.letterSpacing)

  // A glyph too wide for its line wraps each cell into the next CSS column.
  function placeSteps(style: CSSStyleDeclaration) {
    addFonts(doc)
    const wide = parseFloat(win.getComputedStyle(wideSample).width)
    if (!(wide >= 0)) return
    const { devicePixelRatio } = win
    const unit = 64 * devicePixelRatio
    const size = Math.round((wide / WIDE_EMS) * unit) / unit
    const edges = columnEdges.map((x, c) => appSteps[c] ?? x)
    const back = Math.ceil(Math.max(0, ...edges.map((x, c) => c - x)))
    // Chromium can cut an advance down to a whole device pixel.
    const nudge = 0.3 / devicePixelRatio
    const widths = edges
      .slice(0, maxGridCells)
      .map((x, c) => x - c + back + nudge)
    const widest = Math.max(...widths)
    if (
      size < 0.8 * parseFloat(style.fontSize) ||
      widest > Math.min(MAX_STEP_EMS * size, MAX_GLYPH / devicePixelRatio)
    )
      canUseGrid = false
    isGrid = canUseGrid && hasGridStyle(style)
    if (!isGrid) return
    if (placesAll)
      for (let c = widths.length; c < MAX_GRID_CELLS; c++)
        widths[c] = 2 ** (c - maxGridCells) / 2 + nudge
    const own = style.fontVariationSettings
    const steps = stepsOf(widths.map((width) => width / size))
    const next = [
      ["--fl-font", "fl-step," + style.fontFamily],
      ["--fl-steps", (own === "normal" ? steps : [own, ...steps]).join()],
      ["--fl-back", wide + back + "px"],
    ]
    if (next.join() === gridStyle.join()) return
    gridStyle = next
    for (const g of shown) styleGrid(g)
  }

  // Setting these on the layer would restyle every block.
  function styleGrid(g: Group) {
    if (!g.isGrid || g.gridStyle === gridStyle) return
    g.gridStyle = gridStyle
    for (const [name, value] of [
      ...gridStyle,
      ["--fl-n", g.cells > 1 ? g.cells + "" : "auto"],
    ])
      g.el.style.setProperty(name, value)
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
        const c = breakAt(g, data, k)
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

  // Screen readers get the plain text of a block that Find keeps uncut.
  function readGrid(g: Group) {
    if (keepsGrid || !g.isGrid) return
    g.el.dataset.read = replaceSeparators(g.body.textContent!).slice(1)
    g.body.parentElement!.ariaHidden = "true"
  }

  function addMissingCells(g: Group) {
    const more = missingCells(g.cells, cellCount)
    ;(g.body.lastChild as Text).appendData(more)
    const breaks = gridBreaks(g).filter(({ isRow }) => isRow)
    for (let k = breaks.length - 1; k > 0; k--) {
      const { node, offset } = breaks[k]
      node.insertData(offset, more)
    }
    g.cells = cellCount
    g.gridStyle = undefined
    if (shown.has(g)) styleGrid(g)
  }

  const canFitGrid = (g: Group, texts: string[][]) =>
    !g.isGrid || (isGrid && texts.flat().every(fitsGrid))

  function fitGrid(g: Group, texts: string[][]) {
    if (!canFitGrid(g, texts)) leaveGrid(g)
    else if (g.isGrid && texts.some((cells) => cells.length > g.cells))
      addMissingCells(g)
  }

  // Chromium calls a selection that ends in a shadow root collapsed outside it.
  function isSelected(inner: Node | null | undefined) {
    let node = hasNoSelection ? null : inner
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
  function leaveIfNeeded(g: Group) {
    if (!g.isGrid) return
    const isRead = !keepsGrid && !shown.has(g)
    if (
      !isGrid ||
      (isRead
        ? !areEditsSlow(100)
        : [g.el.previousSibling, g.el, g.el.nextSibling].some(isSelected) &&
          !areEditsSlow(keepsGrid ? 20 : 100))
    )
      return leaveGrid(g)
  }

  function onSelect() {
    if ([...shown].filter(leaveIfNeeded).length) syncSelected()
    else paintSelectionInView()
  }

  function cutRow(row: number) {
    const g = groups[groupIndexOfRow(row)]
    const spacers: Spacer[] = []
    layoutRows(g, row - g.first, row - g.first, spacers)
    measureSpacers(spacers)
  }

  function syncSelected() {
    const row = rowOfSelection()
    if (row !== undefined) cutRow(row)
    sync()
  }

  const selectedGrids = () =>
    [...shown].filter((g) => g.isGrid && isSelected(g.el))

  // Chromium marks every highlighted range again on each change.
  function paintSelectionInView() {
    if (!canUseGrid) return
    const selected = selectedGrids()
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
    for (const range of painted) highlight.delete(range)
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

  function selectedCells(g: Group) {
    const range = partOf(g.el, selectedRange(doc.getSelection()!))
    const { startContainer, startOffset, endContainer, endOffset } = range
    const out: StaticRangeInit[] = []
    const last = Math.min(rowsInView[1], g.first + g.count - 1)
    for (let i = Math.max(rowsInView[0], g.first); i <= last; i++)
      for (const { node, start, end } of rowSpan(g, i - g.first)?.cells ?? []) {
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

  function alignColumns() {
    const before = columnEdges.join()
    readColumns()
    if (!visibleText && columnEdges.join() === before) return
    if (visibleText) placeSpacers(shownSpacers())
    else for (const g of groups) if (g.splitRows) placeSpacers(spacersIn(g.el))
    if (isWebKit) for (const g of shown) if (keepsWhole(g)) layoutUncutGroup(g)
  }

  // The cells of row j, as spans of text nodes, plus where the row starts
  // (its newline, or the group's start) and ends.
  function rowSpan(
    g: Group,
    j: number,
  ): { start: Pos; end: Pos; cells: CellSpan[] } | undefined {
    const texts = textNodes(g.body)
    if (!texts.length) return undefined
    const rowBreak = rowBreakOf(g)
    const lead = g.isGrid ? 1 : 0
    const textAt = (data: string, at: number) =>
      g.isGrid ? data.indexOf(GRID_TEXT, at) + 1 : at + 1
    let ti = 0
    let k = -1
    // Firefox copies the text on every read of a node's data.
    let read = texts[0].data
    for (let left = g.isGrid ? j + 1 : j; left > 0;) {
      k = read.indexOf(rowBreak, k + 1)
      if (k >= 0) left--
      else if (!texts[++ti]) return undefined
      else read = texts[ti].data
    }
    let node = texts[ti]
    let cellStart = k < 0 ? 0 : textAt(read, k)
    const start: Pos = { node, offset: Math.max(0, k - lead) }
    const cells: CellSpan[] = []
    for (;;) {
      const data = read
      let p = cellStart
      while (p < data.length && !breakAt(g, data, p)) p++
      const next = p === data.length ? texts[++ti] : undefined
      const end: Pos = next ? { node: next, offset: 0 } : { node, offset: p }
      if (next) read = next.data
      const c = breakAt(g, read, end.offset)
      // An empty start of a cell at the end of a node belongs to the next node.
      if (!next || p > cellStart || c)
        cells.push({ node, start: cellStart, end: p })
      if (c === NEWLINE || (!next && p === data.length))
        return { start, end, cells }
      node = end.node
      cellStart = c === TAB ? textAt(read, end.offset) : end.offset
    }
  }

  // Uses only splitText() and element inserts, which keep live ranges, so the
  // find bar's match and the selection survive. Cuts go before each tab: a range
  // that starts at a cut stays in the earlier node, which Firefox's index misses.
  function splitRows(g: Group, a: number, b: number, spacers: Spacer[]) {
    if (g.isGrid) return
    a = Math.max(0, a)
    b = Math.min(g.count - 1, b)
    const wantStruts = !fixed && !g.hasStruts
    if (cellCount < 2 && !wantStruts && !placesAll) return
    let isRowStart = placesAll
    let row = 0
    let cell = 0
    const cuts: {
      node: Text
      offset: number
      row: number
      cell: number
    }[] = []
    outer: for (let node = g.body.firstChild; node; node = node.nextSibling) {
      if (node.nodeType !== 3) {
        if ((node as Spacer)._cell === 0) isRowStart = false
        continue
      }
      const text = node as Text
      const data = text.data
      for (let k = 0; k < data.length; k++) {
        const c = data.charCodeAt(k)
        if (isRowStart) {
          if (row >= a && row <= b)
            cuts.push({ node: text, offset: k, row, cell: 0 })
          isRowStart = false
        }
        if (c === NEWLINE) {
          isRowStart = placesAll
          row++
          cell = 0
          if (row > b && !wantStruts) break outer
          if (wantStruts && (k > 0 || !isElement(text.previousSibling, STRUT)))
            cuts.push({ node: text, offset: k, row, cell: -1 })
        } else if (c === TAB) {
          cell++
          if (
            row >= a &&
            row <= b &&
            (k > 0 || !isElement(text.previousSibling, SPACER))
          )
            cuts.push({ node: text, offset: k, row, cell })
        }
      }
    }
    const sel = isWebKit && cuts.length ? doc.getSelection() : null
    let range: Range | undefined
    let backwards = false
    if (sel?.rangeCount) {
      const composed = shadowSelection(sel)
      range = composed ? doc.createRange() : sel.getRangeAt(0)
      if (composed) {
        range.setStart(composed.startContainer, composed.startOffset)
        range.setEnd(composed.endContainer, composed.endOffset)
      }
      backwards = composed
        ? sel.direction === "backward"
        : sel.anchorNode === range.endContainer &&
          sel.anchorOffset === range.endOffset
      if (
        range.collapsed ||
        !g.el.contains(range.startContainer) ||
        !g.el.contains(range.endContainer)
      )
        range = undefined
    }
    for (let i = cuts.length - 1; i >= 0; i--) {
      const cut = cuts[i]
      const tail = cut.offset > 0 ? cut.node.splitText(cut.offset) : cut.node
      if (cut.cell >= 0) {
        const spacer = doc.createElement("b") as unknown as Spacer
        spacer.className = SPACER
        if (isWebKit) spacer.style.display = "inline-block"
        spacer._cell = cut.cell
        spacer._width = 0
        spacer._drawsTab = false
        g.body.insertBefore(spacer, tail)
        // An empty first cell has no text node of its own to fill later.
        const next = spacer.previousSibling
        if (!cut.cell && isElement(next, SPACER)) {
          const empty = next.previousSibling as Text | null
          if (empty?.nodeType === 3 && !empty.length) empty.before(spacer)
          else next.before(spacer, doc.createTextNode(""))
        }
        if (cut.cell && !spacer.previousSibling) spacer.before("")
        spacers.push(spacer)
        if (fixed && cut.cell === firstCell) {
          g.splitRows++
          splitTotal++
        }
      } else {
        g.body.insertBefore(makeStrut(g.first + cut.row - 1), tail)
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
        sel.setBaseAndExtent(
          anchor,
          backwards ? endOffset : startOffset,
          focus,
          backwards ? startOffset : endOffset,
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

  // Browsers order right-to-left cells together across a tab, so the spacers
  // beside them hold a direction mark. WebKit then draws the tab one space
  // wide, unless left-to-right text follows it.
  function markDirection(spacer: Spacer) {
    const before = (spacer.previousSibling as Text | null)?.data ?? ""
    const after = (spacer.nextSibling as Text | null)?.data ?? ""
    const next = after.split("\n", 1)[0]
    const hasMark =
      isRtl ||
      RTL_TEXT.test(next) ||
      RTL_TEXT.test(before.slice(before.lastIndexOf("\n") + 1))
    spacer._drawsTab =
      hasMark && spacer._cell > 0 && (isRtl || RTL_TEXT.test(next.charAt(1)))
    if (spacer.classList.contains(BIDI) === hasMark) return
    spacer.classList.toggle(BIDI, hasMark)
    if (isWebKit) spacer.style.display = hasMark ? "" : "inline-block"
  }

  // A spacer's margin moves the next cell to its column. All widths are
  // read first, then all margins written, so layout runs once.
  function measureSpacers(spacers: Spacer[]) {
    if (!spacers.length) return
    const range = doc.createRange()
    for (const spacer of spacers) markDirection(spacer)
    const scale = scaleOf(container, "width")
    let tabWidth = 0
    // A tab that starts its block measures zero.
    const drawsTab =
      isWebKit &&
      spacers.find((spacer) => spacer._drawsTab && spacer.previousSibling)
    if (drawsTab) {
      range.setStart(drawsTab.nextSibling!, 0)
      range.setEnd(drawsTab.nextSibling!, 1)
      tabWidth = range.getBoundingClientRect().width / scale
    }
    let inset = 0
    if (isWebKit) {
      const style = win.getComputedStyle(spacers[0].parentElement!)
      inset =
        parseFloat(style.paddingInlineStart) +
        parseFloat(style.borderInlineStartWidth)
    }
    for (const spacer of spacers) {
      if (!spacer._cell) continue
      if (isWebKit) {
        // A range starting after a tab can miss part of WebKit's inline advance.
        const start = (
          spacer._cell === firstCell
            ? spacer.parentElement!
            : spacer.previousElementSibling!
        ) as Spacer
        const from = start.getBoundingClientRect()
        const to = spacer.getBoundingClientRect()
        spacer._width =
          (isRtl ? from.right - to.right : to.left - from.left) / scale -
          (parseFloat(spacer.style.marginInlineStart) || 0) +
          (spacer._drawsTab ? tabWidth : 0) -
          (start._drawsTab ? tabWidth : 0) -
          (spacer._cell === firstCell ? inset : 0)
        continue
      }
      const text = spacer.previousSibling as Text | null
      if (text?.nodeType !== 3) continue
      const data = text.data
      const nl = data.lastIndexOf("\n")
      range.setStart(
        text,
        nl >= 0 ? nl + 1 : data.charCodeAt(0) === TAB ? 1 : 0,
      )
      range.setEnd(text, data.length)
      spacer._width = range.getBoundingClientRect().width / scale
    }
    if (columnEdges.length) placeSpacers(spacers, true)
  }

  function placeSpacers(spacers: Spacer[], isMeasured = false) {
    if (visibleText) visibleText.place(spacers, isMeasured)
    else for (const spacer of spacers) placeSpacer(spacer)
  }

  function placeSpacer(spacer: Spacer) {
    const c = spacer._cell
    const left = columnEdges[Math.min(c, columnEdges.length - 1)] ?? 0
    const prevLeft = columnEdges[Math.min(c - 1, columnEdges.length - 1)] ?? 0
    spacer.style.marginInlineStart = left - prevLeft - spacer._width + "px"
  }

  function spacersIn(root: ParentNode): Spacer[] {
    return Array.from(
      root.querySelectorAll("." + SPACER),
    ) as unknown as Spacer[]
  }

  function shownSpacers(): Spacer[] {
    return groups.flatMap((g) => {
      if (shown.has(g)) return spacersIn(g.el)
      g.measured = false
      return []
    })
  }

  function mergeGroup(g: Group) {
    if (!g.splitRows && !g.hasStruts) return
    if (isWebKit && g.el.matches(":target")) return
    for (let node = g.body.firstChild; node;) {
      const next = node.nextSibling
      if (node.nodeType === 1) node.remove()
      node = next
    }
    // Normalizing and then cutting again drops Blink's current highlight.
    if (!g.hasCellNodes && (!oversized.has(g) || !findGroups.has(g)))
      g.body.normalize()
    splitTotal -= g.splitRows
    g.splitRows = 0
    g.splitFrom = 0
    g.hasStruts = false
  }

  function needsSplit(g: Group): boolean {
    return (
      !g.isGrid &&
      (((cellCount > 1 || placesAll) && g.splitFrom < g.count) ||
        (!fixed && !g.hasStruts))
    )
  }

  function cutTextNodes(g: Group) {
    if (!g.hasCellNodes) return
    for (const node of textNodes(g.el)) {
      let rest = node
      for (const text of cellTexts(node.data).slice(0, -1))
        rest = rest.splitText(text.length)
    }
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
    if (g.isGrid) placeGrid(g, true)
    else for (const spacer of spacersIn(g.el)) spacers.push(spacer)
  }

  function placeGrid(g: Group, isAgain?: boolean) {
    if (g.isGrid)
      visibleText?.placeRows(g.first, g.first + g.count - 1, isAgain)
  }

  function splitAll(g: Group, spacers: Spacer[]) {
    if (!needsSplit(g)) return
    splitRows(g, 0, g.count - 1, spacers)
    g.splitFrom = g.count
    incomplete.delete(g)
  }

  function keepsWhole(g: Group): boolean {
    return !g.hasCellNodes && (g.holdsFind || g.el.matches(":target"))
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
    if (
      !isIOS ||
      g.hasCellNodes ||
      t - lastRevealAt >= STEP_SETTLE_MS ||
      !needsSplit(g)
    )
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
    if (hasNoSelection) return null
    const sel = doc.getSelection()
    if (!sel || !sel.rangeCount || !sel.anchorNode) return null
    const node = shadowSelection(sel)?.startContainer ?? sel.anchorNode
    const el = node.nodeType === 1 ? (node as Element) : node.parentElement
    return el?.closest(".fl-group") ?? null
  }

  // Timed in the same tree: Firefox only visits the ranges there. A root holds
  // few of them, so one removal there would be too short for its coarse clock.
  function isRemovalSlow(parent: Node, times = 1): boolean {
    const nodes = Array.from({ length: times }, () =>
      parent.appendChild(doc.createTextNode("")),
    )
    const t = now()
    for (const node of nodes) node.remove()
    return now() - t > 0.5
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
      if (isRemovalSlow(ruler)) {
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
        if (isRooted && isRemovalSlow(g.el.parentNode!, 10)) {
          retryMerge(5000)
          return
        }
        mergeGroup(g)
        if (deadline && deadline.timeRemaining() < 4) break
      }
      if (splitTotal > maxSplitRows) retryMerge(1000)
    }
    if (typeof win.requestIdleCallback === "function")
      win.requestIdleCallback(run, { timeout: 5000 })
    else setTimeout(run, 300)
  }

  const viewport = () =>
    viewportOf(
      container,
      layer,
      isWindow ? undefined : (scrollElement as HTMLElement),
      win,
    )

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

  function onKeyDown(e: KeyboardEvent) {
    // Chromium can deliver a key before the selectionchange that precedes it.
    onSelect()
    // Blink keeps its match private and skips beforematch for visible text.
    if (
      e.key === "F3" ||
      ((e.ctrlKey || e.metaKey) && !e.altKey && /^[fg]$/i.test(e.key))
    ) {
      for (const g of shown) findGroups.add(g)
    }
  }

  // Keys can arrive faster than the scroll events that draw the next rows.
  function drawNear(row: number) {
    const from = groupIndexOfRow(Math.max(0, row - 1))
    const to = groupIndexOfRow(Math.min(count - 1, row + 1))
    const spacers: Spacer[] = []
    for (const g of groups.slice(from, to + 1)) {
      showGroup(g)
      ensureMeasured(g, spacers)
      layoutRows(g, row - 1 - g.first, row + 1 - g.first, spacers)
    }
    measureSpacers(spacers)
  }

  function onSelectKey(e: KeyboardEvent) {
    if (e.defaultPrevented || !e.shiftKey || !/^(Arrow|Home|End)/.test(e.key))
      return
    const root = layer.getRootNode() as Document
    const sel = root.getSelection?.() ?? doc.getSelection()
    const { focusNode } = sel!
    const g = focusNode && groupOfNode(focusNode)
    if (!g) return
    if (!g.isGrid) return drawNear(rowOf(focusNode, sel!.focusOffset)!)
    if (sel!.isCollapsed) return
    if (!extender.tryMove(e, sel!))
      leaveGrids(shown.has(g) ? [g] : [g, ...shown])
    sync()
  }

  function sync() {
    if (destroyed || !groups.length) return
    placeFrom(staleFrom)
    staleFrom = Infinity
    coverWideRows()
    const view = viewport()
    // Rounding each block at fractional zoom can add up to a whole row.
    if (
      inFlow &&
      ((layer.currentCSSZoom || 1) !== 1 ||
        !Number.isInteger(win.devicePixelRatio))
    ) {
      inFlow = false
      layer.classList.remove("fl-flow")
      if (isRooted) styleRoots()
      placeGroups(groups)
    }
    if (!warned) {
      // Chromium can't scroll Find past 2 ** 24 device pixels, so zoom and
      // high-density displays both lower the limit in CSS pixels.
      const el = scrollElement as HTMLElement
      const zoom = isWindow ? 1 : el.currentCSSZoom || 1
      const scroll = isWindow ? win.scrollY : el.scrollTop * zoom
      const start = scroll - view.top * view.scale * zoom
      const end = start + height * (layer.currentCSSZoom || 1)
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
    rowsInView = [a, b]
    if (pinned && pinned.first + pinned.count > a && pinned.first <= b)
      pinned = undefined
    const t = now()
    hasNoSelection = !doc.getSelection()?.rangeCount
    const spacers: Spacer[] = []
    const inWindow = new Set(
      groups.slice(groupIndexOfRow(a), groupIndexOfRow(b) + 1),
    )
    // Setting the attribute on a focused block would blur it.
    const focused = (layer.getRootNode() as Document | ShadowRoot).activeElement
    if (completeShown)
      for (const g of shown)
        if (g.el === focused) {
          leaveIfNeeded(g)
          splitAll(g, spacers)
        }
    if (isGrid && visibleText) {
      for (const g of inWindow) {
        shown.add(g)
        ensureMeasured(g, spacers)
      }
      visibleText.placeRows(a, b)
    }
    for (const g of inWindow) {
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
        showGroup(g)
        if (needsSplit(g)) incomplete.add(g)
      }
    }
    measureSpacers(spacers)
    hasNoSelection = false
    for (const g of oversized) if (canRebuild(g)) rebuildGroup(g)
    scheduleComplete()
    scheduleMerge()
    paintSelectionInView()
    const hidden = warnHidden && groups.find((g) => !shown.has(g))
    if (hidden) {
      warnHidden!(hidden.el)
      warnHidden = undefined
    }
  }

  function onScroll() {
    lastScrollAt = now()
    const view = viewport()
    sync()
    // After a jump, Firefox can pick its scroll anchor before the app draws its
    // rows, and keep it. Being the anchor for a moment makes it pick again.
    if (Math.abs(view.top - lastTop) > view.height) {
      layer.style.overflowAnchor = "auto"
      // Reading the view lays out the page.
      viewport()
      layer.style.overflowAnchor = ""
    }
    lastTop = view.top
  }

  function groupOfNode(node: Node) {
    return groupOfElement(
      node.nodeType === 1 ? (node as Element) : node.parentElement,
    )
  }

  function rowOf(node: Node, offset = 0): number | undefined {
    const g = groupOfNode(node)
    if (!g) return undefined
    if (node !== g.el && node.contains(g.body)) return g.first
    let row = 0
    for (let n = g.body.firstChild; n; n = n.nextSibling) {
      if (n.nodeType !== 3) {
        if (n === node) break
        continue
      }
      const { data } = n as Text
      row += breaksIn(n === node ? data.slice(0, offset) : data, rowBreakOf(g))
      if (n === node) break
    }
    if (g.isGrid) row = Math.max(0, row - 1)
    return g.first + Math.min(row, g.count - 1)
  }

  function webKitShadowRoot() {
    if (!isWebKit) return
    const root = layer.getRootNode()
    return root instanceof win.ShadowRoot ? root : undefined
  }

  function shadowSelection(sel: Selection) {
    // WebKit retargets both selection endpoints to the host's parent.
    return isRooted || webKitShadowRoot() ? composedRange(sel) : undefined
  }

  function rowOfSelection(): number | undefined {
    const sel = doc.getSelection()
    if (!sel || !sel.rangeCount) return undefined
    const composed = shadowSelection(sel)
    if (rowOf(composed?.startContainer ?? sel.anchorNode!) === undefined)
      return undefined
    const range = composed ?? sel.getRangeAt(0)
    return rowOf(range.startContainer, range.startOffset)
  }

  // Added last on every copy, so the app's own handlers run first.
  function queueCopy() {
    win.removeEventListener("copy", onCopy)
    win.addEventListener("copy", onCopy)
  }

  const shadowRoots = () =>
    [
      layer.getRootNode(),
      ...(isRooted ? Array.from(layer.children, (el) => el.shadowRoot) : []),
    ].filter((root) => root instanceof win.ShadowRoot)

  // Firefox reports a selection across the blocks' shadow roots only here.
  const composedRange = (sel: Selection): StaticRange | undefined =>
    sel.getComposedRanges?.({ shadowRoots: shadowRoots() })[0]

  const selectedRange = (sel: Selection): AbstractRange =>
    composedRange(sel) ?? sel.getRangeAt(0)

  function onDragStart({ dataTransfer }: DragEvent) {
    if (!dataTransfer || !selectedGrids().length) return
    for (const type of ["text/plain", "text/html"]) {
      const text = dataTransfer.getData(type)
      if (text) dataTransfer.setData(type, replaceSeparators(text))
    }
  }

  function leaveGridsBrowserCopies() {
    onSelect()
    const selected = selectable ? [] : selectedGrids()
    if (!selected.length) return
    const { startContainer, endContainer } = selectedRange(doc.getSelection()!)
    if (!layer.contains(startContainer) || !layer.contains(endContainer))
      leaveGrids(selected)
  }

  function leaveGrids(selected: Group[]) {
    if (selected.filter(leaveGrid).length) syncSelected()
  }

  function onCopy(event: ClipboardEvent) {
    const sel = doc.getSelection()
    const { clipboardData } = event
    const target = event.composedPath()[0] as Element
    if (event.defaultPrevented || !clipboardData || sel?.rangeCount !== 1)
      return
    if (target.matches?.(FIELDS)) return
    const range = selectedRange(sel)
    const first = groupOfNode(range.startContainer)
    const last = groupOfNode(range.endContainer)
    if (!first && !last && isBlank(sel)) return event.preventDefault()
    if (!first || !last) return
    const crossesRoots = isRooted && first.el.parentNode !== last.el.parentNode
    const hasGrid = selectedGrids().length > 0
    const text =
      crossesRoots || hasGrid
        ? textBetween(range, first, last)
        : selectedText(sel)
    if (!hasGrid && !/[\t\n]/.test(text)) return
    clipboardData.setData("text/plain", text.replace(/\xa0/g, " "))
    event.preventDefault()
  }

  function isBlank(sel: Selection) {
    if (sel.isCollapsed || sel.rangeCount > 1) return false
    const range = sel.getRangeAt(0)
    if (!range.intersectsNode(container) || range.intersectsNode(layer))
      return false
    // The text leaves out shadow roots, and a closed one can't be seen.
    const hasContent = (el: Element) =>
      el.matches(CONTENT) || !!el.shadowRoot || /^(?!fl-).+-/.test(el.localName)
    const root = container.getRootNode() as ParentNode
    return (
      !/[^\r\n]/.test(sel.toString()) &&
      !Array.from(root.querySelectorAll("*")).some(
        (el) => hasContent(el) && range.intersectsNode(el),
      )
    )
  }

  function selectedText(sel: Selection) {
    const { textTransform } = layer.style
    // Chromium's toString() applies text-transform, but its own copy doesn't.
    if (!isWebKit && win.getComputedStyle(layer).textTransform !== "none")
      layer.style.textTransform = "none"
    const text = sel.toString()
    layer.style.textTransform = textTransform
    return text
  }

  // Firefox's toString() is empty for a selection across shadow roots.
  function textBetween(range: AbstractRange, first: Group, last: Group) {
    return groups
      .slice(groups.indexOf(first), groups.indexOf(last) + 1)
      .filter((g) => shown.has(g))
      .map((g) => textIn(g.el, range))
      .join("\n")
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
    // The scroller's scale is rounded, so the second pass corrects a long jump.
    for (let pass = 0; pass < 2; pass++) {
      const view = viewport()
      scrollBy(
        (rowStart(i) - (view.height - rowSize(i)) / 2 - view.top) * view.scale,
      )
      if (view.scale === 1) break
    }
  }

  // Centering a row taller than the view can push its match out of view.
  function showMatchInTallRow() {
    const box = doc.getSelection()!.getRangeAt(0).getBoundingClientRect()
    const scroller = isWindow ? undefined : (scrollElement as HTMLElement)
    const [top, bottom] = viewEdgesOf(scroller, win)
    if (box.top < top || box.bottom > bottom)
      scrollBy(
        (box.top + box.bottom - top - bottom) /
          2 /
          scrollerScale(layer, scroller),
      )
  }

  function matchIn(g: Group): AbstractRange | undefined {
    const sel = doc.getSelection()
    if (!sel?.rangeCount) return
    const range = shadowSelection(sel) ?? sel.getRangeAt(0)
    if (
      range.collapsed ||
      !g.el.contains(range.startContainer) ||
      !g.el.contains(range.endContainer)
    )
      return
    return range
  }

  function selectedMatch(g: Group): number | undefined {
    return matchIn(g) && rowOfSelection()
  }

  function scrollToMatch(g: Group) {
    if (destroyed || !g.el.isConnected) return
    if (isWebKit && pendingMatch !== g) return
    const row = selectedMatch(g)
    if (row === undefined) return
    pendingMatch = undefined
    // WebKit can get here before its rows are cut, so the word's place isn't final.
    if (!isWebKit && rowSize(row) > viewport().height) showMatchInTallRow()
    else if (!rowInView(row)) scrollToRow(row)
    if (!isWebKit || isWindow) return
    // Virtua and Lit scroll the list a moment later.
    win.requestAnimationFrame(() => {
      const match = matchIn(g)
      if (match) scrollAround(scrollElement as HTMLElement, match, win)
    })
  }

  function onSelectionChange() {
    if (!isWebKit) {
      if (nestGroups) clearGhostSelection(doc)
      const row = win.navigator.vendor ? undefined : rowOfSelection()
      // Firefox scrolls to a match right after this, so it has to be in its column.
      if (row !== undefined && shown.has(groups[groupIndexOfRow(row)]))
        cutRow(row)
      onSelect()
      return
    }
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
    coverWideRows()
    if (nestGroups) measureGroup(g)
    if (completeShown) findGroups = new WeakSet([g])
    lastRevealAt = now()
    pinned = g
    leaveIfNeeded(g)
    const wasShown = shown.has(g)
    if (!wasShown) readGrid(g)
    shown.add(g)
    styleGrid(g)
    g.lastShown = lastRevealAt
    const row = selectedMatch(g)
    // WebKit scrolls before revealing (304174), so cells are placed while the
    // block is still hidden. An uncut block stays intact through dispatch.
    if (isWebKit) {
      pendingMatch = g
      g.holdsFind = isIOS
      if (g.hasCellNodes) {
        drawHidden(g, true)
        const spacers: Spacer[] = []
        ensureMeasured(g, spacers)
        splitAll(g, spacers)
        measureSpacers(spacers)
      } else layoutUncutGroup(g)
      onReveal?.({ row, groupStart: g.first, groupCount: g.count })
      win.requestAnimationFrame(() => scrollToMatch(g))
      return
    }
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
    placeGrid(g)
    if (!wasShown) onReveal?.({ row, groupStart: g.first, groupCount: g.count })
    win.requestAnimationFrame(() => scrollToMatch(g))
  }

  function shiftGroups(from: number, delta: number) {
    for (let k = from; k < groups.length; k++) groups[k].first += delta
  }

  function update(index: number) {
    if (index < 0 || index >= count) return
    readTexts.clear()
    const g = groups[groupIndexOfRow(index)]
    const wasGrid = [isGrid, g.isGrid]
    const text = [textOf(index)].flat()
    const next = text.map(cleanCell)
    fitGrid(g, [next])
    while (g.isGrid && next.length < g.cells) next.push("")
    const moved = alignsCells && !placesAll && alignCells(g, index, next)
    const span = rowSpan(g, index - g.first)
    if (!span) return
    const remeasure: Spacer[] = moved || []
    let hasRtl = false
    for (let c = span.cells.length - 1; c >= 0; c--) {
      const cell = span.cells[c]
      if (c > 0 && c >= next.length) {
        const before = cell.node.previousSibling
        if (cell.start === 1 && isElement(before, SPACER)) {
          before.remove()
          if (!g.hasStruts && c === firstCell) {
            g.splitRows--
            splitTotal--
          }
        }
        cell.node.deleteData(cell.start - 1, cell.end - cell.start + 1)
        if (!cell.node.length && cell.node !== span.cells[c - 1].node)
          cell.node.remove()
        continue
      }
      const code = c < text.length ? codeOf(c) : MISSING_CELL
      if (g.isGrid && c && cell.node.data[codeAt(cell)] !== code)
        cell.node.replaceData(codeAt(cell), 1, code)
      const old = cell.node.substringData(cell.start, cell.end - cell.start)
      const value =
        c === span.cells.length - 1 ? next.slice(c).join("\t") : (next[c] ?? "")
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
        cell.start + value.length === cell.node.length &&
        isElement(after, SPACER)
      )
        remeasure.push(after as Spacer)
      if (RTL_TEXT.test(value)) hasRtl = true
      else if (!placesAll && !RTL_TEXT.test(old)) continue
      const before = cell.node.previousSibling
      if (cell.start === (c && 1) && isElement(before, SPACER))
        remeasure.push(before as Spacer)
    }
    if (shown.has(g)) readGrid(g)
    // Firefox draws right-to-left text backwards when it's edited into a line
    // of a contained block. A style that differs from the last one reorders it.
    if (hasRtl && !isWebKit) g.el.style.tabSize = `${++rtlEdits * 1e-9}px`
    if (next.length > span.cells.length || moved) {
      const row = index - g.first
      g.splitFrom = Math.min(g.splitFrom, row)
      // Laying out a drawn block makes the same cuts and keeps the selection.
      if (!cutAll && !shown.has(g)) cutTextNodes(g)
      else if (!deferCut(g, now())) layoutRows(g, row, row, remeasure)
    }
    if (remeasure.length) {
      if (shown.has(g)) measureSpacers(remeasure)
      else g.measured = false
    }
    if (g.isGrid) {
      if (shown.has(g)) {
        visibleText?.placeRows(index, index, true)
      } else g.measured = false
    }
    if (wasGrid[0] !== isGrid || wasGrid[1] !== g.isGrid) sync()
    else if (painted.length) paintSelectionInView()
    queueFit()
  }

  // Adds and removes whole cells so the ones that stay keep their text nodes.
  function alignCells(g: Group, index: number, next: string[]) {
    const row = index - g.first
    const read = () => rowSpan(g, row)!.cells
    const old = read()
    if (old.length * next.length > MAX_ALIGNED) return
    const values = old.map(({ node, start, end }) =>
      node.substringData(start, end - start),
    )
    const sel = doc.getSelection()
    const range = sel?.rangeCount ? selectedRange(sel) : undefined
    const isHeld = ({ node, start, end }: CellSpan) =>
      node === range?.startContainer &&
      start <= range.startOffset &&
      range.startOffset <= end
    const pairs = commonCells(
      values,
      next,
      old.map((cell, c) => values[c].length + (isHeld(cell) ? 1e6 : 0)),
    )
    if (pairs.every(([i, j]) => i === j)) return
    const lead = g.isGrid ? GRID_ROW.length : 1
    const tab = (c: number) => (g.isGrid ? gridTab(codeOf(c)) : "\t")
    pairs.push([old.length, next.length])
    for (let k = pairs.length - 1; k >= 0; k--) {
      const [i, j] = pairs[k]
      const [i0, j0] = pairs[k - 1] ?? [-1, -1]
      const extra = i - i0 - (j - j0)
      for (let c = i - 1; c >= i - extra; c--) removeCell(read(), c, lead)
      for (let n = 0; n < -extra; n++)
        addCell(read(), i + n, next[j + extra + n], lead, tab(i + n || 1))
    }
    const spacers: Spacer[] = []
    read().forEach(({ node, start }, c) => {
      const before = node.previousSibling
      if (!c || start !== 1 || !isElement(before, SPACER)) return
      ;(before as Spacer)._cell = c
      spacers.push(before as Spacer)
    })
    splitTotal -= g.splitRows
    g.splitRows = spacersIn(g.el).filter((s) => s._cell === firstCell).length
    splitTotal += g.splitRows
    return spacers
  }

  function dropSpacer(before: Node | null) {
    if (isElement(before, SPACER)) before.remove()
  }

  function removeCell(cells: CellSpan[], c: number, lead: number) {
    const { node, start, end } = cells[c]
    if (c) {
      if (start === lead) dropSpacer(node.previousSibling)
      node.deleteData(start - lead, end - start + lead)
      if (!node.length && node !== cells[c - 1].node) node.remove()
      return
    }
    const next = cells[1]
    if (next.node === node) node.deleteData(start, next.start - start)
    else {
      node.deleteData(start, end - start)
      dropSpacer(next.node.previousSibling)
      next.node.deleteData(0, next.start)
    }
  }

  function addCell(
    cells: CellSpan[],
    c: number,
    text: string,
    lead: number,
    tab: string,
  ) {
    if (c) {
      const { node, end } = cells[c - 1]
      node.insertData(end, tab + text)
      return
    }
    const { node, start } = cells[0]
    if (start < lead) node.before(text + tab)
    else {
      // Inserting before the row break keeps a range that starts after it.
      const rowBreak = node.substringData(start - lead, lead)
      node.insertData(start - lead, rowBreak + text + tab)
      node.deleteData(start + text.length + tab.length, lead)
    }
  }

  function rowsToKeep({ rows, keys }: KeepRows, next: number) {
    const [a, b] = rowsInView
    let olds: number[] = []
    let middle = (a + b) >> 1
    if (rows === "all") olds = Array.from({ length: count }, (_, i) => i)
    else {
      const sel = doc.getSelection()
      const range = sel?.rangeCount ? selectedRange(sel) : undefined
      const start = range && rowOf(range.startContainer, range.startOffset)
      const end = range && rowOf(range.endContainer, range.endOffset)
      const picked = new Set<number>()
      for (let i = a; i <= Math.min(b, count - 1); i++) picked.add(i)
      if (start !== undefined) picked.add((middle = start))
      if (end !== undefined) picked.add(end)
      olds = [...picked].sort((x, y) => x - y)
    }
    let pairs: number[][]
    if (!keys && next === count) pairs = olds.map((i) => [i, i])
    else {
      const places = new Map<unknown, number>()
      for (const i of olds) places.set(keys ? keys[0][i] : heldText(i), -1)
      for (let i = 0; i < next; i++) {
        const key = keys ? keys[1][i] : latestText(i)
        const place = places.get(key)
        // Repeated text doesn't say which row is which.
        if (place !== undefined) places.set(key, place === -1 ? i : -2)
      }
      pairs = olds
        .map((i) => [i, places.get(keys ? keys[0][i] : heldText(i))!])
        .filter(([, j]) => j >= 0)
    }
    pairs = longestRun(pairs)
    if (rows === "all") return pairs
    // Many new rows between two kept ones would all land in one block.
    const blocks = new Map<number, number[][]>()
    for (const pair of pairs) {
      const k = groupIndexOfRow(pair[0])
      if (!blocks.has(k)) blocks.set(k, [])
      blocks.get(k)!.push(pair)
    }
    return [...blocks.values()].flatMap((some) => {
      let lo = 0
      for (let k = 1; k < some.length; k++)
        if (Math.abs(some[k][0] - middle) < Math.abs(some[lo][0] - middle))
          lo = k
      let hi = lo
      const fits = (x: number, y: number) =>
        some[x] && some[y] && some[y][1] - some[x][1] < 2 * plainSize
      for (;;) {
        if (fits(lo - 1, hi)) lo--
        else if (fits(lo, hi + 1)) hi++
        else return some.slice(lo, hi + 1)
      }
    })
  }

  function restartCells(row: number, next: number) {
    isGrid = hasTriedGrid = false
    countCells(1)
    textOf(row)
    if (startGrid(next)) placeSteps(win.getComputedStyle(fontSample))
  }

  // Chromium doesn't say which row its match is in, so every row in view stays.
  // Firefox selects its match.
  function resetAroundView(next: number) {
    if (!groups.length || !next || nestGroups) return false
    settle()
    const sel = doc.getSelection()
    const range = sel?.rangeCount ? selectedRange(sel) : undefined
    const start = range && rowOf(range.startContainer, range.startOffset)
    const end = range && rowOf(range.endContainer, range.endOffset)
    let [from, to] = rowsInView
    if (start !== undefined) from = to = start
    const texts = new Map<string, number>()
    for (let i = from; i <= to; i++) texts.set(heldText(i), i)
    if (end !== undefined && end > to) texts.set(heldText(end), end)
    let kept: number[][] = []
    if (next === count) kept = [...texts.values()].map((i) => [i, i])
    else
      for (let j = 0; j < next; j++) {
        const i = texts.get(latestText(j))
        if (i !== undefined && i > (kept.at(-1)?.[0] ?? -1)) kept.push([i, j])
      }
    // Rows added between two kept rows land in one block.
    const middle = kept[kept.length >> 1]?.[1]
    kept = kept.filter(
      ([i, j]) => i === start || i === end || Math.abs(j - middle) < plainSize,
    )
    if (!kept.length) return false
    isBatching = isKeeping = true
    for (let k = kept.length; k >= 0; k--) {
      const from = k ? kept[k - 1][0] + 1 : 0
      remove(from, (kept[k]?.[0] ?? count) - from)
    }
    restartCells(kept[0][1], next)
    let at = 0
    for (const [, j] of kept) {
      insert(at, j - at)
      at = j + 1
    }
    insert(at, next - at)
    for (const [, j] of kept) update(j)
    isBatching = isKeeping = false
    staleFrom = 0
    alignColumns()
    layer.style.height = totalSize() + "px"
    sync()
    return true
  }

  function resetKeeping(next: number, keep: KeepRows) {
    if (!groups.length || !next) return false
    settle()
    const cells = [getText(0)].flat().length
    const pairs = rowsToKeep(keep, next)
    if (!pairs.length || (nestGroups && cells > 1)) return false
    const changed = new Set<number>()
    for (const [i, j] of pairs)
      if (heldText(i) !== latestText(j)) changed.add(j)
    isBatching = isKeeping = alignsCells = true
    for (let k = pairs.length; k >= 0; k--) {
      const from = k ? pairs[k - 1][0] + 1 : 0
      remove(from, (pairs[k]?.[0] ?? count) - from)
    }
    restartCells(pairs[0][1], next)
    let at = 0
    for (const [, j] of pairs) {
      insert(at, j - at)
      at = j + 1
    }
    insert(at, next - at)
    for (const [, j] of pairs)
      if (changed.has(j)) update(j)
      else textOf(j)
    isBatching = isKeeping = alignsCells = false
    staleFrom = 0
    alignColumns()
    layer.style.height = totalSize() + "px"
    sync()
    return true
  }

  function addGroups(first: number, rows: Rows[], at: number, total: number) {
    let next: Element | undefined = groups[at]?.el
    let inside: ParentNode | undefined
    if (nestGroups || isRooted) {
      const fits = (parent: ParentNode) =>
        parent.childElementCount + rows.length <= groupsPerParent()
      const prev = groups[at - 1]?.el
      if (prev && !prev.nextSibling && fits(prev.parentNode!)) {
        inside = prev.parentNode!
        next = undefined
      } else if (next) {
        const parent = next.parentNode!
        // Splitting a full parent would move live matches. Only the new
        // rows get a wrapper, nested for a middle insert.
        if (fits(parent)) inside = parent
        else if (!next.previousSibling)
          next = isRooted ? (parent as ShadowRoot).host : (parent as Element)
      }
    }
    const fragment = doc.createDocumentFragment()
    const added: Group[] = []
    for (const some of rows) {
      const g = makeGroup(first, some, total)
      first += g.count
      added.push(g)
      if (inside) fragment.append(g.el)
      else appendGroup(fragment, g)
    }
    if (!nestGroups) placeGroups(added)
    if (next) next.before(fragment)
    else (inside ?? layer).append(fragment)
    if (added.length === 1) {
      groups.splice(at, 0, added[0])
    } else {
      groups = groups.slice(0, at).concat(added, groups.slice(at))
    }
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
    const rows = readGroups(g.first, g.count)
    groups.splice(k, 1)
    addGroups(g.first, rows, k, count)
    removeGroup(g)
    splitTotal -= g.splitRows
    incomplete.delete(g)
  }

  function removeGroup(g: Group) {
    const parent = g.el.parentNode!
    g.el.remove()
    hideParent(parent)
  }

  function insert(index: number, n = 1) {
    if (n <= 0) return
    readTexts.clear()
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
    const isEnd = index === count
    const isTooBig = () => g.count + n > (g.isGrid ? groupSize : plainSize) * 2
    let grown = n
    if (isEnd) grown = Math.min(n, Math.max(0, groupSize - g.count))
    else if (j === 0 && (nestGroups || isTooBig())) grown = 0
    else if (isTooBig() && shown.has(g)) leaveGrid(g)
    const texts = Array.from({ length: grown }, (_, i) =>
      [textOf(index + i)].flat().map(cleanCell),
    )
    if (!isEnd || canFitGrid(g, texts)) fitGrid(g, texts)
    else grown = 0
    const rows = readGroups(index + grown, n - grown, count + n)
    const rowBreak = g.isGrid ? "" : "\n"
    const lines = texts.slice(0, grown).map((text) => lineOf(text, g))
    if (isEnd) {
      if (grown) {
        if (g.isGrid) breakLines(lines, g.count, g.cells)
        const added = rowBreak + lines.join(rowBreak)
        const nodes = textNodes(g.body)
        if (g.isGrid && g.count * g.cells >= nodes.length * GRID_CELLS)
          g.body.append(added)
        else nodes.at(-1)!.appendData(added)
      }
      if (grown < n) addGroups(index + grown, rows, k + 1, count + n)
    } else if (!grown) {
      addGroups(index, rows, k, count + n)
      shiftGroups(k + rows.length, n)
    } else {
      if (j === 0) {
        // A range that starts at offset 0 would grow over data inserted
        // there, so rows added at a group's start get their own text node.
        g.body.insertBefore(
          doc.createTextNode(lines.join(rowBreak) + rowBreak),
          g.body.firstChild,
        )
      } else {
        const span = rowSpan(g, j)!
        span.start.node.insertData(
          span.start.offset,
          rowBreak + lines.join(rowBreak),
        )
      }
      shiftGroups(k + 1, n)
      if (isTooBig() && hiddenAttribute === "hidden") oversized.add(g)
    }
    if (grown) {
      g.count += grown
      if (g.hasStruts) dropStruts(g)
      g.splitFrom = 0
      if (cutAll) cutWhole(g)
      else cutTextNodes(g)
    }
    count += n
    afterResize(k)
    if (isKeeping) return
    // Later rows added here would grow the block until it's rebuilt.
    for (const g of oversized) if (canRebuild(g)) rebuildGroup(g)
  }

  function dropStruts(g: Group) {
    splitTotal -= g.splitRows
    g.splitRows = 0
    for (const child of Array.from(g.el.children)) {
      if (child.classList.contains(STRUT)) child.remove()
      else if ((child as Spacer)._cell === firstCell) g.splitRows++
    }
    splitTotal += g.splitRows
    g.hasStruts = false
    // Hidden fragments need struts to stay eligible for lazy merging.
    // Drawn rows need them to keep their places until the next sync.
    if (shown.has(g) ? keepsWhole(g) : merge !== "lazy") return
    if (!oversized.has(g)) splitRows(g, 0, -1, [])
  }

  function remove(index: number, n = 1) {
    index = Math.max(0, index)
    n = Math.min(n, count - index)
    if (n <= 0) return
    readTexts.clear()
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
        const before = g.el.previousElementSibling
        if (before?.localName === BREAK) before.remove()
        removeGroup(g)
        shown.delete(g)
        if (pinned === g) pinned = undefined
        if (pendingMatch === g) pendingMatch = undefined
        oversized.delete(g)
        incomplete.delete(g)
        groups.splice(k, 1)
      } else {
        const range = doc.createRange()
        const { start } = rowSpan(g, a)!
        // Starting inside a fully deleted node leaves an empty cell after the surviving row.
        if (a === 0) range.setStartBefore(g.body.firstChild!)
        else if (start.offset === 0) range.setStartBefore(start.node)
        else range.setStart(start.node, start.offset)
        const end = rowSpan(g, b)?.start
        const skipped = a === 0 && !g.isGrid ? 1 : 0
        if (end) range.setEnd(end.node, end.offset + skipped)
        else range.setEndAfter(g.body.lastChild!)
        range.deleteContents()
        if (!g.body.firstChild || isElement(g.body.firstChild, STRUT))
          g.body.prepend("")
        if (a === 0) g.first = index
        const top = g.body.firstChild as Text
        if (g.isGrid && top.data?.startsWith("\n")) {
          top.insertData(0, "\x85")
          top.deleteData(1, 1)
        }
        g.count -= removed
        if (g.splitFrom > a) g.splitFrom = Math.max(a, g.splitFrom - removed)
        if (g.hasStruts) {
          g.splitRows = g.count
        } else if (g.splitRows) {
          g.splitRows = 0
          for (const spacer of spacersIn(g.el))
            if (spacer._cell === firstCell) g.splitRows++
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

  // Edits made together share one layout. The text, the layer's height and the
  // drawn rows move right away, and the rest waits for a read or a microtask.
  function afterResize(from: number) {
    staleFrom = Math.min(staleFrom, from)
    if (inFlow) placeFrom(from)
    for (const g of shown)
      if (g.first >= groups[from]?.first) {
        measureGroup(g)
        readGrid(g)
      }
    layer.style.height = totalSize() + "px"
    if (isBatching) return
    isBatching = true
    queueMicrotask(() => {
      isBatching = false
      settle()
    })
    // Apps often scroll right after adding to a drawn block, and cutting its
    // rows after that would cost one more layout.
    if (shown.has(groups[from])) sync()
  }

  function settle() {
    if (staleFrom <= count) sync()
  }

  function placeFrom(k: number) {
    // A nested block is placed when it shows. In normal flow only the partial
    // blocks at the two edges can change height.
    if (nestGroups) return
    placeGroups(groups.slice(k, inFlow ? k + 2 : count))
  }

  function measureGroup(g: Group) {
    placeGroup(g)
    sizeStruts(g)
  }

  function sizeStruts(g: Group) {
    if (!g.hasStruts) return
    let row = 0
    for (let node = g.el.firstChild; node; node = node.nextSibling) {
      if (isElement(node, STRUT))
        node.style.height = rowSize(g.first + row) + "px"
      else if (node.nodeType === 3) row += breaksIn((node as Text).data)
    }
  }

  function measure() {
    alignColumns()
    if (nestGroups) for (const g of shown) measureGroup(g)
    else {
      placeGroups(groups)
      for (const g of groups) sizeStruts(g)
    }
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
    settle()
    const g = groups[groupIndexOfRow(index)]
    showGroup(g)
    pinned = g
    pendingMatch = undefined
    const spacers: Spacer[] = []
    ensureMeasured(g, spacers)
    layoutRows(g, index - g.first, index - g.first, spacers)
    measureSpacers(spacers)
    const target = rowSpan(g, index - g.first)?.cells[kept.indexOf(cell)]
    if (!target || target.node.data[codeAt(target)] === MISSING_CELL)
      return undefined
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
    settle()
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
    // Blink searches from the selection, and ignores aria-hidden around focus.
    if (completeShown && layer.ariaHidden) return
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
    alignColumns()
    sync()
  }

  function stats(): TextLayerStats {
    settle()
    let nodes = nestGroups
      ? layer.querySelectorAll("div:not(.fl-group)").length
      : 0
    for (const g of groups)
      nodes += g.body.childNodes.length + (g.body === g.el ? 1 : 3)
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
          alignColumns()
          sync()
        })
  const onFonts = () => {
    for (const g of groups) g.measured = false
    const spacers: Spacer[] = []
    for (const g of shown) ensureMeasured(g, spacers)
    measureSpacers(spacers)
  }

  function cellsOf(i: number) {
    const g = i < 0 ? undefined : groups[groupIndexOfRow(i)]
    return g && shown.has(g) ? rowSpan(g, i - g.first)?.cells : undefined
  }

  const extender = extendSelection({
    layer,
    win,
    scroller: isWindow ? undefined : (scrollElement as HTMLElement),
    rowOf,
    cellsOf,
  })
  const host: VisibleTextHost = {
    container,
    scrollElement,
    layer,
    blocks: () => groups.map((g) => g.el),
    injectStyles: options.injectStyles !== false,
    isRtl: () => isRtl,
    edges: () => columnEdges,
    shownSpacers,
    setSteps(steps) {
      appSteps = steps
      if (!isGrid) return
      placeSteps(win.getComputedStyle(fontSample))
      if (!isGrid) sync()
    },
    placeAgain() {
      for (const g of groups) if (g.isGrid) g.measured = false
      sync()
    },
    gridFont: () => (isGrid ? gridStyle[1]?.[1] : undefined),
    rowAt: (y) => (count ? rowAt(Math.max(0, y)) : 0),
    cellsOf,
    shadowRoots,
    composedRange,
    isBlank,
    nearestIn: extender.nearestIn,
    rowOf,
    sync,
    onStart: () => (pendingMatch = undefined),
    onSelect,
    leaveGrid: (el) => leaveGrid(groupOfElement(el)!),
  }
  build()
  const visibleText = options.visibleText?.(host)
  const scrollTarget: EventTarget = isWindow ? win : scrollElement
  scrollTarget.addEventListener("scroll", onScroll, { passive: true })
  win.addEventListener("resize", sync)
  layer.addEventListener("beforematch", onBeforeMatch)
  if (completeShown) doc.addEventListener("keydown", onKeyDown, true)
  if (canUseGrid) {
    doc.addEventListener("copy", leaveGridsBrowserCopies, true)
    doc.addEventListener("dragstart", onDragStart, true)
    resizeObserver?.observe(wideSample)
  }
  doc.addEventListener("keydown", onSelectKey)
  doc.addEventListener("selectionchange", onSelectionChange)
  if (!selectable) win.addEventListener("copy", queueCopy, true)
  // The layer's own height can change while other sizes are being reported.
  resizeObserver?.observe(widthSample)
  resizeObserver?.observe(fontSample)
  if (!isWindow && resizeObserver) {
    // Virtua can mount the layer while WebKit is delivering this scroller's resize.
    const observe = () => {
      if (!destroyed) resizeObserver.observe(scrollElement as HTMLElement)
    }
    if (isWebKit) win.requestAnimationFrame(observe)
    else observe()
  }
  doc.fonts?.addEventListener?.("loadingdone", onFonts)
  const addSelection = selectable ?? warnOnDragInDev
  const removeSelection = addSelection ? addSelection(host) : undefined
  sync()
  const rows = {
    inView: () => rowsInView,
    heldText,
    latestText,
  }
  const stopWatching = watchInDev?.(
    layer,
    isWindow ? container : (scrollElement as HTMLElement),
    rows,
    placesAll,
  )

  return {
    get element() {
      settle()
      return layer
    },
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
    reset(next = count, keep) {
      if (keep?.rows === "small" && resetAroundView(next)) return
      if (keep && resetKeeping(next, keep)) return
      count = next
      build()
      sync()
    },
    rowOf,
    rowOfSelection,
    select,
    focusRow,
    setColumns,
    rows,
    stats,
    destroy() {
      destroyed = true
      stopWatching?.()
      for (const range of painted)
        win.CSS.highlights.get(SELECTED)?.delete(range)
      removeSelection?.()
      visibleText?.destroy()
      scrollTarget.removeEventListener("scroll", onScroll)
      win.removeEventListener("resize", sync)
      layer.removeEventListener("beforematch", onBeforeMatch)
      if (completeShown) doc.removeEventListener("keydown", onKeyDown, true)
      doc.removeEventListener("copy", leaveGridsBrowserCopies, true)
      doc.removeEventListener("dragstart", onDragStart, true)
      doc.removeEventListener("keydown", onSelectKey)
      doc.removeEventListener("selectionchange", onSelectionChange)
      win.removeEventListener("copy", queueCopy, true)
      win.removeEventListener("copy", onCopy)
      resizeObserver?.disconnect()
      doc.fonts?.removeEventListener?.("loadingdone", onFonts)
      layer.remove()
      unprotect?.()
    },
  }
}
