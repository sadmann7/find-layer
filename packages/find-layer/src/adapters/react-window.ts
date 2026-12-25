import {
  createTextLayer,
  type TextLayer,
  type TextLayerOptions,
} from "../core/text-layer"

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
  if (!element) throw new Error("find-layer: the list isn't mounted yet")
  const { rowHeight } = options
  let starts: Float64Array | undefined

  function offsets(count: number) {
    if (typeof rowHeight === "number") return
    starts = new Float64Array(count + 1)
    for (let i = 0; i < count; i++) starts[i + 1] = starts[i] + rowHeight(i)
  }
  offsets(options.count)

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
    scrollToRow:
      options.scrollToRow ??
      ((index) =>
        list.scrollToRow({ index, align: "center", behavior: "instant" })),
  })

  // The list element spans only the view, and its rows can be wider.
  const fitWidth = () => {
    const { style } = layer.element
    style.minWidth = ""
    const width = element.scrollWidth
    if (width > element.clientWidth) style.minWidth = width + "px"
  }
  const { measure, setColumns } = layer
  layer.measure = () => {
    fitWidth()
    measure()
  }
  layer.setColumns = (columns) => {
    fitWidth()
    setColumns(columns)
  }
  fitWidth()
  const resizeObserver =
    typeof ResizeObserver === "undefined"
      ? undefined
      : new ResizeObserver(fitWidth)
  resizeObserver?.observe(element)

  return {
    layer,
    refresh(count = layer.count) {
      offsets(count)
      if (count !== layer.count) {
        layer.setCount(count)
        if (typeof rowHeight === "number") {
          fitWidth()
          return
        }
      }
      layer.measure()
    },
    destroy() {
      resizeObserver?.disconnect()
      layer.destroy()
    },
  }
}
