import { warnRowSizeInDev } from "../core/row-options"
import type { TextLayer, TextLayerOptions } from "../core/text-layer"
import { wrapText } from "."

export const alwaysWraps = true

export function createTextLayer(options: TextLayerOptions): TextLayer {
  warnRowSizeInDev?.(options)
  return (options.wrap ?? wrapText)(options)
}
