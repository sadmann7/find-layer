// Prototype of a text layer for rows that wrap. Not part of the library.
//
// "nested": a hidden parent per block, and inside it one hidden box per row.
// "rows": a hidden parent per block, with plain boxes inside. Only rows out of
// view in an open block are hidden one by one.
// "text": one text node per block, cut into rows when the block is shown.

export interface WrappedLayerOptions {
  container: HTMLElement
  scrollElement: HTMLElement
  count: number
  /** A string, or a node with the same markup the app draws. */
  getText: (index: number) => string | Node
  getRowStart: (index: number) => number
  getRowSize: (index: number) => number
  getRowClass?: (index: number) => string
  mode?: "nested" | "rows" | "text"
  blockSize?: number
  overscan?: number
  /** Keep hidden rows on one line, so the first search has no wrapping to lay out. */
  flat?: boolean
  onReveal?: (row: number | undefined, block: number) => void
  scrollToRow?: (index: number) => void
  /** Real heights from a row on, sent before the browser scrolls to a match there. */
  onRowSize?: (first: number, sizes: number[]) => void
}

interface Block {
  el: HTMLElement
  first: number
  count: number
  isCut: boolean
}

export const css = `
.fw-layer{position:absolute;top:0;left:0;right:0;z-index:1;contain:strict;pointer-events:none}
.fw-block{position:absolute;left:0;right:0;contain:layout}
.fw-row{position:absolute;left:0;right:0;white-space:pre-wrap;overflow-wrap:break-word}
.fw-text{white-space:pre-wrap;overflow-wrap:break-word}
.fw-block[hidden]>.fw-row{position:static}
.fw-flat [hidden].fw-row,.fw-flat [hidden]>.fw-row,.fw-flat [hidden].fw-text{white-space:pre}
`

// Edits only the letters that changed, so a match elsewhere in the row
// keeps its range while the row grows.
function editText(node: Text, next: string) {
  const old = node.data
  const max = Math.min(old.length, next.length)
  let start = 0
  while (start < max && old[start] === next[start]) start++
  let end = 0
  while (
    end < max - start &&
    old[old.length - 1 - end] === next[next.length - 1 - end]
  )
    end++
  if (old !== next)
    node.replaceData(
      start,
      old.length - start - end,
      next.slice(start, next.length - end),
    )
}

