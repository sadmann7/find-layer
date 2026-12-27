import type { TextLayer } from "find-layer"
import { wrapText } from "../../../src/wrap/index.ts"

export interface Line {
  id: number
  text: string
  size: number
}

export interface ListProps {
  kind: string
  mode: "fixed" | "varying" | "wrap"
  lines: Line[]
  host: HTMLElement
}

export interface Log {
  layer(): TextLayer | null | undefined
  change(lines: Line[], edit: Edit, order: Order): void
  destroy(): void | Promise<void>
}

/** Whether the app edits the layer before its rows, after them or in an effect. */
export type Order = "layer" | "rows" | "effect"
export type Edit = (layer: TextLayer) => void
export type MountLog = (props: ListProps) => Log | Promise<Log>

export const ROW = 24

export function toStarts(lines: Line[]) {
  const starts = [0]
  for (const { size } of lines) starts.push(starts.at(-1)! + size)
  return starts
}

export function layerOptions(mode: ListProps["mode"], lines: () => Line[]) {
  return {
    getText(i: number) {
      // The background check reads every row too, whenever its timer fires.
      if (i === 42 && !new Error().stack?.includes("compareRowsFrom"))
        window.textReads++
      return lines()[i].text
    },
    rowHeight: mode === "fixed" ? ROW : undefined,
    wrap: mode === "wrap" ? wrapText : undefined,
    getRowClass: mode === "wrap" ? () => "text" : undefined,
  }
}

export function coreSizes(mode: ListProps["mode"], lines: () => Line[]) {
  if (mode === "fixed") return {}
  return {
    getRowStart: (i: number) => toStarts(lines())[i] ?? fail(i),
    getRowSize: (i: number) => (lines()[i] ?? fail(i)).size,
  }
}

function fail(i: number): never {
  throw new RangeError(`The app has no row ${i}`)
}
