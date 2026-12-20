// Medians, with the lowest and highest run, from the files cost.ts writes.
//
// Usage: node bench/wrapped/summary.ts <file.jsonl>...
import { readFileSync } from "node:fs"

interface Run {
  label: string
  error?: string
  ready: number
  searching: number
  build: { laidOut: number; toFrame: number }
  first: { shown: number }
  next: { shown: number }
  nextNarrow: { shown: number }
  resize: { app: number; layer: number; toFrame: number }
  scroll: { p95: number; max: number }
}

const columns: [string, (run: Run) => number | undefined][] = [
  ["build", (run) => run.build.laidOut],
  ["first Find", (run) => run.first?.shown],
  ["next", (run) => run.next?.shown],
  ["next after resize", (run) => run.nextNarrow?.shown],
  ["resize (layer)", (run) => run.resize?.layer],
  ["resize to frame", (run) => run.resize?.toFrame],
  ["scroll p95", (run) => run.scroll?.p95],
  ["MiB before", (run) => run.ready],
  ["MiB after Find", (run) => run.searching],
]

const show = (value: number) =>
  value < 10 ? value.toFixed(1) : Math.round(value).toLocaleString("en")

for (const file of process.argv.slice(2)) {
  const runs = readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Run)
  console.log(`\n${file.split("/").at(-1)}\n`)
  console.log(
    `| variant | runs | ${columns.map(([name]) => name).join(" | ")} |`,
  )
  console.log(`| --- | --- |${" ---: |".repeat(columns.length)}`)
  for (const label of new Set(runs.map((run) => run.label))) {
    const own = runs.filter((run) => run.label === label)
    const good = own.filter((run) => !run.error)
    const cells = columns.map(([, read]) => {
      const values = good
        .map(read)
        .filter((value) => value !== undefined)
        .toSorted((a, b) => a - b)
      if (!values.length) return "–"
      const middle = values[values.length >> 1]
      return values.length > 1
        ? `${show(middle)} (${show(values[0])}–${show(values.at(-1)!)})`
        : show(middle)
    })
    console.log(
      `| ${label} | ${good.length}/${own.length} | ${cells.join(" | ")} |`,
    )
  }
}
