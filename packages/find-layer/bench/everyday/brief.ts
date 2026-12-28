// Prints one short line per case from table.ts --json output: without -> with medians.
//
// Usage: node bench/everyday/table.ts out.jsonl --json | node bench/everyday/brief.ts [filter]
// With p95 as the second argument, each cell shows the p95 instead of the median.
import fs from "node:fs"

interface Summary {
  n: number
  median: number
  p95: number
  max: number
}
type Row = Record<string, Summary> & { group: string; metric: string }

const [filter = "", stat = "median"] = process.argv.slice(2)
const rows = JSON.parse(fs.readFileSync(0, "utf8")) as Row[]
const short = (value: number | undefined) =>
  value === undefined || value === null || Number.isNaN(value)
    ? "-"
    : Math.abs(value) >= 10
      ? value.toFixed(0)
      : value.toFixed(1)
const groups = new Map<string, string[]>()
for (const row of rows) {
  if (!row.metric.includes(filter)) continue
  const sides = Object.keys(row).filter(
    (key) => key !== "group" && key !== "metric",
  )
  const cells = sides.map(
    (side) => short(row[side][stat as "median"]) + (row[side].n ? "" : ""),
  )
  const list = groups.get(row.group) ?? []
  groups.set(row.group, list)
  list.push(
    `${row.metric}: ${cells.join(" / ")} [${sides.join("/")} n=${row[sides[0]].n}]`,
  )
}
for (const [group, list] of groups)
  console.log(`## ${group}\n${list.join("\n")}`)
