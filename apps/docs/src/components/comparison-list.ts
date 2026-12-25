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
      groupSize: 250,
      getText: getCells,
      selectable: mouseSelection,
      ...(fields
        ? { visibleText: appText() }
        : { columns: "var(--columns)", ariaHidden: true }),
      onReveal({ row, groupStart, groupCount }) {
        // Chromium paints the jump before the scroll event that draws the rows.
        if (fields) {
          const margin = Math.ceil(viewport.clientHeight / rowHeight)
          drawRows(
            Math.max(0, groupStart - margin),
            Math.min(count, groupStart + groupCount + margin),
          )
        }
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
    for (const [index, row] of drawn) {
      if (index >= first && index < end) continue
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
    layer?.destroy()
    for (const row of drawn.values()) row.remove()
    drawn.clear()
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
