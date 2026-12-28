import type { TextLayer, TextLayerOptions } from "../core/text-layer"
import { createTextLayer } from "./layer"

/** The parts of a lit-virtualizer element the layer reads. */
export interface LitVirtualizer {
  readonly items: readonly unknown[]
  element(index: number):
    | {
        scrollIntoView(options?: ScrollIntoViewOptions): void
      }
    | undefined
}

export type LitTextLayerOptions = Omit<TextLayerOptions, "count">

export interface LitTextLayer {
  readonly layer: TextLayer
  /** Re-reads the item count and row positions. */
  refresh(): void
  destroy(): void
}

/** Mounts the layer in a positioned wrapper around a lit-virtualizer element. */
export function createLitTextLayer(
  virtualizer: LitVirtualizer,
  options: LitTextLayerOptions,
): LitTextLayer {
  const layer = createTextLayer({
    ...options,
    count: virtualizer.items.length,
  })

  return {
    layer,
    refresh() {
      layer.setCount(virtualizer.items.length)
      layer.measure()
    },
    destroy: layer.destroy,
  }
}
