import type { CellSpan } from "./text-layer"

export const TAB = 9
export const NEWLINE = 10
// Chromium makes an object for each tab or line break, but not for these.
export const GRID_BREAK = 0x85
export const GRID_ROW = "\x85\x80\x1f"
export const GRID_ROW_CODE = "\x80"
export const GRID_TEXT = "\x1f"
export const MISSING_CELL = "\x9f"
export const PUSHES = "\x93\x94\x95\x96\x97\x98\x99\x9a\x9b\x9c\x9d\x9e"
export const MAX_GRID_CELLS = 30
export const MAX_APP_TEXT_CELLS = 18

export const codeOf = (cell: number) =>
  String.fromCharCode(128 + cell + (cell > 4 ? 1 : 0))

export const gridTab = (code: string) => "\x85" + code + "\x1f"

export const missingCells = (from: number, to: number) =>
  gridTab(MISSING_CELL).repeat(Math.max(0, to - from))

export const codeAt = ({ node, start }: CellSpan) =>
  Math.max(
    node.data.lastIndexOf("\x85", start - 1),
    node.data.lastIndexOf("\n", start - 1),
  ) + 1

export function breakAt(isGrid: boolean, text: string, at: number) {
  const c = text.charCodeAt(at)
  if (isGrid && (c === GRID_BREAK || c === NEWLINE))
    return text[at + 1] === GRID_ROW[1] ? NEWLINE : TAB
  return c === TAB || c === NEWLINE ? c : 0
}
