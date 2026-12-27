import { PUSHES } from "../core/grid-fonts"
import { scaleOf } from "../core/scale"
import { injectStyles } from "../core/styles"
import { mouseSelection } from "../mouse-selection"
import type {
  CellSpan,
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
  row: number
  index: number
  spacer?: Spacer
  node: Text
  from: number
  data: string
  text: string
}

interface Move {
  cell: Cell
  start: number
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
const MAX_PLACES = 1000
const SETTLE_MS = 100
const MAX_WAIT_MS = 1000
const MORE_ROOM = 100
const SKIPPED =
  "input,textarea,select,script,style,svg,iframe,[contenteditable]:not([contenteditable=false]),.fl-layer," +
  TAG

const BUTTON = "button,[role=button]"
const CASED = /[\p{Lu}\p{Ll}\p{N}]/u

const SELECTION_CSS =
  "::selection{color:transparent;background:color-mix(in srgb,Highlight 30%,transparent);background:oklch(from Highlight min(l,.6) calc(c*max(1,l/.5)) h/30%)}"

// Chromium and WebKit leave generated content out of Find. Firefox only skips
// it when it's inert, which also hides it from screen readers, so there an inert
// element draws the text and the one around it has only its alternative text.
export const appTextCss = `
.fl-app{color:transparent;line-height:0;text-shadow:none;forced-color-adjust:none}
.fl-app ${SELECTION_CSS}
.fl-app .fl-grid ::selection{background:none}
fl-text::before{content:attr(${ATTRIBUTE})}
@supports (-moz-appearance:none) and (content:${ALTERNATIVE}){${COPY}::before{content:${ALTERNATIVE}}}
`

// Lists on the page, as one inside another's row can hear the same press.
const hosts = new Set<VisibleTextHost>()

// Only settles equal claims, so an outer list gets its own empty cells.
function depthOf(layer: Node) {
  let depth = 0
  for (let at: any = layer; at; at = at.parentNode ?? at.host) depth += 1e-3
  return depth
}

const plain = (text: string) => text.replace(/\s+/g, " ").trim()

// Shared, so a new layer knows the rows an app kept from an earlier one.
const copies = new WeakMap<Text, HTMLElement>()
// Texts just emptied here, which another layer's observer still hears about.
const emptied = new Set<Node>()

const textOf = (node: Text) =>
  node.data || (copies.get(node)?.getAttribute(ATTRIBUTE) ?? "")

// `getText` can give a raw number, where a dot is always a decimal point.
const wordsOf = (text: string, isRaw = false): string[] =>
  text
    .toLowerCase()
    .replace(
      isRaw ? /(\d)[,'’\s](?=\d{3}(?!\d))/g : /(\d)[,.'’\s](?=\d{3}(?!\d))/g,
      "$1",
    )
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []

const isInButton = (node: Text) => !!node.parentElement?.closest(BUTTON)

const cutsWord = (text: string, at: number) =>
  CASED.test(text.charAt(at - 1)) && CASED.test(text.charAt(at))

function wordsLeftAfter(text: string, cell: string, words: string[]) {
  const at = text.indexOf(cell)
  if (
    cell.length > 1 &&
    at >= 0 &&
    !cutsWord(text, at) &&
    !cutsWord(text, at + cell.length)
  )
    return []
  const pieces = text.split(/…|\.{3}/)
  const parts = pieces.map(plain).filter(Boolean)
  if (
    pieces.length > 1 &&
    parts.length &&
    parts.every((part) => cell.includes(part))
  )
    return []
  const shown = wordsOf(text)
  const shared = words.filter((word) => shown.includes(word)).join("").length
  const least = Math.min(shown.join("").length, words.join("").length)
  if (!shared || shared * 2 < least) return
  return words.filter((word) => !shown.includes(word))
}

function textsShowingCells(nodes: Text[], line: string[]): Set<Text> {
  const own = new Set<Text>()
  const cells = [...line]
  const left: string[][] = []
  const items = nodes.map((node, i) => ({
    node,
    i,
    text: plain(textOf(node)),
    isButton: isInButton(node),
  }))
  type Item = (typeof items)[number]

  function takeExact({ text }: Item) {
    const c = cells.indexOf(text)
    if (c < 0) return false
    cells[c] = ""
    return true
  }

  function takePart({ text, i }: Item) {
    for (const [c, cell] of cells.entries()) {
      const at = cell.indexOf(text)
      const end = at + text.length
      if (
        at < 0 ||
        (cutsWord(cell, at) && !items[i - 1]?.text.endsWith(cell[at - 1])) ||
        (cutsWord(cell, end) && !items[i + 1]?.text.startsWith(cell[end]))
      )
        continue
      cells[c] = cell.slice(0, at) + "\0" + cell.slice(end)
      return true
    }
    return false
  }

  function takeOtherForm({ text }: Item) {
    let isShown = false
    for (const [c, cell] of cells.entries()) {
      const rest = wordsLeftAfter(text, cell, left[c] ?? wordsOf(cell, true))
      if (!rest) continue
      cells[c] = ""
      left[c] = rest
      isShown = true
    }
    return isShown
  }

  const claim = (items: Item[], take: (item: Item) => boolean) => {
    for (const item of items)
      if (!own.has(item.node) && take(item)) own.add(item.node)
  }
  const inOrder = [...items].sort(
    (a, b) =>
      +a.isButton - +b.isButton || +copies.has(b.node) - +copies.has(a.node),
  )
  claim(inOrder, takeExact)
  if (!cells.some(Boolean)) return own
  const byLength = inOrder.sort((a, b) => b.text.length - a.text.length)
  claim(
    byLength.filter(({ isButton }) => !isButton),
    (item) => takePart(item) || takeOtherForm(item),
  )
  claim(
    byLength.filter(({ isButton }) => isButton),
    takePart,
  )
  return own
}

const isUncut = ({ node, start }: CellSpan) => node.data[start - 1] === "\x1f"

const isNear = (a: number, b: number) => Math.abs(a - b) < 0.75

/**
 * Keeps the text an app draws in its rows, with its own colors, fonts and
 * alignment, as the `visibleText` option of a text layer.
 */
export function appText({ cells }: AppTextOptions = {}): VisibleTextOption {
  const keep = (host: VisibleTextHost) => {
    host.appCells = cells
    return keepAppText(host, cells)
  }
  return Object.assign(keep, {
    rootCss: SELECTION_CSS,
    selectable: mouseSelection,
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
  const copyName = template.nodeName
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
  const pushRooms: number[] = []
  let steps: number[] = []
  const drifts: number[] = []
  const pushSample = makeSample("flfont", PUSHES)
  let pushSettings = ""
  let pushWidths: number[] = []
  const widthSample = makeSample("flgrid", "")
  widthSample.parentElement!.style.cssText = "position:absolute;white-space:pre"
  let exactStarts = new Map<string, number>()
  const waiting = new Set<Text>()
  const lists = new WeakSet<Element>()
  // Rows share a structure, so new ones go by it without a layout read.
  const places = new Map<string, boolean>()
  const tops = new WeakMap<Text, number>()
  let timer = 0
  let frame = 0
  let waitFrame = 0
  let askedAt = 0
  let shift = 0
  const scrollLeft = () => (scroller ? scroller.scrollLeft : win.scrollX)
  let lastLeft = scrollLeft()
  let lastRows = ""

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

  function release(node: Text) {
    const copy = copies.get(node)
    if (!copy) return
    if (!node.data) node.data = copy.getAttribute(ATTRIBUTE)!
    copies.delete(node)
    copy.remove()
  }

  const isSkipped = (el: Element | null) =>
    !el || !!el.closest(SKIPPED) || !!(selector && !el.closest(selector))

  function convertIn(el: Element) {
    if (selector && !el.closest(selector)) {
      for (const cell of el.querySelectorAll(selector))
        if (!isSkipped(cell)) convertIn(cell)
      return
    }
    for (const text of textsIn(el)) convert(text, true)
  }

  function textsIn(el: Element): Text[] {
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
    return texts
  }

  function rectOf(node: Text): DOMRect {
    const copy = copies.get(node)
    if (!node.data && copy) return copy.getBoundingClientRect()
    range.selectNodeContents(node)
    return range.getBoundingClientRect()
  }

  function listReader() {
    const box = layer.getBoundingClientRect()
    const scale = scaleOf(layer)
    const topOf = (y: number) => (y - box.top) / scale + shift
    const rowAt = (y: number) => {
      const top = topOf(y)
      return top <= 0 || top * scale >= box.height ? -1 : host.rowAt(top)
    }
    return { topOf, rowAt }
  }

  function groupByRow(nodes: Iterable<Text>) {
    const rows = new Map<number, Text[]>()
    const moving = new Set<number>()
    const { topOf, rowAt } = listReader()
    for (const node of nodes) {
      if (!textOf(node).trim()) continue
      const rect = rectOf(node)
      if (!rect.width || !rect.height) continue
      const row = rowAt((rect.top + rect.bottom) / 2)
      const texts = rows.get(row)
      if (texts) texts.push(node)
      else rows.set(row, [node])
      const top = topOf(rect.top)
      if (Math.abs((tops.get(node) ?? top) - top) > 0.5) moving.add(row)
      tops.set(node, top)
    }
    return { rows, moving }
  }

  function withRestOfRows(nodes: Iterable<Text>): Set<Text> {
    const all = new Set<Text>()
    const { rowAt } = listReader()
    for (const node of nodes) {
      if (all.has(node)) continue
      const { top, bottom } = rectOf(node)
      const row = rowAt((top + bottom) / 2)
      let rowEl: Element | undefined
      let el = node.parentElement
      for (; el && !el.contains(layer); el = el.parentElement) {
        const { top, height } = el.getBoundingClientRect()
        if (!height) continue
        if (rowAt(top + height / 4) !== row) break
        if (rowAt(top + (height * 3) / 4) !== row) break
        rowEl = el
      }
      if (!rowEl) {
        all.add(node)
        continue
      }
      lists.add(rowEl.parentElement!)
      for (const text of textsIn(rowEl)) all.add(text)
    }
    for (const { parentElement: owner } of root.querySelectorAll(".fl-layer"))
      if (owner !== container)
        for (const node of all) if (owner!.contains(node)) all.delete(node)
    return all
  }

  function placeOf(node: Text, rows: Map<Element, string>): string | undefined {
    let place = ""
    for (let child: Node = node; ; child = child.parentNode!) {
      const parent = child.parentElement
      if (!parent || parent === container) return
      let index = 0
      for (let n = child.previousSibling; n; n = n.previousSibling)
        if (n.nodeName !== copyName) index++
      place += index + child.nodeName
      const list = parent.parentElement
      if (!list || !lists.has(list)) continue
      let row = rows.get(parent)
      if (!row) {
        let size = 0
        for (let n = parent.firstChild; n; n = n.nextSibling)
          if (n.nodeName !== copyName) size++
        row = ` ${size} ${parent.nodeName} ${parent.getAttribute("class")}`
        rows.set(parent, row)
      }
      return place + row
    }
  }

  function cellTextReader() {
    const blocks: { first: number; lines: string[] }[] = []
    return (row: number): string[] | undefined => {
      if (row < 0) return []
      let block = blocks.find(
        ({ first, lines }) => row >= first && row < first + lines.length,
      )
      if (!block) {
        const cells = host.cellsOf(row)
        if (!cells) return
        if (isUncut(cells[0]))
          return cells
            .map(({ node, start, end }) => plain(node.data.slice(start, end)))
            .filter(Boolean)
        const el = cells[0].node.parentNode!
        block = {
          first: host.rowOf(el.firstChild!, 0)!,
          lines: el.textContent!.split("\n"),
        }
        blocks.push(block)
      }
      const line = block.lines[row - block.first]
      return line.split("\t").map(plain).filter(Boolean)
    }
  }

  function setOwn(node: Text, isOwn: boolean): boolean {
    const wasOwn = copies.has(node) && !node.data
    if (isOwn) convert(node, true)
    else release(node)
    return isOwn !== wasOwn
  }

  function claim(nodes: Iterable<Text>, onUnknown?: (node: Text) => void) {
    const lineAt = cellTextReader()
    const rowNames = new Map<Element, string>()
    const { rows, moving } = groupByRow(withRestOfRows(nodes))
    let shouldLookAgain = moving.size > 0
    for (const [row, texts] of rows) {
      const line = lineAt(row)
      if (!line) {
        if (onUnknown) texts.forEach(onUnknown)
        continue
      }
      // A row on the move can be over another row's text.
      if (!onUnknown && moving.has(row)) continue
      const own = textsShowingCells(texts, line)
      if (places.size > MAX_PLACES) places.clear()
      for (const node of texts) {
        const isOwn = own.has(node)
        const place = placeOf(node, rowNames)
        if (place) places.set(place, isOwn)
        if (setOwn(node, isOwn)) shouldLookAgain = true
      }
    }
    return shouldLookAgain
  }

  function claimByPlace(node: Text, rows: Map<Element, string>) {
    const place = placeOf(node, rows)
    const isOwn = place === undefined ? undefined : places.get(place)
    if (isOwn !== undefined) {
      setOwn(node, isOwn)
      return
    }
    const isRewritten = !!node.data
    if (isRewritten) copies.get(node)?.remove()
    waiting.add(node)
    waitFrame ||= win.requestAnimationFrame(claimWaiting)
  }

  function claimWaiting() {
    waitFrame = 0
    if (!layer.isConnected) return
    const nodes = [...waiting].filter((node) => node.isConnected)
    waiting.clear()
    // The layer has no line yet for rows drawn far out of view.
    claim(nodes, (node) => convert(node, true))
    observer.takeRecords()
  }

  function restoreIn(el: Element) {
    for (const copy of el.querySelectorAll(COPY)) {
      const node = copy.previousSibling as Text | null
      if (node && copies.get(node) === copy) release(node)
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
    const changed = new Set<Text>()
    const take = (node: Text, isAdded: boolean) => {
      if (selector || !node.data.trim()) convert(node, isAdded)
      if (!selector && textOf(node).trim()) changed.add(node)
    }
    const takeIn = (el: Element) => {
      if (selector) convertIn(el)
      else for (const text of textsIn(el)) take(text, true)
    }
    for (const { type, target, addedNodes, removedNodes } of records) {
      if (type === "attributes") {
        // An editor reads and writes the text itself.
        if ((target as Element).closest(SKIPPED)) restoreIn(target as Element)
        else takeIn(target as Element)
        hasChanged = true
        continue
      }
      if (type === "characterData") {
        const isOwn = emptied.has(target) && !(target as Text).data
        if (isOwn || isSkipped(target.parentElement)) continue
        take(target as Text, false)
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
          take(node as Text, true)
        } else if (node.nodeType === 1 && !(node as Element).closest(SKIPPED))
          takeIn(node as Element)
        else continue
        hasChanged = true
      }
    }
    const rows = new Map<Element, string>()
    for (const node of changed) claimByPlace(node, rows)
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
    if (!isMeasured || !selector) requestAlign()
    const starts = new Map<Spacer, number>()
    if (exactStarts.size)
      for (const spacer of spacers) {
        const row = host.rowOf(spacer, 0)
        const start = exactStarts.get(`${row},${spacer._cell}`)
        if (start !== undefined) starts.set(spacer, start)
      }
    for (const row of rowsOf(spacers)) placeRow(row, starts)
  }

  function boxOf({ node, from, data }: Cell): DOMRect {
    range.setStart(node, from)
    range.setEnd(node, from + data.length)
    return range.getBoundingClientRect()
  }

  function makeSample(tag: string, text: string) {
    const sample = doc.createTextNode(text)
    doc.createElement(tag).append(sample)
    return sample
  }

  function widthsIn(sample: Text, ends: Iterable<number>): number[] {
    const el = sample.parentElement!
    if (!el.isConnected) layer.querySelector("flfont")!.append(el)
    const scale = scaleOf(layer, "width")
    let from = 0
    return Array.from(ends, (end) => {
      range.setStart(sample, from)
      range.setEnd(sample, (from = end))
      return range.getBoundingClientRect().width / scale
    })
  }

  // Chromium rounds these widths, in a way that depends on the system.
  function measurePushes(settings: string) {
    if (pushSettings === settings) return
    pushSettings = settings
    pushSample.parentElement!.style.fontVariationSettings = settings
    pushWidths = widthsIn(
      pushSample,
      Array.from(PUSHES, (_, k) => k + 1),
    )
  }

  function measureCells(cells: Cell[]): number[] {
    let end = -1
    widthSample.data = cells.map(({ data }) => data).join("\n")
    return widthsIn(
      widthSample,
      cells.map(({ data }) => (end += data.length + 1)),
    )
  }

  function pushBefore(data: string, end: number): [number, number] {
    let from = end
    let distance = 0
    for (let k; (k = PUSHES.indexOf(data[from - 1])) >= 0; from--)
      distance += pushWidths[k]
    return [from, distance]
  }

  function pushOf(distance: number): string {
    let push = ""
    for (let k = PUSHES.length - 1; k >= 0; k--)
      if (distance > pushWidths[k] - 0.3) {
        push += PUSHES[k]
        distance -= pushWidths[k]
      }
    return push
  }

  function moveSteps() {
    steps = host.edges().map((edge, c) => {
      const start = columns[c]?.anchor ?? edge
      return pushRooms[c] ? Math.floor(start - pushRooms[c]) : start
    })
    host.setSteps(steps.map((step, c) => step - (drifts[c] ?? 0)))
  }

  function placeRows(a: number, b: number, isAgain = false) {
    const rows = `${a}-${b}`
    if (!isAgain && !selector && rows !== lastRows) requestAlign()
    lastRows = rows
    if (!pushRooms.length) return
    const cells: Cell[] = []
    for (let row = a; row <= b; row++)
      for (const cell of layerCells(row)) {
        const { index, spacer, node, from, text } = cell
        if (spacer || !text || !pushRooms[index]) continue
        if (isAgain || !PUSHES.includes(node.data[from - 2])) cells.push(cell)
      }
    if (!cells.length) return
    const widths = measureCells(cells)
    const isHidden = !widths.some(Boolean)
    if (isHidden) return
    requestAlign()
    moveCells(
      cells.map((cell, i) => ({
        cell,
        start: expectedStart(cell.index, widths[i]),
      })),
    )
  }

  function moveCells(moves: Move[]) {
    const settings = host.gridFont()
    if (!moves.length || !settings) return
    measurePushes(settings)
    const farthest = pushWidths.reduce((sum, width) => sum + width)
    const lacks: number[] = []
    const tooFar = new Set<Element>()
    const edits: { node: Text; from: number; end: number; push: string }[] = []
    for (const { cell, start } of moves) {
      const { index, node } = cell
      const end = cell.from - 1
      const [from, pushed] = pushBefore(node.data, end)
      const push = start - steps[index]
      if (isNear(push, pushed)) continue
      if (push < 0) lacks[index] = Math.max(lacks[index] ?? 0, -push)
      else if (push > farthest) tooFar.add(node.parentElement!)
      else edits.push({ node, from, end, push: pushOf(push) })
    }
    if (lacks.length || tooFar.size) {
      lacks.forEach((lack, c) => {
        pushRooms[c] = (pushRooms[c] ?? 0) + lack + MORE_ROOM
      })
      for (const el of tooFar) host.leaveGrid(el)
      moveSteps()
      host.placeAgain()
      return moveCells(
        moves.flatMap(({ cell: { row, index }, start }) =>
          layerCells(row)
            .filter((cell) => cell.index === index && !cell.spacer)
            .map((cell) => ({ cell, start })),
        ),
      )
    }
    edits.sort((a, b) => b.from - a.from)
    for (const { node, from, end, push } of edits)
      node.replaceData(from, end - from, push)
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
    for (const [i, span] of (host.cellsOf(row) ?? []).entries()) {
      const { node, start: from, end } = span
      let spacer: Spacer | undefined
      if (!isUncut(span)) {
        let before = node.previousSibling
        while (before?.nodeType === 3 && !(before as Text).data)
          before = before.previousSibling
        spacer = before as Spacer
        if (spacer?._cell === undefined) continue
      }
      const index = spacer?._cell ?? i
      const data = node.data.slice(from, end)
      cells.push({ row, index, spacer, node, from, data, text: plain(data) })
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
    if (!selector && claim(textsIn(root))) {
      observer.takeRecords()
      requestAlign()
    }
    const matchRows = () =>
      Array.from(drawnRows(), ([row, texts]) => matchRow(row, texts)).flat()
    let matches = matchRows()
    const hasMoved = learnColumns(matches)
    const hasNewSteps = hasMoved || steps.length !== host.edges().length
    if (hasNewSteps && host.gridFont()) {
      moveSteps()
      host.placeAgain()
      matches = matchRows()
    }
    const starts = new Map<Spacer, number>()
    const moves: Move[] = []
    const shifts: number[] = []
    const scale = scaleOf(layer, "width")
    const scaleY = scaleOf(layer)
    const { top, left } = layer.getBoundingClientRect()
    const newDrifts: number[] = []
    for (const { cell, drawn, at } of matches) {
      const { index, spacer, node, from, data } = cell
      let width = spacer ? (widths.get(spacer) ?? 0) : boxOf(cell).width / scale
      // WebKit rounds the box of part of a text node out to whole pixels.
      if (
        isWebKit &&
        Math.abs(width - drawn.width) < 2 &&
        cell.text === drawn.text
      )
        width = drawn.width
      const side = columns[index]?.align ?? 0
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
        const rect = boxOf(cell)
        const middle = ((rect.top + rect.bottom) / 2 - top) / scaleY
        if (rect.height) shifts.push(drawn.middle - middle)
        if (!spacer) {
          const [, pushed] = pushBefore(node.data, from - 1)
          const drift = (rect.left - left) / scale - steps[index] - pushed
          if (Math.abs(drift) > 0.5) newDrifts[index] = drift
        }
      }
      if (spacer) starts.set(spacer, start)
      else moves.push({ cell, start })
    }
    exactStarts = new Map(
      moves.map(({ cell, start }) => [`${cell.row},${cell.index}`, start]),
    )
    newDrifts.forEach((drift, c) => (drifts[c] = (drifts[c] ?? 0) + drift))
    if (newDrifts.length) moveSteps()
    moveCells(moves)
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
    moveSteps()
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

  function rankText(event: MouseEvent) {
    if (hosts.size < 2) return
    const el = event.composedPath()[0] as Element
    const cell = (selector && el.closest(selector)) || el
    if (cell.contains(layer)) return
    const texts = textsIn(cell).filter((node) => textOf(node).trim())
    const line = layerCells(listReader().rowAt(event.clientY)).map(
      ({ text }) => text,
    )
    if (texts.some((node) => line.includes(plain(textOf(node))))) return 0
    return textsShowingCells(texts, line).size ? 1 : undefined
  }

  function ownsPress(event: MouseEvent) {
    let owner: VisibleTextHost | undefined
    let least = Infinity
    for (const other of hosts) {
      const claim = (other.claim?.(event) ?? Infinity) + depthOf(other.layer)
      if (claim < least) [least, owner] = [claim, other]
    }
    return owner === host
  }

  const observer = new win.MutationObserver(onMutations)
  if (selector) convertIn(root)
  // The layer has no rows in view until it's set up.
  else
    queueMicrotask(() => {
      if (!layer.isConnected) return
      onMutations(observer.takeRecords())
      claim(textsIn(root), (node) => convert(node, true))
      observer.takeRecords()
    })
  if (isWebKit && selector) {
    // WebKit forgets a subgrid's columns when text in it changes, until the grid
    // around it changes too. react-data-grid's rows are subgrids of its scroller.
    const nudge = root.appendChild(doc.createElement(TAG))
    void nudge.offsetWidth
    nudge.remove()
  }
  watch(root)
  hosts.add(host)
  host.rankText = rankText
  host.ownsPress = ownsPress
  scrollElement.addEventListener("scroll", onScroll, { passive: true })
  requestAlign()

  return {
    place,
    placeRows,
    destroy() {
      hosts.delete(host)
      onMutations(observer.takeRecords())
      win.clearTimeout(timer)
      win.cancelAnimationFrame(frame)
      win.cancelAnimationFrame(waitFrame)
      observer.disconnect()
      scrollElement.removeEventListener("scroll", onScroll)
      restoreIn(root)
    },
  }
}
