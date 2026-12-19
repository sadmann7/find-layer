import { readFileSync } from "node:fs"

const results = new Map<string, number[]>()
for (const line of readFileSync(process.argv[2], "utf8").trim().split("\n")) {
  const row = JSON.parse(line)
  const key = [
    row.name + " " + row.version,
    row.rows,
    row.variable ? "variable" : "fixed",
    row.baseline ? "before" : "after",
    row.sha256.slice(0, 10),
    new URLSearchParams(row.url).get("searchable") ?? "all",
  ].join(" | ")
  const values = {
    buildMs: row.buildMs,
    first: row.first,
    firstFrame: row.firstFrame,
    next: row.next,
    nextFrame: row.nextFrame,
    edit: row.edit,
    insert: row.insert,
    append: row.append,
    drop: row.drop,
    p95: row.scroll.p95,
    nodes: row.nodes,
    readyMiB: row.ready.totalMiB,
    searchMiB: row.searching.totalMiB,
    readyContentMiB: row.ready.contentMiB,
    searchContentMiB: row.searching.contentMiB,
  }
  for (const [metric, value] of Object.entries(values)) {
    const id = key + " | " + metric
    if (!results.has(id)) results.set(id, [])
    results.get(id)!.push(value)
  }
}
console.log(
  "| Browser | Rows | Heights | Build | SHA-256 | Mask | Metric | Runs | Median | Min | Max |",
)
console.log("|---|---|---|---|---|---|---|---|---|---|---|")
for (const [id, values] of results) {
  const sorted = values.toSorted((a, b) => a - b)
  const n = sorted.length
  const median =
    (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2
  const stats = [median, sorted[0], sorted[n - 1]].map((x) => +x.toFixed(3))
  console.log("| " + [id, n, ...stats].join(" | ") + " |")
}
