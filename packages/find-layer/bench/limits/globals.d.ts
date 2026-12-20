interface Window {
  __first: {
    log: { kind: string; wall: number; first: number }[]
    layer: import("../../src/core/text-layer.ts").TextLayer
    timings: { build: number }
    warmed: { blocks: number; ms: number; longest: number; done: number }
    longTasks: { ms: number; wall: number }[]
    scroller: HTMLElement
    rows: unknown[]
    ROW: number
  }
}
