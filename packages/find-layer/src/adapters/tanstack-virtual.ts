import {
  createTextLayer,
  type TextLayer,
  type TextLayerOptions,
} from "../core/text-layer"

interface Row {
  readonly start: number
  readonly size: number
}

/**
 * The parts of a TanStack Virtual `Virtualizer` the adapter reads. Any
 * virtualizer from `useVirtualizer`, `useWindowVirtualizer` or virtual-core 3
 * fits, whatever its element types or package copy.
 */
export interface TanstackVirtualizer {
  readonly options: {
    readonly count: number
    readonly overscan?: number
    readonly scrollMargin?: number
  }
  readonly scrollElement: Element | Window | null
  readonly measurementsCache: readonly Row[]
  getTotalSize(): number
  scrollToIndex(
    index: number,
    options?: { align?: "start" | "center" | "end" | "auto" },
  ): void
  resizeItem?(index: number, size: number): void
  readonly scrollOffset?: number | null
  shouldAdjustScrollPositionOnItemSizeChange?: AdjustsScroll
}

type AdjustsScroll =
  | ((item: any, delta: number, virtualizer: any) => boolean)
  | undefined

type Hold = NonNullable<AdjustsScroll> & { own?: AdjustsScroll }

export interface TanstackTextLayerOptions extends Omit<
  TextLayerOptions,
  "scrollElement" | "count" | "getRowStart" | "getRowSize"
> {
  /** Defaults to the virtualizer's scroll element. */
  scrollElement?: HTMLElement | Window
}

export interface TanstackTextLayer {
  readonly layer: TextLayer
  /** Re-reads the count and row positions from the virtualizer. */
  refresh(): void
  destroy(): void
}

/**
 * Feeds a text layer from a TanStack Virtual virtualizer. `container` is the
 * element sized to `getTotalSize()`; pass `rowHeight` when every row has the
 * same height, or leave it out to follow the virtualizer's measurements.
 */
