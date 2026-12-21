// A text layer for rows whose text wraps, such as chat messages. Each row is a
// box with the app's own class, so the browser breaks its lines as it does in
// the app. Rows sit in hidden blocks, and text nodes are never cut or joined.
import { clearGhostSelection } from "../core/ghost-selection"
import { injectStyles } from "../core/styles"
import { supportsUntilFound } from "../core/support"
import type { TextLayer, TextLayerOptions } from "../core/text-layer"
import { editChildren } from "./edit"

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
  /** The row's top edge, from the top of the view. */
  y: number
}

const BLOCK_SIZE = 100
const KEPT_SELECTION_ROWS = 500
const SETTLE_MS = 500
const HOLD_MS = 1000
const STYLE_ID = "find-layer-wrap-styles"

// Rows inherit pointer-events from the block, so a class in any cascade layer
// can turn them off. Chromium's first search wraps hidden bubbles at every
// letter unless they stay on one line, and Firefox lays out positioned rows
// again even in a hidden block.
export const wrapCss = `
.fl-layer{position:absolute;top:0;left:0;right:0;z-index:1;contain:strict;pointer-events:none}
.fl-block{position:absolute;left:0;right:0;contain:layout;pointer-events:auto}
.fl-block:focus{outline:none}
.fl-block>.fl-row{position:absolute;left:0;right:0}
.fl-block[hidden]>.fl-row{position:static}
.fl-block[hidden] *,.fl-row[hidden],.fl-row[hidden] *{text-wrap:nowrap!important}
.fl-block[hidden]{-webkit-text-size-adjust:100%;text-size-adjust:100%}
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
    getRowStart: rowStart = (i) => i * rowHeight,
    getRowSize: rowSize = () => rowHeight,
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
  let matchBlock: Block | undefined
  let lastRevealAt = -Infinity
  let settleTimer: ReturnType<typeof setTimeout> | undefined
  let hasWarnedTall = false
  let hasWarnedHeight = false
  let width = 0
  let isDestroyed = false

  if (options.injectStyles !== false) injectStyles(container, STYLE_ID, wrapCss)

  const layer = doc.createElement("div")
  layer.className = "fl-layer"
  if (options.ariaHidden) layer.setAttribute("aria-hidden", "true")
  container.append(layer)

  const blockTemplate = doc.createElement("div")
  blockTemplate.className = "fl-block"
  blockTemplate.setAttribute("hidden", hiddenValue)
  const rowTemplate = doc.createElement("div")

  function setHidden(el: HTMLElement, isHidden: boolean) {
    if (el.hasAttribute("hidden") === isHidden) return
    if (isHidden) el.setAttribute("hidden", hiddenValue)
    else el.removeAttribute("hidden")
  }

  // A node may be in use on the page, so the layer always takes a copy.
  function contentOf(index: number): Node {
    const text = getText(index)
    if (typeof text === "string") return doc.createTextNode(text)
    if ("nodeType" in text) return doc.importNode(text, true)
    return doc.createTextNode(text.join("\t"))
  }

  function nameRow(row: HTMLElement, index: number) {
    const name = getRowClass?.(index)
    row.className = name ? `fl-row ${name}` : "fl-row"
    if (getRowId) row.id = getRowId(index)
  }

  function makeRow(index: number) {
    const row = rowTemplate.cloneNode(false) as HTMLElement
    nameRow(row, index)
    row.append(contentOf(index))
    return row
  }

  function makeRows(from: number, to: number) {
    const fragment = doc.createDocumentFragment()
    for (let i = from; i < to; i++) fragment.append(makeRow(i))
    return fragment
  }

  function addBlocks(from: number, to: number, at: number) {
    const before = blocks[at]?.el ?? null
    const fragment = doc.createDocumentFragment()
    const added: Block[] = []
    for (let first = from; first < to; first += BLOCK_SIZE) {
      const end = Math.min(to, first + BLOCK_SIZE)
      const el = blockTemplate.cloneNode(false) as HTMLElement
      el.append(makeRows(first, end))
      const block = { el, first, count: end - first }
      blockOf.set(el, block)
      added.push(block)
      fragment.append(el)
    }
    layer.insertBefore(fragment, before)
    blocks = blocks.slice(0, at).concat(added, blocks.slice(at))
    return added.length
  }

  function build() {
    layer.replaceChildren()
    blocks = []
    blockOf = new WeakMap()
    measured = new WeakSet()
    shown.clear()
    oversized.clear()
    pinned = revealed = anchor = matchBlock = undefined
    addBlocks(0, count, 0)
    resize()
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

  // Heights include margins, which place a bubble inside the app's row.
  function ownHeight(row: HTMLElement) {
    const { marginTop, marginBottom } = win.getComputedStyle(row)
    return (
      row.offsetHeight +
      (parseFloat(marginTop) || 0) +
      (parseFloat(marginBottom) || 0)
    )
  }

  function resize() {
    layer.style.height = `${count ? rowStart(count - 1) + rowSize(count - 1) : 0}px`
  }

  function placeBlock({ el, first }: Block) {
    const base = rowStart(first)
    el.style.top = `${base}px`
    let i = first
    for (let row = el.firstElementChild; row; row = row.nextElementSibling)
      (row as HTMLElement).style.top = `${rowStart(i++) - base}px`
  }

  function showBlock(block: Block) {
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

  function viewport() {
    if (isWindow)
      return {
        top: -container.getBoundingClientRect().top,
        height: win.innerHeight,
      }
    const height = scroller.clientHeight
    if (scroller === container) return { top: scroller.scrollTop, height }
    const top =
      scroller.getBoundingClientRect().top +
      scroller.clientTop -
      container.getBoundingClientRect().top
    return { top, height }
  }

  function scrollBy(top: number) {
    if (Math.abs(top) > 0.5) scroller.scrollBy({ top, behavior: "instant" })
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
    return { row, range: liveRange(range) }
  }

  function liveRange(range: AbstractRange) {
    const live = doc.createRange()
    live.setStart(range.startContainer, range.startOffset)
    live.setEnd(range.endContainer, range.endOffset)
    return live
  }

  function sync() {
    if (isDestroyed || !count) return
    const view = viewport()
    const from = Math.max(0, rowAt(view.top) - overscan)
    const to = Math.min(count - 1, rowAt(view.top + view.height) + overscan)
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
      if (Math.abs(sizes[j] - rowSize(first + j)) <= 1) continue
      setRowSize(first + j, sizes[j])
      hasChanged = true
    }
    if (hasChanged) place()
    return sizes
  }

  function place() {
    resize()
    for (const block of shown) placeBlock(block)
  }

  // A list without setRowSize keeps its guesses until it draws the rows, so the
  // block is stacked by real heights and no row covers the match meanwhile.
  function openBlock(block: Block) {
    showBlock(block)
    const rows = Array.from(block.el.children) as HTMLElement[]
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

  function startReveal(block: Block, row: HTMLElement | undefined) {
    revealed = { block, row }
    matchBlock = block
    held = new WeakSet([block])
    pinned = row
    anchor = undefined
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
    // WebKit scrolls before it reveals the match, so there a known row is
    // measured and centered afterwards.
    if (!isWebKit || !row) {
      if (target === block.el) openBlock(block)
      else openRow(row!)
    }
    finishReveal({ block, row })
  }

  // The browser has just centered the match. Runs before the virtualizer's own
  // scroll listener, which can measure rows above the match and move it.
  function onNativeScroll() {
    if (!revealed) return
    const { block } = revealed
    const match = selectedMatch(block)
    if (isWebKit && !match) return
    const view = viewport()
    const middle = view.top + view.height / 2
    let row = match?.row ?? revealed.row
    if (!row)
      for (const child of block.el.children) {
        const next = child as HTMLElement
        if (row && topOf(next) > middle) break
        row = next
      }
    revealed = undefined
    if (!row) return
    pinned = row
    hold(row)
  }

  function hold(row: HTMLElement) {
    anchor = { row, y: topOf(row) - viewport().top }
    place()
    holdAnchor()
  }

  function holdAnchor() {
    if (!anchor || performance.now() - lastRevealAt > HOLD_MS) return
    const { row, y } = anchor
    const index = indexOf(row)
    const start = rowStart(index)
    let offset = -y
    // The list draws and measures a row only while the view is inside the
    // height it guessed.
    if (!setRowSize && rowSize(index) < ownHeight(row) - 1)
      offset = Math.min(offset, rowSize(index) / 2)
    scrollBy(start + offset - viewport().top)
  }

  function viewEdges(): [number, number] {
    if (isWindow) return [0, win.innerHeight]
    const top = scroller.getBoundingClientRect().top + scroller.clientTop
    return [top, top + scroller.clientHeight]
  }

  function center(box: DOMRect) {
    const [top, bottom] = viewEdges()
    scrollBy((box.top + box.bottom - top - bottom) / 2)
  }

  function isOutside(box: DOMRect) {
    const [top, bottom] = viewEdges()
    return box.bottom <= top || box.top >= bottom
  }

  function showRange(row: HTMLElement, range: Range) {
    const [top, bottom] = viewEdges()
    const box = range.getBoundingClientRect()
    if (box.top >= top && box.bottom <= bottom) return
    center(box)
    hold(row)
    sync()
  }

  // Covers what the browser's own scroll leaves out of view.
  function showMatch() {
    if (isDestroyed || !matchBlock?.el.isConnected) return
    if (performance.now() - lastRevealAt > HOLD_MS) return
    const match = selectedMatch(matchBlock)
    if (match) {
      openRow(match.row)
      pinned = match.row
      revealed = undefined
      showRange(match.row, match.range)
      return
    }
    if (isWebKit || !pinned || (revealed && !revealed.row)) return
    const box = pinned.getBoundingClientRect()
    if (!isOutside(box)) return
    if (options.scrollToRow) options.scrollToRow(indexOf(pinned))
    else center(box)
  }

  function onSelectionAction(event: KeyboardEvent | ClipboardEvent) {
    if (
      event.defaultPrevented ||
      ("key" in event &&
        (event.key !== "a" ||
          !(/Mac|iP/.test(win.navigator.platform)
            ? event.metaKey
            : event.ctrlKey) ||
          event.altKey ||
          event.shiftKey ||
          doc.activeElement !== doc.body))
    )
      return
    const selection = doc.getSelection()
    const range = selectedRange()
    if (
      !range ||
      selection?.rangeCount !== 1 ||
      doc.activeElement?.matches("input,textarea")
    )
      return
    const { startContainer, startOffset, endContainer, endOffset } = range
    const from = rowOf(startContainer)
    const to = rowOf(endContainer)
    if (from === undefined || to === undefined) return
    if ("key" in event) {
      if (!layer.querySelector("[hidden]")) return
      const end = rowElement(count - 1)
      selection.setBaseAndExtent(rowElement(0), 0, end, end.childNodes.length)
      event.preventDefault()
      return
    }
    const data = event.clipboardData
    if (!data || from === to) return
    let i = from
    while (i <= to && !rowElement(i).closest("[hidden]")) i++
    if (i > to) return

    const part = liveRange(range)
    function copy(node: Node, parent: HTMLElement) {
      for (const child of node.childNodes) {
        if (!part.intersectsNode(child)) continue
        if (child.nodeType === 3)
          parent.append(
            (child as Text).data.slice(
              child === startContainer ? startOffset : 0,
              child === endContainer ? endOffset : undefined,
            ),
          )
        else if (child.nodeType === 1) {
          const el = child as HTMLElement
          const style = win.getComputedStyle(el)
          if (
            style.display === "none" ||
            style.userSelect === "none" ||
            style.visibility === "hidden" ||
            el.hidden
          )
            continue
          const tag = el.localName
          const safe = doc.createElement(
            /^(p|br|div|strong|em|code|pre|[uo]l|li|blockquote|h[1-6]|t(able|head|body|r|h|d))$/.test(
              tag,
            )
              ? tag
              : "span",
          )
          parent.append(safe)
          copy(el, safe)
        }
      }
    }
    const box = doc.createElement("div")
    box.style.position = "fixed"
    const lines = []
    for (i = from; i <= to; i++) {
      const line = doc.createElement("div")
      copy(rowElement(i), line)
      lines.push(line)
      if (line.firstElementChild) box.append(line)
    }
    doc.body.append(box)
    data.setData("text/plain", lines.map((line) => line.innerText).join("\n"))
    box.remove()
    data.setData("text/html", lines.map((line) => line.outerHTML).join(""))
    event.preventDefault()
  }

  // Chromium reveals nothing when the match is already visible.
  function onFindKey(event: KeyboardEvent) {
    const { key, ctrlKey, metaKey, altKey } = event
    if (
      key === "F3" ||
      ((ctrlKey || metaKey) && !altKey && /^[fg]$/i.test(key))
    )
      for (const block of shown) held.add(block)
  }

  // WebKit can select a match without revealing it when it found the match
  // while the row was still in view.
  function onSelectionChange() {
    if (!isWebKit) return clearGhostSelection(doc)
    if (revealed) return showMatch()
    const range = selectedRange()
    if (!range || range.collapsed) return
    const row = rowElementOf(range.startContainer)
    if (!row || rowElementOf(range.endContainer) !== row) return
    const block = blockOf.get(row.parentElement!)!
    if (shown.has(block) && !row.hasAttribute("hidden")) return
    startReveal(block, row)
    openRow(row)
    finishReveal({ block, row })
    showMatch()
  }

  function dropAnchor() {
    anchor = undefined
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
    if (performance.now() - lastRevealAt < HOLD_MS) return scheduleSettle()
    anchor = undefined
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
    const to = rowAt(view.top + view.height - 1)
    for (let i = rowAt(view.top); i <= to; i++) {
      const row = rowElement(i)
      measured.add(row)
      if (warnInDev && !hasWarnedHeight) {
        const own = ownHeight(row)
        const app = rowSize(i)
        if (Math.abs(own - app) > 1) {
          warnInDev(i, app, own)
          hasWarnedHeight = true
        }
      }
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
    block.el.insertBefore(makeRows(index, index + n), before)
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
    measure()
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
    }
    shiftBlocks(k, -n)
    count -= n
    measure()
  }

  function update(index: number) {
    if (index < 0 || index >= count) return
    const row = rowElement(index)
    measured.delete(row)
    nameRow(row, index)
    const next = doc.createElement("div")
    next.append(contentOf(index))
    editChildren(row, next)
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
        ? liveRange(selected)
        : undefined
    pinned = row
    openRow(row)
    if (!el.hasAttribute("tabindex")) el.tabIndex = -1
    el.focus({ preventScroll: true })
    if (!range) return
    if (isWebKit) range.collapse(true)
    selectRange(range)
  }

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
  const scrollTarget: EventTarget = isWindow ? win : scrollElement
  const inputs = ["wheel", "pointerdown", "keydown", "touchstart"]

  build()
  scrollTarget.addEventListener("scroll", onNativeScroll, { capture: true })
  scrollTarget.addEventListener("scroll", sync, { passive: true })
  for (const type of inputs)
    scrollTarget.addEventListener(type, dropAnchor, { passive: true })
  win.addEventListener("resize", sync)
  layer.addEventListener("beforematch", onBeforeMatch)
  doc.addEventListener("keydown", onFindKey, true)
  doc.addEventListener("keydown", onSelectionAction)
  doc.addEventListener("copy", onSelectionAction)
  doc.addEventListener("selectionchange", onSelectionChange)
  observer?.observe(layer)
  if (!isWindow) {
    // Virtua can mount the layer while WebKit is delivering this scroller's resize.
    const observe = () => {
      if (!isDestroyed) observer?.observe(scroller)
    }
    if (isWebKit) win.requestAnimationFrame(observe)
    else observe()
  }
  sync()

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
      if (next > count) insert(count, next - count)
      else remove(next, count - next)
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
      clearTimeout(settleTimer)
      scrollTarget.removeEventListener("scroll", onNativeScroll, {
        capture: true,
      })
      scrollTarget.removeEventListener("scroll", sync)
      for (const type of inputs)
        scrollTarget.removeEventListener(type, dropAnchor)
      win.removeEventListener("resize", sync)
      layer.removeEventListener("beforematch", onBeforeMatch)
      doc.removeEventListener("keydown", onFindKey, true)
      doc.removeEventListener("keydown", onSelectionAction)
      doc.removeEventListener("copy", onSelectionAction)
      doc.removeEventListener("selectionchange", onSelectionChange)
      observer?.disconnect()
      layer.remove()
    },
  }
}
