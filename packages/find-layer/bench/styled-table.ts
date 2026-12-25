// Prints medians per arm: node bench/styled-table.ts <file.jsonl>...
import { readFileSync } from "node:fs"

const rows = process.argv
  .slice(2)
  .flatMap((file) => readFileSync(file, "utf8").trim().split("\n"))
  .map((line) => JSON.parse(line) as Record<string, number | string>)
const skipped = new Set(["round", "name", "part", "label", "at", "version"])
const cells = new Map<string, Map<string, number[]>>()
const labels = new Set<string>()
for (const row of rows)
  for (const [key, value] of Object.entries(row)) {
    if (skipped.has(key) || typeof value !== "number") continue
    const id = `${row.name} ${key}`
    const label = String(row.label)
    labels.add(label)
    if (!cells.has(id)) cells.set(id, new Map())
    const arms = cells.get(id)!
    if (!arms.has(label)) arms.set(label, [])
    arms.get(label)!.push(value)
  }
const median = (list: number[]) => {
  const s = list.toSorted((a, b) => a - b)
  return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2
}
console.log(["metric", ...labels].join(" | "))
for (const [id, arms] of cells)
  console.log(
    [
      id,
      ...Array.from(labels, (label) => {
        const list = arms.get(label)
        return list
          ? `${median(list)} (${Math.min(...list)}–${Math.max(...list)}, ${list.length})`
          : ""
      }),
    ].join(" | "),
  )