export function createTanstackTextLayer(
  virtualizer: TanstackVirtualizer,
  options: TanstackTextLayerOptions,
): TanstackTextLayer {
  const scrollElement =
    options.scrollElement ??
    (virtualizer.scrollElement as HTMLElement | Window | null)
  if (!scrollElement)
    throw new Error(
      "find-layer: the virtualizer has no scroll element yet; create the layer after mount",
    )
  const margin = () => virtualizer.options.scrollMargin ?? 0
  let isStale = false
  function items() {
    // resizeItem() leaves the cache as it was until the next read through the virtualizer.
    if (isStale) virtualizer.getTotalSize()
    isStale = false
    return virtualizer.measurementsCache
  }
  // Rows as the layer read them since it last measured. These are copies, as
  // Solid's binding edits the virtualizer's own rows in place.
  const read = new Map<number, Row>()
  function rowAt(index: number) {
    const row = items()[index]
    if (row && !read.has(index))
      read.set(index, { start: row.start, size: row.size })
    return row
  }
  function rowStart(index: number) {
    const row = rowAt(index)
    if (row) return row.start - margin()
    const last = items().at(-1)
    return last ? last.start + last.size - margin() : 0
  }
  const fixed = options.rowHeight !== undefined
  // Before 3.7, resizeItem() took the item instead of its index.
  const takesIndex =
    !!virtualizer.resizeItem && !("measureElementCache" in virtualizer)
  function setRowSize(index: number, size: number) {
    virtualizer.resizeItem!(index, size)
    isStale = true
  }

  // Correcting the scroll for a row measured on the way stops Find's glide in
  // iOS Safari. The layer has a minimum height only during a glide.
  const isGliding = () =>
    "GestureEvent" in window && !!layer.element.style.minHeight
  function holdScroll() {
    const current: Hold | undefined =
      virtualizer.shouldAdjustScrollPositionOnItemSizeChange
    // Another layer on the virtualizer can have left its hold here.
    const own = current && "own" in current ? current.own : current
    const release = () => {
      if (virtualizer.shouldAdjustScrollPositionOnItemSizeChange === hold)
        virtualizer.shouldAdjustScrollPositionOnItemSizeChange = own
    }
    const hold: Hold = (item, delta, instance) => {
      if (isGliding()) return false
      release()
      return own
        ? own(item, delta, instance)
        : item.start < virtualizer.scrollOffset!
    }
    hold.own = own
    virtualizer.shouldAdjustScrollPositionOnItemSizeChange = hold
    const glideObserver = new MutationObserver(() => {
      if (isGliding()) return
      glideObserver.disconnect()
      release()
    })
    glideObserver.observe(layer.element, { attributeFilter: ["style"] })
  }

  const layer = createTextLayer({
    ...options,
    onReveal(detail) {
      if (isGliding()) holdScroll()
      options.onReveal?.(detail)
    },
    // A wrapped row's text belongs to the row the app draws, so both draw the same ones.
    overscan:
      options.overscan ??
      (options.wrap ? virtualizer.options.overscan : undefined),
    scrollElement,
    count: virtualizer.options.count,
    getRowStart: fixed ? undefined : rowStart,
    getRowSize: fixed ? undefined : (i) => rowAt(i)?.size ?? 0,
    setRowSize: fixed
      ? undefined
      : (options.setRowSize ?? (takesIndex ? setRowSize : undefined)),
    scrollToRow:
      options.scrollToRow ??
      ((i) => virtualizer.scrollToIndex(i, { align: "center" })),
  })

  let size = -1
  let rows: readonly Row[] | undefined
  let frame = 0
  const { measure } = layer
  layer.measure = () => {
    size = virtualizer.getTotalSize()
    rows = virtualizer.measurementsCache
    read.clear()
    measure()
    if (fixed) return
    // A row drawn later in the frame can bring back the container's last
    // height, which a ResizeObserver doesn't report.
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (layer.count === virtualizer.options.count) handle.refresh()
    })
  }

  // Rows can move without changing the total. An inline getItemKey makes a new
  // array on every render, so a new one doesn't mean that they did.
  function hasMoved() {
    const next = virtualizer.measurementsCache
    if (rows === next) return false
    rows = next
    for (const [index, { start, size }] of read)
      if (next[index]?.start !== start || next[index].size !== size) return true
    return false
  }

  function refresh() {
    const total = virtualizer.getTotalSize()
    const count = virtualizer.options.count
    const countChanged = count !== layer.count
    if (countChanged) layer.setCount(count)
    if (!fixed && (countChanged || total !== size || hasMoved()))
      layer.measure()
  }

  let isWaiting = false
  let observeFrame = 0
  const observer =
    typeof ResizeObserver === "undefined"
      ? undefined
      : new ResizeObserver(() => {
          if (isWaiting) observeNextFrame()
          isWaiting = false
          handle.refresh()
        })
  observer?.observe(options.container)
  // The app can resize the container while its rows report their heights, and
  // the browser logs an error if the container is watched at that moment.
  function observeNextFrame() {
    observer?.disconnect()
    cancelAnimationFrame(observeFrame)
    observeFrame = requestAnimationFrame(() => {
      observer?.disconnect()
      observer?.observe(options.container)
    })
  }
  const styleObserver = new MutationObserver(() => {
    const wasWaiting = isWaiting
    isWaiting = layer.count !== virtualizer.options.count
    if (wasWaiting && isWaiting) return
    observeNextFrame()
    // The app can still edit the layer before the browser reports this child.
    if (isWaiting)
      observer?.observe(layer.element.firstElementChild ?? layer.element)
    else handle.refresh()
  })
  if (!fixed)
    styleObserver.observe(options.container, { attributeFilter: ["style"] })

  const handle: TanstackTextLayer = {
    layer,
    refresh,
    destroy() {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(observeFrame)
      observer?.disconnect()
      styleObserver.disconnect()
      layer.destroy()
    },
  }
  refresh()
  return handle
}
