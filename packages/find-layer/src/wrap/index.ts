// A text layer for rows whose text wraps, such as chat messages. Each row is a
// box with the app's own class, so the browser breaks its lines as it does in
// the app. Rows sit in hidden blocks, and text nodes are never cut or joined.
import { watchInDev } from "../core/dev-warnings"
import { clearGhostSelection } from "../core/ghost-selection"
import {
  scaleOf,
  scrollAround,
  scrollerScale,
  viewEdgesOf,
  viewportOf,
} from "../core/scale"
import { checkText } from "../core/row-options"
import {
  hiddenCss,
  injectStyles,
  protectHidden,
  warnHiddenInDev,
} from "../core/styles"
import { isBlinkFind, supportsUntilFound } from "../core/support"
import type { TextLayer, TextLayerOptions } from "../core/text-layer"
import { followDrag, selectionIn } from "./drag"
import { editChildren, withLazyMedia } from "./edit"

declare const process: { env: { NODE_ENV?: string } }

interface Block {
  el: HTMLElement
  first: number
  count: number
}

interface Reveal {
  block: Block
  row: HTMLElement | undefined
}

interface Anchor {
  row: HTMLElement
  text: Range | undefined
  /** The top edge of the text, or else of the row, from the top of the view. */
  y: number
  loading: Map<Element, number>
}

const BLOCK_SIZE = 100
const READ_SLICE_MS = 6
const READ_WAIT_MS = 50
const KEPT_SELECTION_ROWS = 500
const SETTLE_MS = 500
const LAND_MS = 150
const HOLD_MS = 1000
const LOAD_MS = 30_000
const STYLE_ID = "find-layer-wrap-styles"

// Rows inherit pointer-events from the block, so a class in any cascade layer
// can turn them off. Chromium's first search wraps hidden bubbles at every
// letter unless they stay on one line. Firefox keeps laying out hidden blocks
// without a top and the positioned rows in them, and renumbering their lists.
export const wrapCss = `${hiddenCss}
.fl-layer{position:absolute;top:0;left:0;right:0;z-index:1;contain:strict;pointer-events:none}
.fl-block{position:absolute;top:0;left:0;right:0;contain:layout;pointer-events:auto}
.fl-block:focus{outline:none}
.fl-block>.fl-row{position:absolute;left:0;right:0}
.fl-block[hidden]>.fl-row,.fl-copy>.fl-block,.fl-copy>.fl-block>.fl-row{position:static}
.fl-block[hidden] *,.fl-row[hidden],.fl-row[hidden] *{text-wrap:nowrap!important}
.fl-block[hidden]{-webkit-text-size-adjust:100%;text-size-adjust:100%}
@supports (-moz-orient:inline){:where(.fl-block[hidden] :is(ul,ol)){counter-reset:none}:where(.fl-block[hidden] li){counter-increment:list-item 0}}
`

function warnHeight(index: number, app: number, own: number) {
  console.warn(
    `find-layer: row ${index} is ${Math.round(app)}px tall in the list but ${Math.round(own)}px in the text layer, so Find can highlight the wrong place. Return the markup the app draws from getText, and give getRowClass the same font, padding and width.`,
  )
}

let warnInDev: typeof warnHeight | undefined
try {
  if (process.env.NODE_ENV !== "production") warnInDev = warnHeight
} catch {
  // Bundlers replace the expression. Without one, process doesn't exist.
}

function topOf(row: HTMLElement) {
  return parseFloat(row.parentElement!.style.top) + parseFloat(row.style.top)
}

function isLoading(row: Element) {
  return Array.from(row.querySelectorAll("img")).some((el) => !el.complete)
}

