import type { TextLayer, TextLayerOptions } from "find-layer"

export interface RowBox {
  row: number
  top: number
  bottom: number
}

export interface ListOptions extends Pick<
  TextLayerOptions,
  "count" | "getText" | "columns" | "onReveal" | "scrollToRow" | "split"
> {
  ROW: number
  rows?: readonly { id: string; customer: string; note: string }[]
  measured?: boolean
  paddingEnd?: (count: number) => number
  extra?: Partial<TextLayerOptions>
}
export interface MountedList {
  scroller: HTMLElement
  layer: TextLayer
  setCount(count: number): void
  /** Set by lists whose rows differ in height and that edit the layer themselves. */
  chat?: {
    /** Redraws after the page's rows changed. */
    refresh(): void
    /** Each row in view, with its edges from the top of the scroller. */
    rowsInView(): RowBox[]
    isWordInView(row: number, word: string): boolean
    scrollToRow(row: number): void
    getText(row: number): string
  }
  destroy?(): void | Promise<void>
}

type Ready = (layer: TextLayer, setCount: MountedList["setCount"]) => void
export type MountList = (
  kind: string,
  host: HTMLElement,
  options: ListOptions,
) => Promise<MountedList>

const dots = [
  "#3b82f6",
  "#10b981",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
  "#14b8a6",
  "#64748b",
  "#ec4899",
]

export function dot(index: number) {
  return dots[index % dots.length]
}

export function layerOptions<T>(options: ListOptions, container: T) {
  return {
    container,
    getText: (i: number) => options.getText(i),
    columns: options.columns,
    onReveal: options.onReveal,
    scrollToRow: options.scrollToRow,
    split: options.split,
    rowHeight: options.measured ? undefined : options.ROW,
    ...options.extra,
  }
}

export function mountListApp(
  host: HTMLElement,
  start: (ready: Ready) => () => void | Promise<void>,
) {
  return new Promise<Required<Omit<MountedList, "chat">>>((resolve) => {
    const destroy = start((layer, setCount) => {
      resolve({ scroller: host, layer, setCount, destroy: () => destroy() })
    })
  })
}
