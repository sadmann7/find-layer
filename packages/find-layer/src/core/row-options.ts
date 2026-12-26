import type { TextLayerOptions } from "./text-layer"

declare const process: { env: { NODE_ENV?: string } }

function warnRowSize({ getRowSize, getRowStart }: TextLayerOptions) {
  if (getRowSize && !getRowStart)
    console.warn(
      "find-layer: getRowSize needs getRowStart too. Without it, every row starts at a multiple of rowHeight.",
    )
}

export let warnRowSizeInDev: typeof warnRowSize | undefined
try {
  if (process.env.NODE_ENV !== "production") warnRowSizeInDev = warnRowSize
} catch {
  // Bundlers replace the expression. Without one, process doesn't exist.
}

export function checkText(text: unknown, index: number) {
  if (!text || typeof text !== "object")
    throw new Error(
      `find-layer: getText returned ${text} for row ${index}. It has to return a string or an array of strings.`,
    )
}

export function cleanCell(text: string): string {
  if (typeof text !== "string")
    throw new Error(
      `find-layer: getText returned a cell with ${text}. Every cell has to be a string.`,
    )
  return text.replace(/[\t\n\r]/g, " ")
}
