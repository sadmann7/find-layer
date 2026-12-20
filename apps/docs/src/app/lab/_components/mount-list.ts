import { createTextLayer } from "find-layer"
import type { Example } from "@/components/comparison-data"

export interface ListView {
  first: number
  end: number
}

interface MountOptions {
  hasLayer: boolean
  onView: (view: ListView) => void
  onReveal: () => void
}

export function mountList(
  viewport: HTMLElement,
  { count, matches, rowHeight, fields, getRow }: Example,
  { hasLayer, onView, onReveal }: MountOptions,
) {
  const track = viewport.firstElementChild as HTMLElement
  // WebKit restyles every message when rows around the layer come and go.
  const rows = track.firstElementChild as HTMLElement
  const drawn = new Map<number, HTMLElement>()
  const offsets = [0]
  let width = 0
  const getRowStart = (i: number) => (rowHeight ? i * rowHeight : offsets[i])
  const getRowSize = (i: number) => getRowStart(i + 1) - getRowStart(i)

  function rowAt(y: number) {
    let low = 0
    let high = count
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2)
      if (getRowStart(mid) <= y) low = mid
      else high = mid
    }
    return low
  }

  function measure() {
    if (!rowHeight) {
      width = viewport.clientWidth
      const heights = new Map<string, number>()
      const probe = document.createElement("div")
      probe.className = "message"
      rows.append(probe)
      for (let i = 0; i < count; i++) {
        const message = getRow(i)[1]
        if (!heights.has(message)) {
          probe.textContent = message
          heights.set(message, probe.offsetHeight)
        }
        offsets[i + 1] = offsets[i] + heights.get(message)!
      }
      probe.remove()
    }
    track.style.height = `${getRowStart(count)}px`
  }

  measure()
  const layer = hasLayer
    ? createTextLayer({
        container: track,
        scrollElement: viewport,
        count,
        ...(rowHeight
          ? {
              rowHeight,
              columns: "var(--columns)",
              groupSize: 250,
              getText: getRow,
            }
          : {
              getRowStart,
              getRowSize,
              groupSize: 1,
              getText: (i) => getRow(i)[1],
            }),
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
            onReveal()
        },
      })
    : undefined
  if (layer && !rowHeight) {
    layer.element
      .querySelectorAll<HTMLElement>(".fl-group:not(.fl-ruler)")
      .forEach((group, i) => group.toggleAttribute("data-reply", i % 2 === 1))
  }

  function render() {
    const top = viewport.scrollTop
    const bottom = top + viewport.clientHeight
    const first = rowAt(top)
    let end = first
    while (end < count && getRowStart(end) < bottom) end++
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
      row.className = rowHeight ? "line" : "message"
      row.setAttribute("role", "listitem")
      row.setAttribute("aria-posinset", String(i + 1))
      row.setAttribute("aria-setsize", String(count))
      row.setAttribute(
        "aria-label",
        cells
          .map((text, c) => (fields ? `${fields[c]} ${text}` : text))
          .join(", "),
      )
      row.style.top = `${getRowStart(i)}px`
      row.style.height = `${getRowSize(i)}px`
      if (matches.includes(i)) row.dataset.sample = ""
      if (!rowHeight) {
        row.dataset.author = cells[0]
        if (i % 2) row.dataset.reply = ""
        if (!layer) row.textContent = cells[1]
      } else if (!layer) {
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

  function onResize() {
    if (!rowHeight && viewport.clientWidth !== width) {
      const first = rowAt(viewport.scrollTop)
      const inset = viewport.scrollTop - getRowStart(first)
      measure()
      viewport.scrollTop = getRowStart(first) + inset
      layer?.measure()
      for (const row of drawn.values()) row.remove()
      drawn.clear()
    }
    render()
  }

  function onFonts() {
    width = 0
    onResize()
  }

  function scrollToRow(row: number) {
    const start = getRowStart(row)
    viewport.scrollTop =
      start - (viewport.clientHeight - getRowSize(row)) / 2
  }

  const observer = new ResizeObserver(onResize)
  observer.observe(viewport)
  document.fonts.addEventListener("loadingdone", onFonts)
  viewport.addEventListener("scroll", render, { passive: true })
  render()
  return {
    scrollToRow,
    destroy() {
      observer.disconnect()
      document.fonts.removeEventListener("loadingdone", onFonts)
      viewport.removeEventListener("scroll", render)
      layer?.destroy()
      for (const row of drawn.values()) row.remove()
    },
  }
}
