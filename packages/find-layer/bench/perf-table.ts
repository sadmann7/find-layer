// Summarizes bench/perf.sh output directories side by side.
// Usage: node perf-table.ts <label=dir>...
import fs from "node:fs"
const dirs = process.argv.slice(2).map((a) => a.split("="))
interface Metrics {
  label: string
  timings?: { buildMs: number }
  rssContentMB?: number
  jsHeapMB?: number
  firstBeforematchMs?: number
  countSettledMs?: number
  longTasks: { totalMs: number }
  jumps: number[]
  scroll: { p95: number }
}
const read = (f: string) =>
  fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : undefined
const range = (a: number[] | undefined) =>
  a?.length ? `${Math.min(...a)}–${Math.max(...a)}` : "–"
const rows: (string | number)[][] = []
for (const b of ["chromium", "firefox"]) {
  for (const size of ["100k", "1m"]) {
    const line = (
      metric: string,
      f: (dir: string) => number | string | undefined,
    ) =>
      rows.push([`${b} ${size}`, metric, ...dirs.map(([, d]) => f(d) ?? "–")])
    const mem = (d: string): Metrics | undefined =>
      read(`${d}/memory-${b}.json`)?.find?.(
        (c: Metrics) => c.label === `layer-${size}`,
      ) ??
      read(`${d}/memory-${b}.json`)?.cases?.find(
        (c: Metrics) => c.label === `layer-${size}`,
      )
    const lat = (d: string): Metrics | undefined =>
      read(`${d}/latency/${b}/${b}-mangotrio-latency.json`)?.cases.find(
        (c: Metrics) => c.label === `layer-${size}`,
      )
    const fsn = (d: string, label: string): Metrics | undefined =>
      read(`${d}/findsession/${b}-${size}.json`)?.runs.find(
        (r: Metrics) => r.label === label,
      )
    line("build ms", (d) => mem(d)?.timings?.buildMs)
    line("content RSS MB", (d) => mem(d)?.rssContentMB)
    line("JS heap MB", (d) => mem(d)?.jsHeapMB)
    line("first match ms", (d) => lat(d)?.firstBeforematchMs)
    line("count settled ms", (d) => lat(d)?.countSettledMs)
    line("long tasks ms", (d) => lat(d)?.longTasks.totalMs)
    for (const [label, q] of [
      ["no search", "none"],
      ["bar open on tyrell", "12.5k/125k"],
      ["bar open on mangotrio", "3"],
      ["after Esc", "after Esc"],
    ]) {
      line(`jumps ${q}`, (d) => range(fsn(d, label)?.jumps))
      line(`scroll p95 ${q}`, (d) => fsn(d, label)?.scroll.p95)
    }
  }
}
console.log(`| Browser, rows | Metric | ${dirs.map(([l]) => l).join(" | ")} |`)
console.log(`|---|---|${dirs.map(() => "---").join("|")}|`)
for (const r of rows) console.log(`| ${r.join(" | ")} |`)
