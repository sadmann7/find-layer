import type { TextLayerOptions, TextLayer, SelectionHost } from "./text-layer"
import { viewportOf, scrollAround } from "./scale"
import { injectStyles, hiddenCss, protectHidden } from "./styles"
import { supportsUntilFound } from "./support"
import { cleanCell } from "./row-options"
import { touchSelection } from "./touch-selection"
import { extendSelection } from "./extend-selection"

export const textLayerCss = `${hiddenCss}
.fl-layer.fl-lines{position:absolute;inset:0 0 auto;contain:strict;z-index:1;pointer-events:none;overflow-anchor:none}
.fl-lines>.fl-group{position:relative;box-sizing:border-box;contain:size layout paint;white-space:pre;outline:none}
.fl-lines>.fl-group[aria-hidden=true]{color:transparent;content-visibility:auto}`

interface Block {
  el: HTMLElement
  node: Text
  first: number
  count: number
}

export function createTextLayer(options: TextLayerOptions): TextLayer {
  const layout = options.wrap ?? options.layout ?? options.visibleText?.layout
  if (layout) return layout(options)
  if (options.getRowStart || options.visibleText)
    throw new Error("Pass gridText for measured rows or custom text.")
  const { container, scrollElement, rowHeight = 24, overscan = 3 } = options
  const size = Math.max(1, Math.floor(options.groupSize || 100))
  const doc = container.ownerDocument
  const win = doc.defaultView!
  const scroller =
    scrollElement === win ? undefined : (scrollElement as HTMLElement)
  const reaches = supportsUntilFound()
  const apple = win.navigator.vendor === "Apple Computer, Inc."
  const fallback =
    !reaches && !apple && win.CSS?.supports("content-visibility", "auto")
  const attr = fallback ? "aria-hidden" : "hidden"
  const value = fallback ? "true" : reaches ? "until-found" : ""
  const layer = doc.createElement("div")
  layer.className = "fl-layer fl-lines"
  if (options.ariaHidden) layer.ariaHidden = "true"
  if (apple) layer.style.webkitUserSelect = "text"
  layer.style.lineHeight = rowHeight + "px"
  if (options.injectStyles !== false)
    injectStyles(container, "find-layer-lines", textLayerCss)
  container.append(layer)
  const unprotect =
    options.injectStyles !== false ? protectHidden(layer) : undefined
  let count = options.count
  const blocks: Block[] = []
  const shown = new Set<Block>()
  const lookup = new WeakMap<Node, Block>()
  let pinned: Block | undefined
  let view = [0, -1]
  let frame = 0
  function latestText(i: number) {
    const row = options.getText(i)
    if (typeof row !== "string") throw new Error("Pass gridText for cells.")
    return cleanCell(row)
  }
  function locate(i: number) {
    let lo = 0,
      hi = blocks.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (blocks[mid].first <= i) lo = mid + 1
      else hi = mid
    }
    return lo - 1
  }
  function at(i: number) {
    return i >= 0 && i < count ? blocks[locate(i)] : undefined
  }
  function span(b: Block, i: number) {
    const { node, first } = b
    const data = node.data
    let start = 0
    for (let j = first; j < i; j++) start = data.indexOf("\n", start) + 1
    const end = data.indexOf("\n", start)
    return { node, start, end: end < 0 ? data.length : end }
  }
  function cellsOf(i: number) {
    const b = at(i)
    return b ? [span(b, i)] : undefined
  }
  function heldText(i: number) {
    const b = at(i)
    if (!b) return ""
    const { node, start, end } = span(b, i)
    return node.data.slice(start, end)
  }
  function rowOf(node: Node, offset = 0) {
    const b = lookup.get(node)
    if (!b) return
    return (
      b.first +
      (node === b.node
        ? b.node.data.slice(0, offset).split("\n").length - 1
        : 0)
    )
  }
  function roots() {
    const root = layer.getRootNode()
    return root.nodeType === 11 ? [root as ShadowRoot] : []
  }
  function composedRange(sel: Selection) {
    return sel.getComposedRanges?.({ shadowRoots: roots() })[0]
  }
  function selected() {
    const sel = doc.getSelection()
    if (sel?.rangeCount) return composedRange(sel) ?? sel.getRangeAt(0)
  }
  function rowOfSelection() {
    const r = selected()
    if (r) return rowOf(r.startContainer, r.startOffset)
  }
  function show(b: Block) {
    if (!shown.has(b)) {
      b.el.removeAttribute(attr)
      shown.add(b)
    }
  }
  function viewport() {
    return viewportOf(container, layer, scroller, win)
  }
  function rowAt(y: number) {
    return Math.max(0, Math.min(count - 1, Math.floor(y / rowHeight)))
  }
  function sync() {
    if (!count) {
      view = [0, -1]
      return
    }
    const { top, height } = viewport()
    const a = Math.max(0, rowAt(top) - overscan)
    const z = Math.min(count - 1, rowAt(top + height) + overscan)
    view = [a, z]
    for (let k = locate(a); k <= locate(z); k++) {
      const block = blocks[k]
      show(block)
      if (block === pinned) pinned = undefined
    }
    const sel = doc.getSelection()
    for (const b of shown) {
      if (
        b === pinned ||
        (b.first <= z && b.first + b.count > a) ||
        b.node === sel?.anchorNode ||
        b.node === sel?.focusNode ||
        b.el === doc.activeElement
      )
        continue
      b.el.setAttribute(attr, value)
      shown.delete(b)
    }
  }
  function reveal(b: Block) {
    pinned = b
    shown.add(b)
    const i = rowOfSelection()
    options.onReveal?.({
      row: i !== undefined && at(i) === b ? i : undefined,
      groupStart: b.first,
      groupCount: b.count,
    })
    win.cancelAnimationFrame(frame)
    frame = win.requestAnimationFrame(() => {
      const r = selected()
      if (!r || r.collapsed || r.startContainer !== b.node) return
      const row = rowOf(r.startContainer, r.startOffset)!
      const { top, height, scale } = viewport()
      const y = row * rowHeight
      if (y < top || y + rowHeight > top + height) {
        if (options.scrollToRow) options.scrollToRow(row)
        else
          scrollElement.scrollBy({
            top: (y - top - (height - rowHeight) / 2) * scale,
          })
      }
      if (apple && scroller) scrollAround(scroller, r, win)
    })
  }
  function beforeMatch(e: Event) {
    const b = lookup.get(e.target as Node)
    if (b) reveal(b)
  }
  function selectionChange() {
    const r = selected()
    const b = r && lookup.get(r.startContainer)
    if (b && r && !r.collapsed && !shown.has(b)) {
      show(b)
      reveal(b)
    }
  }
  function resize(k: number) {
    let first = k ? blocks[k - 1].first + blocks[k - 1].count : 0
    for (; k < blocks.length; k++) {
      const b = blocks[k]
      b.first = first
      first += b.count
    }
    count = first
    layer.style.height = count * rowHeight + "px"
    sync()
  }
  function lines(i: number, n: number) {
    const rows = []
    for (let j = 0; j < n; j++) rows.push(latestText(i + j))
    return rows.join("\n")
  }
  function insert(i: number, n = 1) {
    if (i < 0 || i > count || n <= 0) return
    const k = i === count ? blocks.length : locate(i)
    const b = blocks[k] ?? blocks[k - 1]
    if (b && ((i > b.first && i < count) || b.count + n <= size)) {
      if (i === count) b.node.appendData("\n" + lines(i, n))
      else b.node.insertData(span(b, i).start, lines(i, n) + "\n")
      b.count += n
      b.el.style.height = b.count * rowHeight + "px"
      resize(i === count ? k - 1 : k)
      return
    }
    const added: Block[] = []
    const frag = doc.createDocumentFragment()
    for (let first = i; first < i + n; first += size) {
      const count = Math.min(size, i + n - first)
      const el = doc.createElement("div")
      el.className = "fl-group"
      el.setAttribute(attr, value)
      el.style.height = count * rowHeight + "px"
      const node = doc.createTextNode(lines(first, count))
      el.append(node)
      const b = { el, node, first, count }
      lookup.set(node, b)
      lookup.set(el, b)
      added.push(b)
      frag.append(el)
    }
    layer.insertBefore(frag, blocks[k]?.el ?? null)
    blocks.splice(k, 0, ...added)
    resize(k)
  }
  function remove(i: number, n = 1) {
    if (i < 0 || i >= count || n <= 0) return
    const first = locate(i)
    for (let k = locate(Math.min(i + n, count) - 1); k >= first; k--) {
      const b = blocks[k]
      const a = Math.max(i, b.first),
        end = b.first + b.count,
        z = Math.min(i + n, end)
      if (z - a === b.count) {
        b.el.remove()
        shown.delete(b)
        blocks.splice(k, 1)
      } else {
        const from = span(b, a).start - Number(z === end)
        const to = z === end ? b.node.length : span(b, z).start
        b.node.deleteData(from, to - from)
        b.count -= z - a
        b.el.style.height = b.count * rowHeight + "px"
      }
    }
    resize(first)
  }
  function update(i: number) {
    const b = at(i)
    if (!b) return
    const { node, start, end } = span(b, i)
    const old = node.data.slice(start, end),
      next = latestText(i)
    if (old === next) return
    let p = 0,
      s = 0
    while (p < old.length && old[p] === next[p]) p++
    while (
      s < Math.min(old.length, next.length) - p &&
      old.at(-s - 1) === next.at(-s - 1)
    )
      s++
    node.replaceData(
      start + p,
      old.length - p - s,
      next.slice(p, next.length - s),
    )
  }
  function select(i: number, cell: number, start: number, end: number) {
    const b = at(i)
    if (!b || cell) return
    show(b)
    pinned = b
    const point = span(b, i)
    const r = doc.createRange()
    r.setStart(b.node, Math.min(point.end, point.start + start))
    r.setEnd(b.node, Math.min(point.end, point.start + end))
    const sel = doc.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(r)
    return r
  }
  function focusRow(i: number) {
    const b = at(i)
    if (!b) return
    show(b)
    pinned = b
    const r = selected()
    b.el.tabIndex = -1
    b.el.focus({ preventScroll: true })
    if (r?.startContainer === b.node) {
      const s = doc.getSelection()
      const range = doc.createRange()
      range.setStart(b.node, r.startOffset)
      range.setEnd(b.node, r.endOffset)
      if (apple && r.startOffset) {
        const line = b.node.data.lastIndexOf("\n", r.startOffset - 1)
        range.setStart(b.node, Math.max(0, line))
        range.setEnd(b.node, line + 1)
      }
      s?.removeAllRanges()
      s?.addRange(range)
    }
  }
  function reset(next = count) {
    pinned = undefined
    shown.clear()
    layer.replaceChildren()
    blocks.length = 0
    count = 0
    if (next) insert(0, next)
    else resize(0)
  }
  reset()
  const observer = scroller && new win.ResizeObserver(sync)
  observer?.observe(scroller!)
  scrollElement.addEventListener("scroll", sync)
  win.addEventListener("resize", sync)
  layer.addEventListener("beforematch", beforeMatch)
  if (apple) doc.addEventListener("selectionchange", selectionChange)
  const host: SelectionHost = {
    container,
    scrollElement,
    layer,
    blocks: () => blocks.map((b) => b.el),
    rowAt,
    cellsOf,
    rowOf,
    sync,
    shadowRoots: roots,
    composedRange,
    onStart: () => {
      pinned = undefined
    },
    onSelect: sync,
    leaveGrid: () => {},
    isBlank: (sel) => !sel.toString().trim(),
    nearestIn: extendSelection({
      layer,
      win: win as Window & typeof globalThis,
      scroller,
      rowOf,
      cellsOf,
    }).nearestIn,
  }
  const stop = options.selectable && options.selectable(host)
  const touch =
    options.selectable !== false && win.navigator.vendor === "Google Inc."
      ? touchSelection(host)
      : undefined
  return {
    element: layer,
    reachesHiddenRows: reaches || !!fallback,
    get count() {
      return count
    },
    sync,
    measure: sync,
    update,
    insert,
    remove,
    setCount(next) {
      if (next > count) insert(count, next - count)
      else if (next < count) remove(next, count - next)
    },
    reset,
    rowOf,
    rowOfSelection,
    select,
    focusRow,
    setColumns() {},
    rows: { inView: () => view, heldText, latestText },
    stats: () => ({
      groups: blocks.length,
      shownGroups: shown.size,
      splitRows: 0,
      nodes: blocks.length * 2,
    }),
    destroy() {
      win.cancelAnimationFrame(frame)
      observer?.disconnect()
      if (stop) stop()
      touch?.()
      scrollElement.removeEventListener("scroll", sync)
      win.removeEventListener("resize", sync)
      layer.removeEventListener("beforematch", beforeMatch)
      doc.removeEventListener("selectionchange", selectionChange)
      layer.remove()
      unprotect?.()
    },
  }
}
