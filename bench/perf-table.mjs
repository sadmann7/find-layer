// Summarizes bench/perf.sh output directories side by side.
// Usage: node perf-table.mjs <label=dir>...
import fs from "node:fs"
const dirs = process.argv.slice(2).map((a) => a.split("="))
const read = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : undefined)
const range = (a) => (a?.length ? `${Math.min(...a)}–${Math.max(...a)}` : "–")
const rows = []
for (const b of ["chromium", "firefox"]) {
  for (const size of ["100k", "1m"]) {
    const line = (metric, f) => rows.push([`${b} ${size}`, metric, ...dirs.map(([, d]) => f(d) ?? "–")])
    const mem = (d) => read(`${d}/memory-${b}.json`)?.find?.((c) => c.label === `layer-${size}`) ?? read(`${d}/memory-${b}.json`)?.cases?.find((c) => c.label === `layer-${size}`)
    const lat = (d) => read(`${d}/latency/${b}/${b}-mangotrio-latency.json`)?.cases.find((c) => c.label === `layer-${size}`)
    const fsn = (d, label) => read(`${d}/findsession/${b}-${size}.json`)?.runs.find((r) => r.label === label)
    line("build ms", (d) => mem(d)?.timings.buildMs)
    line("content RSS MB", (d) => mem(d)?.rssContentMB)
    line("JS heap MB", (d) => mem(d)?.jsHeapMB)
    line("first match ms", (d) => lat(d)?.firstBeforematchMs)
    line("count settled ms", (d) => lat(d)?.countSettledMs)
    line("long tasks ms", (d) => lat(d)?.longTasks.totalMs)
    for (const [label, q] of [["no search", "none"], ["bar open on tyrell", "12.5k/125k"], ["bar open on mangotrio", "3"], ["after Esc", "after Esc"]]) {
      line(`jumps ${q}`, (d) => range(fsn(d, label)?.jumps))
      line(`scroll p95 ${q}`, (d) => fsn(d, label)?.scroll.p95)
    }
  }
}
console.log(`| Browser, rows | Metric | ${dirs.map(([l]) => l).join(" | ")} |`)
console.log(`|---|---|${dirs.map(() => "---").join("|")}|`)
for (const r of rows) console.log(`| ${r.join(" | ")} |`)
