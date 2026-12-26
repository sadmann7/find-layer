import type { TextLayer, TextLayerOptions } from "find-layer"
import type { wrapCss, wrapText } from "find-layer/wrap"

interface WrapList {
  rows: (string | Node)[]
  sizes: number[]
  drawn: Map<number, HTMLElement>
  layer: TextLayer
  place(): void
  draw(): void
}

declare global {
  var w: {
    createTextLayer: (options: TextLayerOptions) => TextLayer
    wrapText: typeof wrapText
    wrapCss: typeof wrapCss
    makeList: (
      rows: (string | Node)[],
      extra?: Partial<TextLayerOptions> & { guess?: number; rowClass?: string },
    ) => WrapList
    html: (text: string) => DocumentFragment
    rangeOn: (root: Node, word: string) => Range
    drift: (list: WrapList) => { max: number; count: number }
    frame: () => Promise<number>
    select: (range: Range) => void
    isInView: (range: Range) => boolean
    reveal: (el: HTMLElement) => void
    glide: (scroll: () => Promise<void>) => Promise<void>
    scroller: HTMLElement
    track: HTMLElement
    show?: () => void
  }
}
