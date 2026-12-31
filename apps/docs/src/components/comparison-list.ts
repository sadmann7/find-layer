import { createTextLayer } from "find-layer"
import { appText } from "find-layer/app-text"
import { mouseSelection } from "find-layer/mouse-selection"
import type { Example } from "@/components/comparison-data"

export interface ListView {
  first: number
  end: number
}

// The header in comparison.tsx hides the same columns below this width.
const WIDE = 640
const BLOCK = 30
const OVERSCAN = 3

interface MountOptions {
  onView: (view: ListView) => void
  onRevealSample?: () => void
}

export function mountList(
  viewport: HTMLElement,
  { count, matches, rowHeight, fields, getRow }: Example,
  { onView, onRevealSample }: MountOptions,
) {
  const track = viewport.firstElementChild as HTMLElement
  // WebKit restyles every row’s text when rows around the layer come and go.
  const rows = track.firstElementChild as HTMLElement
  const drawn = new Map<number, HTMLElement>()
  track.style.height = `${count * rowHeight}px`

  let isWide = viewport.offsetWidth >= WIDE
  let layer = createLayer()

  function getCells(index: number) {
    const cells = getRow(index)
    return fields && !isWide
      ? cells.filter((_, c) => !fields[c].isWideOnly)
      : cells
  }

  function createLayer() {
    if (!onRevealSample) return
    return createTextLayer({
      container: track,
      scrollElement: viewport,
      count,
      rowHeight,
      groupSize: fields ? BLOCK : 250,
      overscan: OVERSCAN,
      getText: getCells,
      selectable: mouseSelection,
      ...(fields
        ? { visibleText: appText() }
        : { columns: "var(--columns)", ariaHidden: true }),
      onReveal({ row, groupStart, groupCount }) {
        if (fields) drawBlocks(groupStart, groupStart + groupCount)
        // Chromium reports the group without a row.
        if (
          matches.some((index) =>
            row === undefined
              ? index >= groupStart && index < groupStart + groupCount
              : index === row,
          )
        )
          onRevealSample()
      },
    })
  }

  function render() {
    const top = viewport.scrollTop
    const bottom = top + viewport.clientHeight
    const first = Math.max(0, Math.floor(top / rowHeight))
    const end = Math.min(count, Math.ceil(bottom / rowHeight))
    onView({ first, end })
    // The layer also shows a block within OVERSCAN rows of the view.
    if (fields && layer) drawBlocks(first - OVERSCAN, end + OVERSCAN + 1)
    else drawOnly(first, end)
  }

  // Chromium paints a jump before the scroll event, and a jump inside a block
  // in view doesn't call onReveal, so every row such a jump can show is drawn.
  function drawBlocks(first: number, end: number) {
    // Find centers its match.
    const margin = Math.ceil(viewport.clientHeight / rowHeight / 2) + 1
    drawOnly(
      Math.max(0, Math.floor(first / BLOCK) * BLOCK - margin),
      Math.min(count, Math.ceil(end / BLOCK) * BLOCK + margin),
    )
  }

  function drawOnly(first: number, end: number) {
    const old = [...drawn].filter(([index]) => index < first || index >= end)
    // Each removal is slow in Chromium while Find has many matches.
    if (old.length === drawn.size) rows.replaceChildren()
    for (const [index, row] of old) {
      row.remove()
      drawn.delete(index)
    }
    drawRows(first, end)
  }

  function drawRows(first: number, end: number) {
    const shown = fields?.filter((field) => isWide || !field.isWideOnly)
    for (let i = end - 1; i >= first; i--) {
      if (drawn.has(i)) continue
      const cells = getCells(i)
      const row = document.createElement("div")
      row.className = "line"
      row.setAttribute("role", "listitem")
      row.setAttribute("aria-posinset", String(i + 1))
      row.setAttribute("aria-setsize", String(count))
      if (!shown) row.setAttribute("aria-label", cells.join(", "))
      row.style.top = `${i * rowHeight}px`
      row.style.height = `${rowHeight}px`
      if (matches.includes(i)) row.dataset.sample = ""
      if (shown || !layer) {
        for (const [c, text] of cells.entries()) {
          const cell = document.createElement("span")
          cell.textContent = text
          if (shown) cell.dataset.field = shown[c].key
          if (shown?.[c].key === "status") cell.dataset.status = text
          row.append(cell)
        }
      }
      rows.insertBefore(row, drawn.get(i + 1) ?? null)
      drawn.set(i, row)
    }
  }

  function clear() {
    // The layer gives rows still here their text back cell by cell, which
    // freezes Chromium after a search with many matches.
    rows.replaceChildren()
    drawn.clear()
    layer?.destroy()
  }

  function onResize() {
    if (fields && isWide !== viewport.offsetWidth >= WIDE) {
      clear()
      isWide = !isWide
      layer = createLayer()
    }
    render()
  }

  function scrollToRow(row: number) {
    viewport.scrollTop =
      row * rowHeight - (viewport.clientHeight - rowHeight) / 2
  }

  const observer = new ResizeObserver(onResize)
  observer.observe(viewport)
  viewport.addEventListener("scroll", render, { passive: true })
  render()
  return {
    scrollToRow,
    destroy() {
      observer.disconnect()
      viewport.removeEventListener("scroll", render)
      clear()
    },
  }
}
