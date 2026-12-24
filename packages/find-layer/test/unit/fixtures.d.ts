import type { TextLayer, TextLayerOptions } from "find-layer"

declare global {
  interface Window {
    ready: boolean
    lib: typeof import("find-layer")
    mouseSelection: typeof import("find-layer/mouse-selection").mouseSelection
    workerLib: typeof import("find-layer/search")
    mountRows: (extra?: Partial<TextLayerOptions>) => {
      rows: string[]
      layer: TextLayer
    }
    rootSizes: (root: ParentNode) => number[]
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
  var blocksOf: (root: ParentNode) => HTMLElement[]
  var textOf: (root: ParentNode) => string
  var textNodesOf: (root: ParentNode) => Text[]
  var makeRoot: (doc?: Document) => ShadowRoot
  var mount: (
    root: ShadowRoot | HTMLElement,
    injectStyles?: boolean,
  ) => TextLayer
}
