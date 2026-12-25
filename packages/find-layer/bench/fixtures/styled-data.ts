import { examples } from "../../../../apps/docs/src/components/comparison-data.ts"
import { makeRows } from "../../site/data.ts"

// The docs demo's invoices, or the scale benchmark's three columns, at any count.
export function styledRows(shape: string, n: number): string[][] {
  if (shape === "bench")
    return makeRows(n, 0).map(({ id, customer, note }) => [id, customer, note])
  const { getRow, count, matches } = examples.find(
    ({ name }) => name === "Invoices",
  )!
  const found = new Set([0.305, 0.61, 0.915].map((f) => Math.floor(n * f)))
  return Array.from({ length: n }, (_, i) => {
    const at = i % count
    const row = getRow(matches.includes(at) ? at + 1 : at)
    row[0] = `INV-${String(i + 1).padStart(7, "0")}`
    if (found.has(i)) row[1] = "Lindqvist Marine"
    return row
  })
}