export function createWrappedLayer(options: WrappedLayerOptions) {
  const {
    container,
    scrollElement,
    getText,
    getRowStart,
    getRowSize,
    getRowClass,
    mode = "nested",
    blockSize = 100,
    overscan = 3,
    flat = false,
  } = options
  let count = options.count
  const doc = container.ownerDocument
  if (!doc.getElementById("fw-styles")) {
    const style = doc.createElement("style")
    style.id = "fw-styles"
    style.textContent = css
    doc.head.append(style)
  }
  const layer = doc.createElement("div")
  layer.className = flat ? "fw-layer fw-flat" : "fw-layer"
  const blocks: Block[] = []
  const shownBlocks = new Set<Block>()
  const shownRows = new Map<number, HTMLElement>()
  let pinned = -1
  let revealed = -1
  let revealedBlock: Block | undefined
  let anchor: { index: number; y: number } | undefined

  const hiddenBox = doc.createElement("div")
  hiddenBox.setAttribute("hidden", "until-found")

  function plainOf(index: number) {
    const text = getText(index)
    const line = typeof text === "string" ? text : (text.textContent ?? "")
    return line.replace(/\n/g, " ")
  }

  const rowBox = doc.createElement("div")
  rowBox.className = "fw-row"
  if (mode === "nested") rowBox.setAttribute("hidden", "until-found")

  function makeRow(index: number) {
    const row = rowBox.cloneNode(false) as HTMLElement
    if (getRowClass) row.className = `fw-row ${getRowClass(index)}`
    row.append(getText(index))
    return row
  }

  function makeBlock(first: number): Block {
    const n = Math.min(blockSize, count - first)
    const el = hiddenBox.cloneNode(false) as HTMLElement
    if (mode === "text") {
      const lines = Array.from({ length: n }, (_, j) => plainOf(first + j))
      el.className = `fw-block fw-text ${getRowClass?.(first) ?? ""}`
      el.append(lines.join("\n"))
    } else {
      el.className = "fw-block"
      for (let j = 0; j < n; j++) el.append(makeRow(first + j))
    }
    return { el, first, count: n, isCut: false }
  }

  // Cuts stay before each line break, so a range at a row's first letter is
  // never at a cut. The empty line that leaves is cancelled by the gap.
  function cutBlock(block: Block) {
    let node = block.el.firstChild as Text
    for (;;) {
      const at = node.data.indexOf("\n", 1)
      if (at < 0) break
      const tail = node.splitText(at)
      const gap = doc.createElement("div")
      block.el.insertBefore(gap, tail)
      node = tail
    }
    block.el.prepend(doc.createElement("div"))
    block.isCut = true
  }

  function spaceRows(block: Block) {
    const gaps = Array.from(block.el.children) as HTMLElement[]
    const style = getComputedStyle(block.el)
    const lineHeight = parseFloat(style.lineHeight)
    const exact = gaps.map((gap) => gap.getBoundingClientRect().top)
    const zoom = block.el.offsetWidth
      ? block.el.getBoundingClientRect().width / block.el.offsetWidth
      : 1
    const base = getRowStart(block.first)
    let bottom = 0
    gaps.forEach((gap, j) => {
      const first = j ? lineHeight : 0
      const top = getRowStart(block.first + j) - base
      gap.style.marginTop = `${top - bottom - first}px`
      const height = j + 1 < gaps.length ? (exact[j + 1] - exact[j]) / zoom : 0
      bottom = top + height - first
    })
  }

  function placeBlock(block: Block) {
    block.el.style.top = `${getRowStart(block.first)}px`
    if (mode === "rows") {
      const base = getRowStart(block.first)
      let j = 0
      for (let el = block.el.firstElementChild; el; el = el.nextElementSibling)
        (el as HTMLElement).style.top =
          `${getRowStart(block.first + j++) - base}px`
    }
    if (mode === "text") {
      if (!block.isCut) cutBlock(block)
      for (const gap of Array.from(block.el.children) as HTMLElement[])
        gap.style.marginTop = ""
      block.el.removeAttribute("hidden")
      spaceRows(block)
    }
  }

  function showBlock(block: Block) {
    if (shownBlocks.has(block)) return
    placeBlock(block)
    block.el.removeAttribute("hidden")
    shownBlocks.add(block)
  }

  function placeRow(index: number, row: HTMLElement) {
    const block = blocks[Math.floor(index / blockSize)]
    row.style.top = `${getRowStart(index) - getRowStart(block.first)}px`
  }

  function showRow(index: number) {
    if (shownRows.has(index)) return
    const block = blocks[Math.floor(index / blockSize)]
    const row = block.el.children[index - block.first] as HTMLElement
    placeRow(index, row)
    row.removeAttribute("hidden")
    shownRows.set(index, row)
  }

  function rowAt(y: number) {
    let lo = 0
    let hi = count - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (getRowStart(mid) <= y) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  function selectedRow() {
    const selection = doc.getSelection()
    if (!selection?.rangeCount || !layer.contains(selection.anchorNode))
      return -1
    return rowOf(selection.anchorNode!, selection.anchorOffset) ?? -1
  }

  function setHidden(row: Element, isHidden: boolean) {
    if (isHidden) row.setAttribute("hidden", "until-found")
    else row.removeAttribute("hidden")
  }

  function sync() {
    if (!count) return
    const top = scrollElement.scrollTop
    const a = Math.max(0, rowAt(top) - overscan)
    const b = Math.min(
      count - 1,
      rowAt(top + scrollElement.clientHeight) + overscan,
    )
    if (pinned >= a && pinned <= b) pinned = -1
    const selected = selectedRow()
    const isKept = (i: number) =>
      (i >= a && i <= b) || i === pinned || i === selected
    for (const block of shownBlocks) {
      const last = block.first + block.count - 1
      const isIn = (i: number) => i >= block.first && i <= last
      if ((block.first <= b && last >= a) || isIn(pinned) || isIn(selected))
        continue
      block.el.setAttribute("hidden", "until-found")
      shownBlocks.delete(block)
      if (mode === "rows")
        for (const row of Array.from(block.el.children))
          row.removeAttribute("hidden")
    }
    for (let k = Math.floor(a / blockSize); k <= Math.floor(b / blockSize); k++)
      showBlock(blocks[k])
    if (mode === "rows")
      for (const block of shownBlocks) {
        if (block === revealedBlock) continue
        let i = block.first
        for (
          let row = block.el.firstElementChild;
          row;
          row = row.nextElementSibling
        )
          if (row.hasAttribute("hidden") === isKept(i++))
            setHidden(row, !isKept(i - 1))
      }
    if (mode !== "nested") return
    for (const [index, row] of shownRows) {
      if (isKept(index)) continue
      row.setAttribute("hidden", "until-found")
      shownRows.delete(index)
    }
    for (let i = a; i <= b; i++) showRow(i)
  }

  function rowOf(node: Node, offset = 0): number | undefined {
    const el = node.nodeType === 1 ? (node as HTMLElement) : node.parentElement!
    const blockEl = el.closest(".fw-block")
    const block = blocks.find((item) => item.el === blockEl)
    if (!block) return undefined
    if (mode === "text") {
      let row = block.first
      for (let n = block.el.firstChild; n; n = n.nextSibling) {
        if (n.nodeType !== 3) continue
        const data = (n as Text).data
        const end = n === node ? offset : data.length
        for (
          let k = data.indexOf("\n");
          k >= 0 && k < end;
          k = data.indexOf("\n", k + 1)
        )
          row++
        if (n === node) return row
      }
      return undefined
    }
    const row = el.closest(".fw-row")
    if (!row) return undefined
    return block.first + Array.prototype.indexOf.call(block.el.children, row)
  }

  function reportSizes(first: number, rows: Element[]) {
    if (!options.onRowSize) return
    const { marginTop, marginBottom } = getComputedStyle(rows[0])
    const margin = parseFloat(marginTop) + parseFloat(marginBottom)
    const sizes = rows.map((row) => (row as HTMLElement).offsetHeight + margin)
    if (sizes.some((size, j) => Math.abs(size - getRowSize(first + j)) > 1))
      options.onRowSize(first, sizes)
  }

  // Rows kept open out of view are not drawn by the virtualizer, so only the
  // layer knows their height. A guess would let them cover the rows below.
  function reportKeptRows() {
    for (const index of new Set([pinned, selectedRow()])) {
      if (index < 0 || mode === "text") continue
      const block = blocks[Math.floor(index / blockSize)]
      const row = block.el.children[index - block.first]
      if (shownBlocks.has(block) && !row.hasAttribute("hidden"))
        reportSizes(index, [row])
    }
  }

  // Fires once per hidden box around the match: the row's, then its block's.
  function onBeforeMatch(event: Event) {
    const el = event.target as HTMLElement
    const block = blocks.find((item) => item.el.contains(el))!
    showBlock(block)
    if (el === block.el) {
      if (mode === "nested") return
      pinned = block.first
      anchor = undefined
      revealedBlock = block
      if (mode === "rows")
        reportSizes(block.first, Array.from(block.el.children))
      options.onReveal?.(undefined, block.first)
      return
    }
    const index = rowOf(el)!
    if (mode === "rows") el.removeAttribute("hidden")
    else showRow(index)
    pinned = index
    options.onReveal?.(index, block.first)
    anchor = undefined
    reportSizes(index, [el])
    revealed = index
    requestAnimationFrame(() => {
      const top = getRowStart(index)
      const view = scrollElement.scrollTop
      // A row taller than the view stays where the browser put its match.
      if (
        top > view + scrollElement.clientHeight ||
        top + getRowSize(index) < view
      )
        options.scrollToRow?.(index)
    })
  }

  // The browser has just centered the match using estimated heights. Runs
  // before the virtualizer's own scroll listener, which may move the row.
  function onNativeScroll() {
    if (revealedBlock) {
      // The browser centers the match, so the row under the middle holds it.
      const middle = scrollElement.scrollTop + scrollElement.clientHeight / 2
      const index = rowAt(middle)
      const { first, count: n } = revealedBlock
      revealedBlock = undefined
      if (index < first || index >= first + n) return
      pinned = index
      anchor = { index, y: getRowStart(index) - scrollElement.scrollTop }
      return
    }
    if (revealed < 0) return
    const block = blocks[Math.floor(revealed / blockSize)]
    const row = block.el.children[revealed - block.first] as HTMLElement
    if (shownBlocks.has(block))
      anchor = {
        index: revealed,
        y:
          parseFloat(block.el.style.top) +
          parseFloat(row.style.top) -
          scrollElement.scrollTop,
      }
    revealed = -1
  }

  function holdAnchor() {
    if (!anchor) return
    const top = getRowStart(anchor.index) - anchor.y
    if (Math.abs(top - scrollElement.scrollTop) > 0.5)
      scrollElement.scrollTop = top
  }

  function dropAnchor() {
    anchor = undefined
    revealed = -1
    revealedBlock = undefined
  }

  function resize() {
    layer.style.height = `${count ? getRowStart(count - 1) + getRowSize(count - 1) : 0}px`
  }

  function measure() {
    resize()
    for (const block of shownBlocks) placeBlock(block)
    for (const [index, row] of shownRows) placeRow(index, row)
    holdAnchor()
    sync()
    reportKeptRows()
  }

  function editChildren(el: Node, next: Node) {
    let old = el.firstChild
    for (const child of Array.from(next.childNodes)) {
      const after = old?.nextSibling ?? null
      if (!old) el.appendChild(child)
      else if (old.nodeType === 3 && child.nodeType === 3)
        editText(old as Text, (child as Text).data)
      else if (
        old.nodeType === 1 &&
        child.nodeType === 1 &&
        (old as Element).cloneNode(false).isEqualNode(child.cloneNode(false))
      )
        editChildren(old, child)
      else el.replaceChild(child, old)
      old = after
    }
    while (old) {
      const after = old.nextSibling
      el.removeChild(old)
      old = after
    }
  }

  function update(index: number) {
    const block = blocks[Math.floor(index / blockSize)]
    const text = getText(index)
    const next = doc.createDocumentFragment()
    next.append(text)
    editChildren(block.el.children[index - block.first], next)
  }

  const fragment = doc.createDocumentFragment()
  for (let first = 0; first < count; first += blockSize) {
    const block = makeBlock(first)
    blocks.push(block)
    fragment.append(block.el)
  }
  layer.append(fragment)
  container.append(layer)
  resize()
  layer.addEventListener("beforematch", onBeforeMatch)
  scrollElement.addEventListener("scroll", onNativeScroll, { capture: true })
  scrollElement.addEventListener("scroll", sync, { passive: true })
  for (const type of ["wheel", "pointerdown", "keydown", "touchstart"])
    scrollElement.addEventListener(type, dropAnchor, { passive: true })
  sync()

  return {
    element: layer,
    sync,
    measure,
    update,
    rowOf,
    append(n: number) {
      const last = blocks[blocks.length - 1]
      const from = count
      count += n
      if (mode !== "text" && last)
        for (; last.count < blockSize && last.first + last.count < count;)
          last.el.append(makeRow(last.first + last.count++))
      for (
        let first = last ? last.first + last.count : from;
        first < count;
        first += blockSize
      ) {
        const block = makeBlock(first)
        blocks.push(block)
        layer.append(block.el)
      }
      measure()
    },
    destroy() {
      scrollElement.removeEventListener("scroll", onNativeScroll, {
        capture: true,
      })
      scrollElement.removeEventListener("scroll", sync)
      for (const type of ["wheel", "pointerdown", "keydown", "touchstart"])
        scrollElement.removeEventListener(type, dropAnchor)
      layer.remove()
    },
  }
}
