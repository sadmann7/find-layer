import type { TextLayer, TextLayerOptions } from "../core/text-layer"
import { createTextLayer } from "./layer"

/** The parts of virtua's `VirtualizerHandle` or `VListHandle` the layer reads. */
export interface VirtuaHandle {
  getItemOffset(index: number): number
  getItemSize(index: number): number
  scrollToIndex(
    index: number,
    opts?: { align?: "start" | "center" | "end" | "nearest" },
  ): void
}

export interface VirtuaTextLayerOptions extends Omit<
  TextLayerOptions,
  "getRowStart" | "getRowSize"
> {
  /** The `startMargin` passed to virtua, when content sits above the list in the same scroller. */
  startMargin?: number
}

export interface VirtuaTextLayer {
  readonly layer: TextLayer
  /** Re-reads row positions; call from virtua's `onResize`. */
  refresh(count?: number): void
  destroy(): void
}

/**
 * Feeds a text layer from a virtua handle. `container` is an element whose
 * top is the first item's top, such as a wrapper around `Virtualizer`.
 */
export function createVirtuaTextLayer(
  handle: VirtuaHandle,
  options: VirtuaTextLayerOptions,
): VirtuaTextLayer {
  const fixed = options.rowHeight !== undefined
  const margin = options.startMargin ?? 0
  const layer = createTextLayer({
    ...options,
    getRowStart: fixed ? undefined : (i) => handle.getItemOffset(i) - margin,
    getRowSize: fixed ? undefined : (i) => handle.getItemSize(i),
    scrollToRow:
      options.scrollToRow ??
      ((i) => handle.scrollToIndex(i, { align: "center" })),
  })

  let frame = 0
  function refresh(count?: number) {
    if (count !== undefined && count !== layer.count) layer.setCount(count)
    if (!fixed && !frame) {
      frame = requestAnimationFrame(() => {
        frame = 0
        layer.measure()
      })
    }
  }

  return {
    layer,
    refresh,
    destroy() {
      cancelAnimationFrame(frame)
      layer.destroy()
    },
  }
}
