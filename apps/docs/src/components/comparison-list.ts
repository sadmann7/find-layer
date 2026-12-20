import { createTextLayer, supportsUntilFound } from "find-layer"
import type { Example } from "@/components/comparison-data"

const format = new Intl.NumberFormat("en-US")

export function mountList(
  viewport: HTMLElement,
  example: Example,
  getRow: (index: number) => string[],
  onMatchChange: (hasMatch: boolean) => void,
  onRevealSample?: () => void,
) {
  const track = viewport.firstElementChild as HTMLElement
  const range = viewport.nextElementSibling as HTMLElement
  const drawn = new Map<number, HTMLElement>()
  const { count, matches, rowHeight } = example
  const isVariable = rowHeight === "auto"
  const offsets = [0]
  const messages = isVariable
    ? Array.from({ length: count }, (_, i) => getRow(i)[1])
    : []
  const getRowStart = (i: number) => (isVariable ? offsets[i] : i * rowHeight)
  const getRowSize = (i: number) => getRowStart(i + 1) - getRowStart(i)

  function measure() {
    if (isVariable) {
      const heights = measureMessages(track, messages)
      for (let i = 0; i < count; i++)
        offsets[i + 1] = offsets[i] + heights.get(messages[i])!
    }
    track.style.height = `${getRowStart(count)}px`
  }

  measure()
  const layer =
    onRevealSample && supportsUntilFound()
      ? createTextLayer({
          container: track,
          scrollElement: viewport,
          count,
          ...(isVariable
            ? { getRowStart, getRowSize, groupSize: 1 }
            : { rowHeight, columns: "var(--columns)", groupSize: 250 }),
          getText: (i) => (isVariable ? messages[i] : getRow(i)),
          ariaHidden: true,
          onReveal({ row, groupStart, groupCount }) {
            // Chromium reports the group without a row.
            if (
              matches.some((i) =>
                row === undefined
                  ? i >= groupStart && i < groupStart + groupCount
                  : i === row,
              )
            )
              onRevealSample()
          },
        })
      : undefined

  function render() {
    const top = Math.max(0, viewport.scrollTop)
    const bottom = top + viewport.clientHeight
    const first = isVariable ? rowAt(offsets, top) : Math.floor(top / rowHeight)
    let end = first
    while (end < count && getRowStart(end) < bottom) end++
    onMatchChange(matches.some((index) => index >= first && index < end))
    const startRow =
      top - getRowStart(first) > getRowSize(first) / 2 ? first + 1 : first
    const endRow =
      getRowStart(end) - bottom > getRowSize(end - 1) / 2 ? end - 1 : end
    range.textContent = `Rows ${format.format(startRow + 1)}–${format.format(endRow)} of ${format.format(count)}`
    for (const [index, row] of drawn) {
      if (index >= first && index < end) continue
      row.remove()
      drawn.delete(index)
    }
    for (let i = end - 1; i >= first; i--) {
      if (drawn.has(i)) continue
      const cells = getRow(i)
      const row = document.createElement("div")
      row.className = isVariable ? "message" : "line"
      row.setAttribute("role", "listitem")
      row.setAttribute("aria-posinset", String(i + 1))
      row.setAttribute("aria-setsize", String(count))
      row.style.top = getRowStart(i) + "px"
      row.style.height = getRowSize(i) + "px"
      if (matches.includes(i)) row.dataset.sample = ""
      row.setAttribute("aria-label", example.label(cells))
      if (isVariable) {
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
      track.insertBefore(row, drawn.get(i + 1) ?? null)
      drawn.set(i, row)
    }
  }

  let width = viewport.clientWidth
  let height = viewport.clientHeight
  function onResize() {
    if (isVariable) {
      const first = rowAt(offsets, viewport.scrollTop)
      const inset = viewport.scrollTop - offsets[first]
      measure()
      viewport.scrollTop =
        offsets[first] + Math.min(inset, getRowSize(first) - 1)
      layer?.measure()
      for (const row of drawn.values()) row.remove()
      drawn.clear()
    }
    render()
  }

  const observer = new ResizeObserver(() => {
    if (width === viewport.clientWidth && height === viewport.clientHeight)
      return
    width = viewport.clientWidth
    height = viewport.clientHeight
    onResize()
  })
  observer.observe(viewport)
  document.fonts.addEventListener("loadingdone", onResize)
  viewport.addEventListener("scroll", render, { passive: true })
  render()
  return () => {
    observer.disconnect()
    document.fonts.removeEventListener("loadingdone", onResize)
    viewport.removeEventListener("scroll", render)
    layer?.destroy()
    for (const row of drawn.values()) row.remove()
  }
}

function rowAt(offsets: number[], top: number) {
  let low = 0
  let high = offsets.length - 1
  while (low + 1 < high) {
    const mid = Math.floor((low + high) / 2)
    if (offsets[mid] <= top) low = mid
    else high = mid
  }
  return low
}

function measureMessages(track: HTMLElement, messages: string[]) {
  const probes = Array.from(new Set(messages), (message) => {
    const probe = document.createElement("div")
    probe.className = "message"
    probe.style.visibility = "hidden"
    probe.textContent = message
    track.append(probe)
    return { message, probe }
  })
  const heights = new Map(
    probes.map(({ message, probe }) => [message, probe.offsetHeight]),
  )
  for (const { probe } of probes) probe.remove()
  return heights
}
