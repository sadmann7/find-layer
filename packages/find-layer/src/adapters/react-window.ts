import type { TextLayer, TextLayerOptions } from "../core/text-layer"
import { createTextLayer } from "./layer"

/** The parts of react-window 2's `ListImperativeAPI` the layer reads. */
export interface ReactWindowListApi {
  readonly element: HTMLDivElement | null
  scrollToRow(config: {
    index: number
    align?: "auto" | "center" | "end" | "smart" | "start"
    behavior?: "auto" | "instant" | "smooth"
  }): void
}

export interface ReactWindowTextLayerOptions extends Omit<
  TextLayerOptions,
  "container" | "scrollElement" | "rowHeight" | "getRowStart" | "getRowSize"
> {
  /** The `rowHeight` given to `List`: a number, or a function of the index. */
  rowHeight: number | ((index: number) => number)
}

export interface ReactWindowTextLayer {
  readonly layer: TextLayer
  /** Row heights or the count changed. */
  refresh(count?: number): void
  destroy(): void
}

/**
 * Feeds a text layer from a react-window 2 `List`. The list element is both
 * the scroller and the container, since `List` places rows inside it.
 */
export function createReactWindowTextLayer(
  list: ReactWindowListApi,
  options: ReactWindowTextLayerOptions,
): ReactWindowTextLayer {
  const element = list.element
  if (!element)
    throw new Error(
      "find-layer: the list has no element yet; create the layer after its next render",
    )
  const { rowHeight } = options
  let starts: Float64Array | undefined

  function offsets(count: number) {
    if (typeof rowHeight === "number") return
    starts = new Float64Array(count + 1)
    for (let i = 0; i < count; i++) starts[i + 1] = starts[i] + rowHeight(i)
  }
  offsets(options.count)

  // The list can measure a row as slightly taller than its text, and its size wins.
  const sentSizes = new Map<number, number>()
  function setRowSize(index: number, size: number) {
    if (sentSizes.get(index) === size) return
    sentSizes.set(index, size)
    options.setRowSize!(index, size)
    if (!starts) return
    const change = size - starts[index + 1] + starts[index]
    for (let i = index + 1; i < starts.length; i++) starts[i] += change
  }

  const layer = createTextLayer({
    ...options,
    container: element,
    scrollElement: element,
    rowHeight: typeof rowHeight === "number" ? rowHeight : undefined,
    getRowStart: typeof rowHeight === "number" ? undefined : (i) => starts![i],
    getRowSize:
      typeof rowHeight === "number"
        ? undefined
        : (i) => starts![i + 1] - starts![i],
    setRowSize: options.setRowSize && setRowSize,
    scrollToRow:
      options.scrollToRow ??
      ((index) =>
        list.scrollToRow({ index, align: "center", behavior: "instant" })),
  })

  const { measure } = layer
  layer.measure = () => {
    offsets(layer.count)
    measure()
  }

  return {
    layer,
    refresh(count = layer.count) {
      sentSizes.clear()
      if (count !== layer.count) {
        offsets(count)
        layer.setCount(count)
        if (typeof rowHeight === "number") return
      }
      layer.measure()
    },
    destroy() {
      layer.destroy()
    },
  }
}