/** Lays out wrapped rows. Pass it as the `wrap` option of any layer, adapter or hook. */
export function wrapText(options: TextLayerOptions): TextLayer {
  const {
    container,
    scrollElement,
    getText,
    getRowClass,
    getRowId,
    setRowSize,
    onReveal,
    overscan = 3,
    rowHeight = 24,
    getRowStart = (i) => i * rowHeight,
    getRowSize,
  } = options
  const doc = container.ownerDocument
  const win = (doc.defaultView ?? window) as Window & typeof globalThis
  const isWindow =
    scrollElement === win || scrollElement === doc.scrollingElement
  const scroller = (
    isWindow ? doc.scrollingElement : scrollElement
  ) as HTMLElement
  const reaches = supportsUntilFound()
  const isWebKit = reaches && win.navigator.vendor === "Apple Computer, Inc."
  // Only Firefox leaves the vendor empty. It selects the match and jumps there.
  const isAndroid =
    win.navigator.vendor && /Android/.test(win.navigator.userAgent)
  const isBlink = win.navigator.vendor === "Google Inc."
  const hiddenValue = reaches ? "until-found" : ""
  let count = options.count
  let blocks: Block[] = []
  let blockOf = new WeakMap<Element, Block>()
  const shown = new Set<Block>()
  const oversized = new Set<Block>()
  // Blocks that may hold Find's current match.
  let held = new WeakSet<Block>()
  // Rows the app has drawn and measured at the current width.
  let measured = new WeakSet<Element>()
  let pinned: HTMLElement | undefined
  let revealed: Reveal | undefined
  let anchor: Anchor | undefined
  let topRow: HTMLElement
  let lastPlace: number[]
  // The list moves rows as it draws them, so a block that Find on iOS or
  // Android glides to stays put until the scroll ends.
  let aimed: Block | undefined
  let landTimer: ReturnType<typeof setTimeout> | undefined
  let matchBlock: Block | undefined
  let lastRevealAt = -Infinity
  let settleTimer: ReturnType<typeof setTimeout> | undefined
  let lastUpdateAt = -Infinity
  let hasWarnedTall = false
  let warn = warnInDev
  let warnHidden = reaches ? warnHiddenInDev : undefined
  let width = 0
  let observeFrame = 0
  let isDestroyed = false
  let rowsInView = [0, -1]
  let hasNodes = false
  // Custom elements can add text to the copy the layer makes.
  const templateTexts = new WeakMap<HTMLElement, string>()
  // Rows out of view whose text is read once the page is idle.
  const unread = new Set<HTMLElement>()
  let readHandle: number | undefined
  let readCursor = 0
  // Rows a rebuild can move into their new place by id.
  let kept: Map<string, HTMLElement> | undefined
  let rowsById: Map<string, HTMLElement> | undefined
  let isBatching = false

  if (options.injectStyles !== false) injectStyles(container, STYLE_ID, wrapCss)

  const layer = doc.createElement("div")
  layer.className = "fl-layer"
  // Safari's Find doesn't scroll to a match in text it can't select.
  if (isWebKit) layer.style.webkitUserSelect = "text"
  if (options.ariaHidden) layer.setAttribute("aria-hidden", "true")
  container.append(layer)
  const unprotect =
    options.injectStyles !== false ? protectHidden(layer) : undefined

  const observer =
    typeof ResizeObserver === "undefined"
      ? undefined
      : new ResizeObserver(() => {
          if (layer.clientWidth !== width) {
            width = layer.clientWidth
            measured = new WeakSet()
          }
          sync()
        })

  const blockTemplate = doc.createElement("div")
  blockTemplate.className = "fl-block"
  blockTemplate.setAttribute("hidden", hiddenValue)
  const rowTemplate = doc.createElement("div")

  function setHidden(el: HTMLElement, isHidden: boolean) {
    restoreCopy?.()
    if (el.hasAttribute("hidden") === isHidden) return
    if (isHidden) el.setAttribute("hidden", hiddenValue)
    else el.removeAttribute("hidden")
  }

  function contentOf(index: number): string | Node {
    const text = getText(index)
    if (typeof text === "string") return text
    checkText(text, index)
    if (!("nodeType" in text)) return text.join("\t")
    hasNodes = true
    return text
  }

  const rowSize = (index: number) => getRowSize?.(index) ?? rowHeight

  // A list can add a row before it knows where the row starts.
  const hasStart = (index: number) => !index || getRowStart(index) > 0

  function rowStart(index: number) {
    let first = index
    while (!hasStart(first)) first--
    let top = getRowStart(first) || 0
    while (first < index) top += rowSize(first++)
    return top
  }

  const comparesIdsOnly = () => !!getRowId && hasNodes

  function heldText(index: number) {
    const row = rowElement(index)
    if (!comparesIdsOnly()) readRow(row, index)
    const text = comparesIdsOnly()
      ? ""
      : (templateTexts.get(row) ?? row.textContent)
    return (getRowId ? row.id + "\n" : "") + text
  }

  function latestText(index: number) {
    const id = getRowId ? getRowId(index) + "\n" : ""
    if (comparesIdsOnly()) return id
    const content = contentOf(index)
    if (typeof content === "string") return id + content
    const isWaiting = content.ownerDocument === doc && !hasRendered(content)
    return (
      id + (isWaiting ? doc.importNode(content, true) : content).textContent
    )
  }

  function hasLatestText(index: number) {
    try {
      return heldText(index) === latestText(index)
    } catch {
      return false
    }
  }

  // A custom element from a template can add its text only once it's copied.
  function hasRendered(node: Node) {
    const el = node as Element
    const waiting = ":not(:defined)"
    return (
      node.ownerDocument === doc &&
      !el.matches?.(waiting) &&
      !el.querySelector?.(waiting)
    )
  }

  function nameRow(row: HTMLElement, index: number) {
    const name = getRowClass?.(index)
    row.className = name ? `fl-row ${name}` : "fl-row"
    if (getRowId) row.id = getRowId(index)
  }

  function readContent(row: HTMLElement, index: number) {
    const content = contentOf(index)
    if (typeof content !== "string" && content.ownerDocument !== doc)
      templateTexts.set(row, content.textContent!)
    else templateTexts.delete(row)
    return content
  }

  function writeRow(row: HTMLElement, index: number) {
    const content = readContent(row, index)
    // A node may be in use on the page, so the layer takes a copy.
    row.append(
      typeof content === "string"
        ? content
        : doc.importNode(withLazyMedia(content), true),
    )
  }

  // A sort removes a row in one place and adds it in another, in either order.
  function rowWithId(id: string) {
    if (!rowsById) {
      rowsById = new Map()
      for (const block of blocks)
        for (const row of block.el.children)
          rowsById.set(row.id, row as HTMLElement)
      queueMicrotask(() => (rowsById = undefined))
    }
    const row = rowsById.get(id)
    if (!row?.isConnected || row.id !== id) return undefined
    row.replaceWith(rowTemplate.cloneNode(false))
    return row
  }

  function makeRow(index: number, canWait: boolean) {
    const id = comparesIdsOnly() ? getRowId!(index) : undefined
    const old =
      id === undefined ? undefined : kept ? kept.get(id) : rowWithId(id)
    if (old) {
      kept?.delete(id!)
      nameRow(old, index)
      old.removeAttribute("hidden")
      old.style.top = ""
      return old
    }
    const row = rowTemplate.cloneNode(false) as HTMLElement
    nameRow(row, index)
    if (id !== undefined) rowsById?.set(id, row)
    if (canWait) unread.add(row)
    else writeRow(row, index)
    return row
  }

  function makeRows(from: number, to: number, canWait = false) {
    const fragment = doc.createDocumentFragment()
    for (let i = from; i < to; i++) fragment.append(makeRow(i, canWait))
    return fragment
  }

  function readRow(row: HTMLElement, index: number) {
    if (unread.delete(row)) writeRow(row, index)
  }

  function readBlock(block: Block) {
    if (!unread.size) return
    let i = block.first
    for (const row of block.el.children) readRow(row as HTMLElement, i++)
  }

  function readAll() {
    for (const block of blocks) readBlock(block)
    unread.clear()
  }

  // Find can open with no event the page sees, but only from another focus.
  function canWaitToRead() {
    return (
      doc.hasFocus() &&
      !doc.hidden &&
      doc.activeElement?.localName !== "iframe" &&
      doc.readyState === "complete"
    )
  }

  function scheduleRead() {
    if (readHandle !== undefined || !unread.size || isDestroyed) return
    readHandle = win.requestIdleCallback
      ? win.requestIdleCallback(readSlice, { timeout: READ_WAIT_MS })
      : win.setTimeout(readSlice, 0)
  }

  function cancelRead() {
    if (readHandle === undefined) return
    if (win.cancelIdleCallback) win.cancelIdleCallback(readHandle)
    else win.clearTimeout(readHandle)
    readHandle = undefined
  }

  function readSlice() {
    readHandle = undefined
    if (isDestroyed) return
    if (!canWaitToRead()) return readAll()
    const end = performance.now() + READ_SLICE_MS
    let left = blocks.length
    while (unread.size && left-- && performance.now() < end) {
      readCursor = (readCursor + 1) % blocks.length
      readBlock(blocks[readCursor])
    }
    if (left < 0) unread.clear()
    scheduleRead()
  }

  function addBlocks(from: number, to: number, at: number, canWait = false) {
    const before = blocks[at]?.el ?? null
    const fragment = doc.createDocumentFragment()
    const added: Block[] = []
    for (let first = from; first < to; first += BLOCK_SIZE) {
      const end = Math.min(to, first + BLOCK_SIZE)
      const el = blockTemplate.cloneNode(false) as HTMLElement
      el.append(makeRows(first, end, canWait))
      const block = { el, first, count: end - first }
      blockOf.set(el, block)
      added.push(block)
      fragment.append(el)
    }
    layer.insertBefore(fragment, before)
    blocks = blocks.slice(0, at).concat(added, blocks.slice(at))
    return added.length
  }

  function build(keepsRows = false) {
    if (keepsRows && comparesIdsOnly()) {
      kept = new Map()
      for (const block of blocks)
        for (const row of block.el.children)
          kept.set(row.id, row as HTMLElement)
    } else unread.clear()
    layer.replaceChildren()
    blocks = []
    blockOf = new WeakMap()
    measured = new WeakSet()
    shown.clear()
    oversized.clear()
    pinned = revealed = anchor = aimed = matchBlock = undefined
    readCursor = 0
    addBlocks(0, count, 0, canWaitToRead())
    for (const row of kept?.values() ?? []) unread.delete(row)
    kept = undefined
    resize()
    scheduleRead()
  }

  function blockIndexAt(index: number) {
    let lo = 0
    let hi = blocks.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (blocks[mid].first <= index) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  function rowElement(index: number) {
    const block = blocks[blockIndexAt(index)]
    return block.el.children[index - block.first] as HTMLElement
  }

  function rowElementOf(node: Node | null | undefined) {
    if (!node || !layer.contains(node)) return undefined
    const el = node.nodeType === 1 ? (node as Element) : node.parentElement
    let row = el?.closest<HTMLElement>(".fl-row")
    while (row && !blockOf.has(row.parentElement!))
      row = row.parentElement!.closest<HTMLElement>(".fl-row")
    return row ?? undefined
  }

  function indexOf(row: HTMLElement) {
    const block = blockOf.get(row.parentElement!)!
    return block.first + Array.prototype.indexOf.call(block.el.children, row)
  }

  function rowOf(node: Node) {
    const row = rowElementOf(node)
    return row && indexOf(row)
  }

  // Heights include margins, which place a bubble inside the app's row. A pixel
  // off makes the list scroll to correct it, which stops Find on iOS.
  function ownHeight(row: HTMLElement) {
    const style = win.getComputedStyle(row)
    const parts = [style.marginTop, style.marginBottom]
    const zoom = row.currentCSSZoom || 1
    const exactOf = (el: HTMLElement) =>
      el.getBoundingClientRect().height / zoom + 0.01
    let height = exactOf(row)
    // A transform changes rects but not computed heights, which WebKit rounds
    // when zoomed. Its offsetHeight can then be almost 2px off by itself.
    if (Math.abs(exactOf(layer) - layer.offsetHeight) >= 2) {
      height = 0
      parts.push(style.height)
      if (style.boxSizing !== "border-box")
        parts.push(
          style.paddingTop,
          style.paddingBottom,
          style.borderTopWidth,
          style.borderBottomWidth,
        )
    } else if (Math.abs(height - row.offsetHeight) >= 1)
      height = row.offsetHeight
    for (const part of parts) height += parseFloat(part) || 0
    return Math.round(height)
  }

  function resize() {
    const height = count ? rowStart(count - 1) + rowSize(count - 1) : 0
    // The last block's real rows can end below the list's guessed height.
    const last = aimed && placedRows(aimed).at(-1)
    const end = last ? topOf(last) + ownHeight(last) : 0
    layer.style.height = `${Math.max(height, end)}px`
    // The layer can't report a new height while the app's rows report theirs.
    observer?.unobserve(layer)
    win.cancelAnimationFrame(observeFrame)
    observeFrame = win.requestAnimationFrame(() => {
      if (!isDestroyed) observer?.observe(layer)
    })
  }

  function placeBlock({ el, first }: Block) {
    const base = rowStart(first)
    el.style.top = `${base}px`
    let i = first
    for (const row of el.children)
      (row as HTMLElement).style.top = `${rowStart(i++) - base}px`
  }

  function showBlock(block: Block) {
    readBlock(block)
    if (!shown.has(block)) placeBlock(block)
    shown.add(block)
    setHidden(block.el, false)
  }

  function hideBlock(block: Block) {
    shown.delete(block)
    setHidden(block.el, true)
    // Only the block stays hidden, so the browser can skip its rows together.
    for (const row of block.el.children) setHidden(row as HTMLElement, false)
  }

  const viewport = () =>
    viewportOf(container, layer, isWindow ? undefined : scroller, win)

  const isNear = (a: number, b: number) => Math.abs(a - b) <= 0.5

  function scrollBy(top: number) {
    if (!isNear(top, 0)) scroller.scrollBy({ top, behavior: "instant" })
  }

  // The scroller's scale is rounded, so the second pass corrects a long jump.
  function scrollToTop(top: number) {
    for (let pass = 0; pass < 2; pass++) {
      const view = viewport()
      scrollBy((top - view.top) * view.scale)
    }
  }

  function rowAt(y: number) {
    let lo = 0
    let hi = count - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (rowStart(mid) <= y) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  // TanStack draws up to the first row that ends at the bottom edge or below
  // it. When the edge falls in a gap, that's the row after the gap.
  function lastRowAt(bottom: number) {
    const endOf = (i: number) => rowStart(i) + rowSize(i)
    let i = rowAt(bottom)
    if (i < count - 1 && endOf(i) < bottom) i++
    while (i > 0 && endOf(i - 1) >= bottom) i--
    return i
  }

  function selectedRange(): AbstractRange | undefined {
    const selection = doc.getSelection()
    if (!selection?.rangeCount) return undefined
    const root = layer.getRootNode()
    // WebKit retargets both selection endpoints to the host's parent.
    if (isWebKit && root instanceof win.ShadowRoot)
      return selection.getComposedRanges({ shadowRoots: [root] })[0]
    return selection.getRangeAt(0)
  }

  function selectedRows(): [number, number] | undefined {
    const range = selectedRange()
    if (!range) return undefined
    const start = rowOf(range.startContainer)
    const end = rowOf(range.endContainer)
    const from = start ?? end
    if (from === undefined) return undefined
    return [from, end ?? from]
  }

  // Firefox and WebKit select the match. Chromium keeps it private.
  function selectedMatch(block: Block) {
    const range = selectedRange()
    if (!range || range.collapsed || !block.el.contains(range.startContainer))
      return undefined
    const row = rowElementOf(range.startContainer)
    if (!row) return undefined
    return { row, range: copyRange(range) }
  }

  function copyRange(range: AbstractRange) {
    const live = doc.createRange()
    live.setStart(range.startContainer, range.startOffset)
    live.setEnd(range.endContainer, range.endOffset)
    return live
  }

  function sync() {
    if (isDestroyed || !count) return
    const view = viewport()
    const from = Math.max(0, rowAt(view.top) - overscan)
    const to = Math.min(count - 1, lastRowAt(view.top + view.height) + overscan)
    rowsInView = [from, to]
    if (pinned && !revealed) {
      const index = indexOf(pinned)
      if (index >= from && index <= to) pinned = undefined
    }
    const pin = pinned ? indexOf(pinned) : -1
    const selected = selectedRows()
    // A drag can cross more rows than fit in view, and copying skips hidden ones.
    const isLong = selected && selected[1] - selected[0] > KEPT_SELECTION_ROWS
    const isSelected = (i: number) =>
      !!selected &&
      (isLong
        ? i === selected[0] || i === selected[1]
        : i >= selected[0] && i <= selected[1])
    for (const block of shown) {
      const last = block.first + block.count - 1
      const isKept =
        (block.first <= to && last >= from) ||
        (pin >= block.first && pin <= last) ||
        block === revealed?.block ||
        (!!selected && selected[0] <= last && selected[1] >= block.first)
      if (!isKept) hideBlock(block)
    }
    for (let k = blockIndexAt(from); k < blocks.length; k++) {
      if (blocks[k].first > to) break
      showBlock(blocks[k])
    }
    for (const block of shown) {
      // Chromium hasn't said which row it's about to scroll to.
      if (block === revealed?.block && !revealed.row) continue
      let i = block.first
      for (const child of block.el.children) {
        const row = child as HTMLElement
        const isInView = i >= from && i <= to
        const isKept =
          isInView ||
          i === pin ||
          (isSelected(i) && !row.hasAttribute("hidden"))
        setHidden(row, !isKept)
        i++
      }
    }
    for (const block of oversized) if (canSplit(block)) splitBlock(block)
    scheduleSettle()
  }

  // Returns the rows' real heights, after sending the list those it only guessed.
  function reportSizes(first: number, rows: HTMLElement[]) {
    const sizes = rows.map(ownHeight)
    if (!setRowSize) return sizes
    let hasChanged = false
    // Last to first, so one resize doesn't shift the rows still to come.
    for (let j = rows.length - 1; j >= 0; j--) {
      if (measured.has(rows[j])) continue
      if (Math.abs(sizes[j] - rowSize(first + j)) < 1) continue
      if (!hasLatestText(first + j)) continue
      setRowSize(first + j, sizes[j])
      hasChanged = true
    }
    if (hasChanged) place()
    return sizes
  }

  function place() {
    resize()
    for (const block of shown) if (block !== aimed) placeBlock(block)
  }

  // Leaves out messages that arrived while the block stays put.
  const placedRows = ({ el }: Block) =>
    (Array.from(el.children) as HTMLElement[]).filter((row) => row.style.top)

  // A list without setRowSize keeps its guesses until it draws the rows, so the
  // block is stacked by real heights and no row covers the match meanwhile.
  function openBlock(block: Block) {
    showBlock(block)
    const rows = placedRows(block)
    for (const row of rows) setHidden(row, false)
    const sizes = reportSizes(block.first, rows)
    let bottom = -Infinity
    rows.forEach((row, j) => {
      const top = Math.max(bottom, parseFloat(row.style.top))
      row.style.top = `${top}px`
      bottom = top + sizes[j]
    })
  }

  function openRow(row: HTMLElement) {
    const block = blockOf.get(row.parentElement!)!
    showBlock(block)
    setHidden(row, false)
    reportSizes(indexOf(row), [row])
  }

  // Find on iOS never says which row it found. It glides to where the match is
  // now, and a row measured on the way would move the match or stop the glide.
  // So every row it can pass is measured first, and the glide starts nearby.
  function openUnselected(block: Block) {
    const last = block.first + block.count - 1
    const { top, height } = viewport()
    const before = rowStart(block.first)
    const isNear = before < top + height && rowStart(last) + rowSize(last) > top
    const previous = blocks[blocks.indexOf(block) - 1]
    if (previous && setRowSize) openBlock(previous)
    openBlock(block)
    const start = rowStart(block.first)
    const next = isNear
      ? top + start - before
      : (start + rowStart(last) + rowSize(last) - height) / 2
    if (!setRowSize) {
      aimed = block
      resize()
    }
    scrollToTop(next)
  }

  function land() {
    if (!aimed || isDestroyed) return
    const row = (!isWebKit && revealed?.row) || rowNearMatch(aimed)
    aimed = undefined
    // The app may have scrolled somewhere else meanwhile.
    if (!row || isOutside(row.getBoundingClientRect())) {
      revealed = undefined
      place()
    } else {
      lastRevealAt = performance.now()
      holdRevealed(row)
    }
    // Shows messages that arrived meanwhile.
    if (!isWebKit) sync()
  }

  // Chromium doesn't say where the match is. It centers it, unless the list's
  // start or end is in the way.
  function matchPlace() {
    const { scrollTop, clientHeight, scrollHeight } = scroller
    if (scrollTop <= 0) return 0
    return scrollTop + clientHeight >= scrollHeight - 1 ? 1 : 0.5
  }

  function rowNearMatch(block: Block) {
    const view = viewport()
    const line = view.top + view.height * matchPlace()
    let row: HTMLElement | undefined
    for (const next of placedRows(block)) {
      if (row && topOf(next) > line) break
      row = next
    }
    return row
  }

  function holdRevealed(row: HTMLElement | undefined) {
    revealed = undefined
    if (!row) return
    pinned = row
    hold(row)
  }

  function startReveal(block: Block, row: HTMLElement | undefined) {
    revealed = { block, row }
    matchBlock = block
    held = new WeakSet([block])
    pinned = row
    anchor = aimed = undefined
    if (!isWebKit) place()
    clearTimeout(landTimer)
    lastRevealAt = performance.now()
  }

  function finishReveal({ block, row }: Reveal) {
    onReveal?.({
      row: row && indexOf(row),
      groupStart: block.first,
      groupCount: block.count,
    })
    win.requestAnimationFrame(showMatch)
    scheduleSettle()
  }

  function onBeforeMatch(event: Event) {
    const target = event.target as HTMLElement
    const block = blockOf.get(target.closest(".fl-block")!)
    if (!block) return
    const row = rowElementOf(target) ?? selectedMatch(block)?.row
    startReveal(block, row)
    if (isWebKit && !selectedMatch(block)) openUnselected(block)
    // WebKit scrolls before it reveals the match, so there a known row is
    // measured and centered afterwards.
    else if (!isWebKit || !row) {
      if (target === block.el) openBlock(block)
      else openRow(row!)
      if (isAndroid && !row) {
        aimed = block
        resize()
        // Nothing scrolls when the match is already in view.
        landTimer = setTimeout(land, HOLD_MS)
      }
    }
    finishReveal({ block, row })
  }

  // The browser has just centered the match. Runs before the virtualizer's own
  // scroll listener, which can measure rows above the match and move it.
  function onNativeScroll() {
    if (!aimed && revealed) {
      const { block, row } = revealed
      const match = selectedMatch(block)
      if (isWebKit && !match) return
      // A match still away means a glide, which Chrome on Android also makes in
      // desktop site mode, where it hides the platform.
      if (match || !isAway(block, row))
        return holdRevealed(match?.row ?? row ?? rowNearMatch(block))
      aimed = block
    }
    if (!aimed) return
    clearTimeout(landTimer)
    if (!("onscrollend" in win)) landTimer = setTimeout(land, LAND_MS)
  }

  function onScrollEnd() {
    if (!aimed) return
    // WebKit's block is in view before Find scrolls, so that says nothing there.
    if (!isWebKit && !isAway(aimed)) return land()
    // The end of an earlier scroll, unless nothing scrolls after it.
    clearTimeout(landTimer)
    landTimer = setTimeout(land, LAND_MS)
  }

  function textToHold(row: HTMLElement) {
    if (!row.querySelector("img")) return undefined
    const match = selectedMatch(blockOf.get(row.parentElement!)!)
    if (match?.row === row) return match.range
    const [top, bottom] = viewEdges()
    const line = top + (bottom - top) * matchPlace()
    const walker = doc.createTreeWalker(row, win.NodeFilter.SHOW_TEXT)
    let text: Range | undefined
    while (walker.nextNode()) {
      const range = doc.createRange()
      range.selectNodeContents(walker.currentNode)
      const box = range.getBoundingClientRect()
      if (box.height && box.top <= line) text = range
    }
    return text
  }

  function textOffset({ row, text }: Anchor) {
    if (!text) return 0
    const { top } = text.getBoundingClientRect()
    return (top - row.getBoundingClientRect().top) / scaleOf(layer)
  }

  function noteLoading({ row, loading }: Anchor) {
    const { top, height } = viewport()
    const to = Math.min(indexOf(row), rowAt(top + height))
    let hasLoaded = false
    for (let i = Math.max(0, rowAt(top) - overscan); i <= to; i++) {
      const el = rowElement(i)
      const size = rowSize(i)
      if (!loading.has(el) && !isLoading(el)) continue
      hasLoaded ||= (loading.get(el) ?? size) !== size
      loading.set(el, size)
    }
    return hasLoaded
  }

  // The browser can size the layer's copy of an image after the app's own.
  const imageObserver =
    typeof ResizeObserver === "undefined"
      ? undefined
      : new ResizeObserver(() => holdAnchor(true))

  function hold(row: HTMLElement) {
    anchor = { row, text: textToHold(row), y: 0, loading: new Map() }
    anchor.y = topOf(row) + textOffset(anchor) - viewport().top
    imageObserver?.disconnect()
    for (const image of row.querySelectorAll("img"))
      imageObserver?.observe(image)
    notePlace()
    place()
    holdAnchor()
  }

  // When a list scrolls because rows changed height, one of these stays the
  // same: an edge of the row at the top of the view, or being at the end. A
  // list can also do so after the layer has already corrected the scroll.
  function readPlace() {
    const { scrollTop, clientHeight, scrollHeight } = scroller
    const index = rowOf(topRow) || 0
    const start = rowStart(index) - viewport().top
    const isAtEnd = scrollTop + clientHeight >= scrollHeight - 1
    const end = start + rowSize(index)
    return [scrollTop, scrollTop, start, end, isAtEnd ? 0 : NaN]
  }

  function notePlace(corrected = 0) {
    topRow = rowElement(rowAt(viewport().top))
    lastPlace = readPlace()
    lastPlace[1] += corrected
  }

  function holdAnchor(hasLoaded = false) {
    if (!anchor) return
    const age = performance.now() - lastRevealAt
    const { row, text, y, loading } = anchor
    if (age > (loading.size ? LOAD_MS : HOLD_MS)) return
    if (text?.collapsed) return hold(row)
    const index = indexOf(row)
    const place = readPlace()
    const same = place.map((at, i) => isNear(at, lastPlace[i]))
    const { scrollHeight, clientHeight } = scroller
    const hasListShrunk =
      place[4] === 0 && lastPlace[0] > scrollHeight - clientHeight + 1
    if (!hasListShrunk && !same.includes(true)) {
      const isOnTheWay =
        (y > viewport().height || y < -rowSize(index)) &&
        Math.abs(topOf(row) - viewport().top) < Math.abs(y)
      // The app scrolled, unless the browser is still on its way to the match.
      anchor = undefined
      if (isOnTheWay) hold(row)
      return
    }
    let offset = textOffset(anchor)
    const hasListCorrected = same[1] && !same[0]
    hasLoaded ||= hasListShrunk || hasListCorrected
    if (!noteLoading(anchor) && !hasLoaded && age > HOLD_MS) {
      anchor.y = rowStart(index) + offset - viewport().top
      return notePlace()
    }
    const { scrollTop } = scroller
    offset -= y
    // The list draws and measures a row only while the view is inside the
    // height it guessed.
    if (!setRowSize && rowSize(index) < ownHeight(row) - 1)
      offset = Math.min(offset, rowSize(index) / 2)
    scrollToTop(rowStart(index) + offset)
    const corrected = scroller.scrollTop - scrollTop
    if (corrected || !isNear(scrollTop, lastPlace[0])) notePlace(corrected)
  }

  const viewEdges = () => viewEdgesOf(isWindow ? undefined : scroller, win)

  function center(target: Range | HTMLElement) {
    for (let pass = 0; pass < 2; pass++) {
      const [top, bottom] = viewEdges()
      const box = target.getBoundingClientRect()
      scrollBy(
        (box.top + box.bottom - top - bottom) /
          2 /
          scrollerScale(layer, isWindow ? undefined : scroller),
      )
    }
  }

  function isOutside(box: { top: number; bottom: number }) {
    const [top, bottom] = viewEdges()
    return box.bottom <= top || box.top >= bottom
  }

  function isAway(block: Block, row?: HTMLElement) {
    const rows = row ? [row] : placedRows(block)
    if (!rows.length) return true
    const { top } = rows[0].getBoundingClientRect()
    const { bottom } = rows.at(-1)!.getBoundingClientRect()
    return isOutside({ top, bottom })
  }

  function showRange(row: HTMLElement, range: Range) {
    const [top, bottom] = viewEdges()
    const box = range.getBoundingClientRect()
    if (box.top >= top && box.bottom <= bottom) return
    center(range)
    hold(row)
    sync()
  }

  // Covers what the browser's own scroll leaves out of view.
  function showMatch() {
    if (isDestroyed || !matchBlock?.el.isConnected) return
    if (performance.now() - lastRevealAt > HOLD_MS) return
    const match = selectedMatch(matchBlock)
    if (match) {
      if (aimed) {
        aimed = undefined
        place()
      }
      const isNew = !!revealed
      openRow(match.row)
      pinned = match.row
      revealed = undefined
      showRange(match.row, match.range)
      // WebKit can select the match before it reports the scroll.
      if (isWebKit && isNew && anchor?.row !== match.row) hold(match.row)
      if (isWebKit && !isWindow) scrollAround(scroller, match.range, win)
      return
    }
    if (isWebKit || aimed || !pinned || (revealed && !revealed.row)) return
    const box = pinned.getBoundingClientRect()
    if (!isOutside(box)) return
    if (options.scrollToRow) options.scrollToRow(indexOf(pinned))
    else center(pinned)
  }

  let restoreCopy: (() => void) | undefined
  let hasStarted = false

  function showForCopy(event: Event) {
    const selection = selectionIn(layer.getRootNode())
    if (event.defaultPrevented || !selection) return
    readAll()
    // WebKit needs both ends visible when it selects the page.
    const all = event.type === "selectstart"
    if (all ? event.target !== doc.body : selection.isCollapsed) return
    const range = all ? undefined : selection.getRangeAt(0).cloneRange()
    restoreCopy?.()
    // Blink clips a page-wide selection to the rows in view and caches that
    // range, but `containsNode()` looks again once the layer has text at an end.
    let isClipped = false
    if (isBlink && range?.intersectsNode(layer)) {
      const probe = doc.createElement("p")
      probe.textContent = "."
      for (const place of ["prepend", "append"] as const) {
        layer[place](probe)
        isClipped ||=
          !range.intersectsNode(probe) && selection.containsNode(probe, true)
      }
      probe.remove()
    }
    const written = all
      ? Array.from(layer.querySelectorAll(":scope>*>.fl-row")).filter((row) =>
          row.textContent!.trim(),
        )
      : []
    const hidden = Array.from(
      layer.querySelectorAll<HTMLElement>(":scope>[hidden],:scope>*>[hidden]"),
    ).filter((el) =>
      range
        ? isClipped || range.intersectsNode(el)
        : el.matches(":first-child,:last-child") ||
          el.contains(written[0]) ||
          el.contains(written.at(-1)!),
    )
    // Chromium joins the text of positioned rows without a line break.
    if (!hidden.length && !range?.intersectsNode(layer)) return
    for (const el of hidden) setHidden(el, false)
    layer.classList.add("fl-copy")
    // WebKit caches the visible endpoints even after their rows are revealed.
    if (
      range &&
      isWebKit &&
      hidden.some(
        (el) =>
          el.contains(selection.anchorNode) || el.contains(selection.focusNode),
      )
    )
      selection.extend(selection.focusNode!, selection.focusOffset)
    // Microtasks run before the browser reads the selection.
    restoreCopy = () => {
      restoreCopy = undefined
      layer.classList.remove("fl-copy")
      for (const el of hidden) setHidden(el, true)
    }
    win.requestAnimationFrame(() => restoreCopy?.())
  }

  // The layer's own style is for Find, so the mouse follows the app's styles.
  function onMouseDown() {
    hasStarted = false
    if (win.getComputedStyle(container).webkitUserSelect === "none")
      layer.style.webkitUserSelect = ""
  }

  function onSelectStart(event: Event) {
    hasStarted = true
    showForCopy(event)
  }

  // WebKit leaves a range with no text after a drag there, and the rows in it
  // would show as selected.
  function onMouseEnd() {
    if (layer.style.webkitUserSelect) return
    const selection = doc.getSelection()!
    const range = hasStarted && !`${selection}`.trim() && selectedRange()
    if (range && copyRange(range).intersectsNode(layer))
      selection.removeAllRanges()
    layer.style.webkitUserSelect = "text"
  }

  // Chromium reveals nothing when the match is already visible.
  function onFindKey(event: KeyboardEvent) {
    const { key, ctrlKey, metaKey, altKey } = event
    // Firefox also opens Find on a slash or an apostrophe.
    if (key === "F3" || key === "/" || key === "'" || ctrlKey || metaKey)
      readAll()
    if (
      key === "F3" ||
      ((ctrlKey || metaKey) && !altKey && /^[fg]$/i.test(key))
    )
      for (const block of shown) held.add(block)
  }

  function onFocusLoss() {
    if (!canWaitToRead()) readAll()
  }

  // WebKit can select a match without revealing it when it found the match
  // while the row was still in view.
  function onSelectionChange() {
    if (!isWebKit) clearGhostSelection(doc)
    else if (revealed) return showMatch()
    const range = selectedRange()
    if (!range || range.collapsed) return
    const row = rowElementOf(range.startContainer)
    if (!row || rowElementOf(range.endContainer) !== row) return
    const block = blockOf.get(row.parentElement!)!
    if (!isWebKit || (shown.has(block) && !row.hasAttribute("hidden"))) {
      const { startContainer: node, startOffset: at } = range
      if (
        anchor &&
        (anchor.row !== row || anchor.text?.comparePoint(node, at))
      ) {
        lastRevealAt = performance.now()
        hold(row)
      }
      return
    }
    startReveal(block, row)
    openRow(row)
    finishReveal({ block, row })
    showMatch()
  }

  // A button outside the scroller can scroll it, but doesn't stop a glide.
  function onPagePress() {
    if (!aimed) anchor = undefined
  }

  function dropAnchor() {
    if (!aimed) {
      anchor = undefined
      return
    }
    // The list still has to draw and measure the rows around the match.
    land()
    clearTimeout(landTimer)
    landTimer = setTimeout(dropAnchor, LAND_MS)
  }

  function measure() {
    place()
    holdAnchor()
    sync()
    reportKeptRows()
  }

  // The list doesn't draw rows kept open out of view, so only the layer knows
  // their height, and a guess would let them cover the rows below.
  function reportKeptRows() {
    const kept = new Set([pinned])
    for (const index of selectedRows() ?? []) kept.add(rowElement(index))
    for (const row of kept)
      if (row && !row.hasAttribute("hidden")) reportSizes(indexOf(row), [row])
  }

  function scheduleSettle() {
    clearTimeout(settleTimer)
    settleTimer = setTimeout(settle, SETTLE_MS)
  }

  // Once scrolling and measuring stop, the app has drawn every row in view.
  function settle() {
    if (isDestroyed || !count) return
    // A list can't measure its rows in a hidden tab.
    if (doc.hidden)
      return doc.addEventListener("visibilitychange", scheduleSettle, {
        once: true,
      })
    if (performance.now() - lastRevealAt < HOLD_MS) return scheduleSettle()
    if (!Array.from(anchor?.loading.keys() ?? []).some(isLoading))
      anchor = undefined
    land()
    if (revealed) {
      revealed = undefined
      sync()
      return
    }
    const view = viewport()
    const height = rowStart(count - 1) + rowSize(count - 1)
    if (!hasWarnedTall && height * win.devicePixelRatio > 2 ** 24) {
      hasWarnedTall = true
      console.warn(
        `find-layer: at ${Math.round(height)}px, native Find may scroll to the wrong row or miss matches. Paginate or load fewer rows.`,
      )
    }
    const hidden =
      warnHidden && layer.querySelector(":scope>[hidden],:scope>*>[hidden]")
    if (hidden) {
      warnHidden!(hidden)
      warnHidden = undefined
    }
    const to = rowAt(view.top + view.height - 1)
    for (let i = rowAt(view.top); i <= to; i++) {
      const row = rowElement(i)
      measured.add(row)
      if (!warn || !hasStart(i)) continue
      // The list can take a frame to measure a message that just grew.
      if (performance.now() - lastUpdateAt < SETTLE_MS) {
        scheduleSettle()
        continue
      }
      const own = ownHeight(row)
      if (Math.abs(own - rowSize(i)) <= 1) continue
      warn(i, rowSize(i), own)
      warn = undefined
    }
  }

  // Splitting replaces text nodes, so it waits until Find and the selection
  // have left the block.
  function canSplit(block: Block) {
    return !shown.has(block) && !held.has(block) && !block.el.matches(":target")
  }

  function splitBlock(block: Block) {
    oversized.delete(block)
    const at = blocks.indexOf(block)
    if (at < 0) return
    for (const row of block.el.children) unread.delete(row as HTMLElement)
    blocks.splice(at, 1)
    addBlocks(block.first, block.first + block.count, at)
    block.el.remove()
  }

  function shiftBlocks(from: number, delta: number) {
    for (let k = from; k < blocks.length; k++) blocks[k].first += delta
  }

  function growBlock(k: number, index: number, n: number) {
    const block = blocks[k]
    const before = block.el.children[index - block.first] ?? null
    const rows = makeRows(index, index + n)
    if (!isWebKit && block === aimed)
      for (const row of rows.children) setHidden(row as HTMLElement, true)
    block.el.insertBefore(rows, before)
    block.count += n
    if (block.count > BLOCK_SIZE * 2) oversized.add(block)
    shiftBlocks(k + 1, n)
  }

  function insert(index: number, n = 1) {
    if (n <= 0) return
    index = Math.max(0, Math.min(index, count))
    count += n
    const k = blocks.length ? blockIndexAt(index) : 0
    const block = blocks[k]
    if (!block) addBlocks(0, n, 0)
    else if (index === count - n) {
      const grown = Math.min(n, Math.max(0, BLOCK_SIZE - block.count))
      if (grown) growBlock(k, index, grown)
      addBlocks(index + grown, count, k + 1)
    } else if (index > block.first || block.count + n <= BLOCK_SIZE)
      growBlock(k, index, n)
    else {
      const added = addBlocks(index, index + n, k)
      shiftBlocks(k + added, n)
    }
    if (!isBatching) measure()
  }

  function remove(index: number, n = 1) {
    index = Math.max(0, index)
    n = Math.min(n, count - index)
    if (n <= 0) return
    const from = blockIndexAt(index)
    let left = n
    let k = from
    while (left > 0) {
      const block = blocks[k]
      const at = Math.max(0, index - block.first)
      const size = Math.min(block.count - at, left)
      for (let j = 0; j < size; j++) {
        const row = block.el.children[at] as HTMLElement
        if (pinned === row) pinned = undefined
        if (revealed?.row === row) revealed = undefined
        if (anchor?.row === row) anchor = undefined
        unread.delete(row)
        row.remove()
      }
      block.count -= size
      left -= size
      if (block.count) {
        if (at === 0) block.first = index
        k++
        continue
      }
      block.el.remove()
      blocks.splice(k, 1)
      shown.delete(block)
      oversized.delete(block)
      if (revealed?.block === block) revealed = undefined
      if (matchBlock === block) matchBlock = undefined
      if (aimed === block) aimed = undefined
    }
    shiftBlocks(k, -n)
    count -= n
    if (!isBatching) measure()
  }

  function update(index: number) {
    if (index < 0 || index >= count) return
    const row = rowElement(index)
    unread.delete(row)
    measured.delete(row)
    lastUpdateAt = performance.now()
    anchor?.loading.delete(row)
    nameRow(row, index)
    rowsById?.set(row.id, row)
    const content = readContent(row, index)
    const isInUse = typeof content !== "string" && hasRendered(content)
    const node =
      typeof content === "string"
        ? doc.createTextNode(content)
        : isInUse
          ? content
          : doc.importNode(withLazyMedia(content), true)
    editChildren(row, node.nodeType === 11 ? node.childNodes : [node], isInUse)
  }

  function positionAt(row: HTMLElement, offset: number): [Text, number] {
    const walker = doc.createTreeWalker(row, win.NodeFilter.SHOW_TEXT)
    let node = walker.nextNode() as Text
    for (;;) {
      if (offset <= node.length) return [node, offset]
      const next = walker.nextNode() as Text | null
      if (!next) return [node, node.length]
      offset -= node.length
      node = next
    }
  }

  function selectRange(range: Range) {
    const selection = doc.getSelection()
    const { startContainer, startOffset, endContainer, endOffset } = range
    selection?.setBaseAndExtent(
      startContainer,
      startOffset,
      endContainer,
      endOffset,
    )
  }

  function select(index: number, cell: number, start: number, end: number) {
    if (index < 0 || index >= count) return undefined
    const text = getText(index)
    if (Array.isArray(text))
      for (const { length } of text.slice(0, cell)) {
        start += length + 1
        end += length + 1
      }
    const row = rowElement(index)
    readRow(row, index)
    pinned = row
    revealed = undefined
    openRow(row)
    if (!row.textContent) return undefined
    const range = doc.createRange()
    range.setEnd(...positionAt(row, end))
    // A match that starts where one text node ends belongs to the next one.
    const [node, offset] = positionAt(row, start + 1)
    range.setStart(node, Math.max(0, offset - 1))
    selectRange(range)
    if (!isOutside(row.getBoundingClientRect())) {
      lastRevealAt = performance.now()
      showRange(row, range)
    }
    return range
  }

  // Firefox starts a new query at the focused element. WebKit skips a match
  // equal to the selection, so there the selection collapses before it.
  function focusRow(index: number) {
    if (index < 0 || index >= count) return
    const row = rowElement(index)
    const { el } = blockOf.get(row.parentElement!)!
    const selected = selectedRange()
    const range =
      selected && el.contains(selected.startContainer)
        ? copyRange(selected)
        : undefined
    pinned = row
    openRow(row)
    // Blink searches from the selection, and ignores aria-hidden around focus.
    if (options.ariaHidden && isBlinkFind(win)) return
    if (!el.hasAttribute("tabindex")) el.tabIndex = -1
    el.focus({ preventScroll: true })
    if (!range) return
    if (isWebKit) range.collapse(true)
    selectRange(range)
  }

  const scrollTarget: EventTarget = isWindow ? win : scrollElement

  function toggleListeners(method: "addEventListener" | "removeEventListener") {
    scrollTarget[method]("scroll", onNativeScroll, true)
    scrollTarget[method]("scroll", sync)
    scrollTarget[method]("scrollend", onScrollEnd)
    for (const type of ["wheel", "pointerdown", "keydown", "touchstart"])
      scrollTarget[method](type, dropAnchor, { passive: true })
    win[method]("pointerdown", onPagePress, true)
    win[method]("resize", sync)
    win[method]("blur", onFocusLoss)
    doc[method]("visibilitychange", onFocusLoss)
    layer[method]("beforematch", onBeforeMatch)
    doc[method]("keydown", onFindKey as EventListener, true)
    if (isWebKit) {
      doc[method]("selectstart", onSelectStart)
      doc[method]("mousedown", onMouseDown, true)
      for (const type of ["mouseup", "drag", "contextmenu"])
        doc[method](type, onMouseEnd, true)
    }
    doc[method]("copy", showForCopy)
    doc[method]("selectionchange", onSelectionChange)
  }

  build()
  toggleListeners("addEventListener")
  const stopFollowing = followDrag({
    container,
    layer,
    pane: isWindow ? container : scroller,
    sync,
    viewEdges,
    rowElementOf,
    rowAtY(y) {
      const top = (y - layer.getBoundingClientRect().top) / scaleOf(layer)
      return count ? rowElement(rowAt(top)) : undefined
    },
  })
  if (!isWindow) {
    // Virtua can mount the layer while WebKit is delivering this scroller's resize.
    const observe = () => {
      if (!isDestroyed) observer?.observe(scroller)
    }
    if (isWebKit) win.requestAnimationFrame(observe)
    else observe()
  }
  sync()
  const rows = {
    inView: () => rowsInView,
    heldText,
    latestText,
    batch(run: () => void) {
      isBatching = true
      try {
        run()
      } finally {
        isBatching = false
        measure()
      }
    },
    reorder(next: number) {
      count = next
      build(true)
      sync()
    },
  }
  const stopWatching = watchInDev?.(
    layer,
    isWindow ? container : scroller,
    rows,
    false,
  )

  return {
    element: layer,
    reachesHiddenRows: reaches,
    get count() {
      return count
    },
    sync,
    measure,
    update,
    insert,
    remove,
    setCount(next) {
      insert(count, next - count)
      remove(next, count - next)
    },
    reset(next = count) {
      count = next
      build()
      sync()
    },
    rowOf,
    rowOfSelection() {
      return rowOf(selectedRange()?.startContainer ?? doc)
    },
    select,
    focusRow,
    setColumns() {},
    rows,
    stats() {
      return {
        groups: blocks.length,
        shownGroups: shown.size,
        splitRows: 0,
        nodes: blocks.length + count,
      }
    },
    destroy() {
      isDestroyed = true
      cancelRead()
      unread.clear()
      stopWatching?.()
      clearTimeout(settleTimer)
      clearTimeout(landTimer)
      win.cancelAnimationFrame(observeFrame)
      toggleListeners("removeEventListener")
      stopFollowing()
      observer?.disconnect()
      imageObserver?.disconnect()
      layer.remove()
      unprotect?.()
    },
  }
}
