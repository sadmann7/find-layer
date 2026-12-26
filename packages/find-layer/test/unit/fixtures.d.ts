import type { TextLayer, TextLayerOptions } from "find-layer"

declare global {
  interface Window {
    ready: boolean
    lib: typeof import("find-layer")
    mouseSelection: typeof import("find-layer/mouse-selection").mouseSelection
    appText: typeof import("find-layer/app-text").appText
    workerLib: typeof import("find-layer/search")
    mountList: (extra?: Partial<TextLayerOptions>) => {
      rows: string[]
      layer: TextLayer
    }
    rootSizes: (root: ParentNode) => number[]
    hydration?: { errors: string[]; loadRows: () => void }
    app: { layer: TextLayer | null; rows: number }
    find: (text: string) => boolean
    menu?: boolean[]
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
    count?: number,
  ) => TextLayer
}
