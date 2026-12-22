import { createTextLayer } from "find-layer"
import type { Example } from "@/components/comparison-data"

export interface ListView {
  first: number
  end: number
}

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

  const layer = onRevealSample
    ? createTextLayer({
        container: track,
        scrollElement: viewport,
        count,
        rowHeight,
        columns: "var(--columns)",
        groupSize: 250,
        getText: getRow,
        ariaHidden: true,
        onReveal({ row, groupStart, groupCount }) {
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
    : undefined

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
    for (let i = end - 1; i >= first; i--) {
      if (drawn.has(i)) continue
      const cells = getRow(i)
      const row = document.createElement("div")
      row.className = "line"
      row.setAttribute("role", "listitem")
      row.setAttribute("aria-posinset", String(i + 1))
      row.setAttribute("aria-setsize", String(count))
      row.setAttribute(
        "aria-label",
        cells
          .map((text, c) => (fields ? `${fields[c]} ${text}` : text))
          .join(", "),
      )
      row.style.top = `${i * rowHeight}px`
      row.style.height = `${rowHeight}px`
      if (matches.includes(i)) row.dataset.sample = ""
      if (!layer) {
        for (const text of cells) {
          const cell = document.createElement("span")
          cell.textContent = text
          row.append(cell)
        }
      }
      rows.insertBefore(row, drawn.get(i + 1) ?? null)
      drawn.set(i, row)
    }
  }

  function scrollToRow(row: number) {
    viewport.scrollTop =
      row * rowHeight - (viewport.clientHeight - rowHeight) / 2
  }

  const observer = new ResizeObserver(render)
  observer.observe(viewport)
  viewport.addEventListener("scroll", render, { passive: true })
  render()
  return {
    scrollToRow,
    destroy() {
      observer.disconnect()
      viewport.removeEventListener("scroll", render)
      layer?.destroy()
      for (const row of drawn.values()) row.remove()
    },
  }
}
