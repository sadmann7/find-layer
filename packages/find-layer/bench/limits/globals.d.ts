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
interface Window {
  __tall: {
    layer: import("../../src/core/text-layer.ts").TextLayer & {
      shift: number
      scrollToOffset(top: number): void
    }
    scroller: HTMLElement
    N: number
    ROW: number
    record(on: boolean): unknown[]
    row(i: number): { drawn?: number; middle: number }
  }
}
interface Window {
  __stream: {
    stats: {
      start: number
      done: number
      loaded: number
      build: number
      fillMs: number
      longestFill: number
    }
    log: { wall: number; first: number }[]
    frames: number[]
  }
}
