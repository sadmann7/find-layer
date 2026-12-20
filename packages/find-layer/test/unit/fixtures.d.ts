import type { TextLayer, TextLayerOptions } from "find-layer"

declare global {
  interface Window {
    ready: boolean
    lib: typeof import("find-layer")
    mouseSelection: typeof import("find-layer/mouse-selection").mouseSelection
    workerLib: typeof import("find-layer/search")
    app: { layer: TextLayer | null; rows: number }
  }
  var t: {
    rows: string[][]
    layer: TextLayer
    options: TextLayerOptions
    scroller: HTMLElement
    frame: () => Promise<number>
    rangeOn: (word: string) => Range
  }
  var makeRoot: (doc?: Document) => ShadowRoot
  var mount: (
    root: ShadowRoot | HTMLElement,
    injectStyles?: boolean,
  ) => TextLayer
}
