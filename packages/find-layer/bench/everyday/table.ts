// Prints medians and p95 per metric from run.ts output, with find-layer beside without.
//
// Usage: node bench/everyday/table.ts <out.jsonl>... [--build=new] [--builds] [--json]
// With --builds, each column is a build instead of a page with or without the layer.
import fs from "node:fs"

const args = process.argv.slice(2)
const files = args.filter((arg) => !arg.startsWith("--"))
const only = args.find((arg) => arg.startsWith("--build="))?.slice(8)
const asJson = args.includes("--json")
const byBuild = args.includes("--builds")

interface Edit {
  sync: number
  frame: number
  late: number
  spent?: number[]
}
interface Load {
  sync: number
  frame: number
  late: number
  wall: number
  after: number
}
interface Memory {
  heapMiB?: number
  nodes?: number
  listeners?: number
  rssMiB: number
}
interface Scrolls {
  steady: number[][]
  jumps: number[][]
}
interface Entry {
  browser: string
  build: string
  app: string
  rows: number
  fl: number
  cpu: number
  loads: Load[]
  memoryMounted: Memory
  memoryFind?: Memory
  memoryRemount?: Memory[]
  scrollClosed?: Scrolls
  scrollOpen?: Scrolls
  rerender?: number[][]
  rerenderSpent?: number[]
  idleSpent?: number[]
  edits?: Record<string, Edit[]>
  find?: {
    first?: number | null
    next?: number | null
    letters?: { letter: string; spent?: number[]; maxGap: number }[]
  }
  errors?: string[]
}

const entries = files
  .flatMap((file) => fs.readFileSync(file, "utf8").trim().split("\n"))
  .map((line) => JSON.parse(line) as Entry)
  .filter((entry) => !only || entry.build === only)

const samples = new Map<string, Map<string, number[]>>()

function add(
  entry: Entry,
  metric: string,
  values: (number | null | undefined)[],
) {
  const side = byBuild ? entry.build : entry.fl ? "with" : "without"
  const key = `${entry.browser} ${entry.app} ${entry.rows} cpu${entry.cpu}|${metric}`
  const sides = samples.get(key) ?? new Map<string, number[]>()
  samples.set(key, sides)
  const list = sides.get(side) ?? []
  sides.set(side, list)
  for (const value of values) if (typeof value === "number") list.push(value)
}

function addScroll(entry: Entry, name: string, scrolls: Scrolls | undefined) {
  if (!scrolls) return
  for (const kind of ["steady", "jumps"] as const) {
    const frames = scrolls[kind].slice(5)
    const gaps = frames.slice(1).map(([start], k) => start - frames[k][0])
    add(
      entry,
      `${name} ${kind} work`,
      frames.map(([, work]) => work),
    )
    add(entry, `${name} ${kind} frame`, gaps)
    add(entry, `${name} ${kind} dropped %`, [
      (100 * gaps.filter((gap) => gap > 25).length) / gaps.length,
    ])
  }
}

for (const entry of entries) {
  if (entry.errors)
    console.error(entry.browser, entry.app, entry.rows, entry.errors)
  const work = (load: Load) => load.sync + load.frame + load.late
  add(entry, "load cold work", [work(entry.loads[0])])
  add(entry, "load cold longest", [
    Math.max(entry.loads[0].sync, entry.loads[0].frame, entry.loads[0].late),
  ])
  add(entry, "load warm work", entry.loads.slice(1).map(work))
  add(
    entry,
    "load warm after",
    entry.loads.slice(1).map((load) => load.after),
  )
  add(entry, "memory heap", [entry.memoryMounted.heapMiB])
  add(entry, "memory rss", [entry.memoryMounted.rssMiB])
  add(entry, "memory rss find open", [entry.memoryFind?.rssMiB])
  if (entry.memoryRemount) {
    const [before, after] = entry.memoryRemount
    add(entry, "remount heap growth", [
      after.heapMiB === undefined ? undefined : after.heapMiB - before.heapMiB!,
    ])
    add(entry, "remount nodes growth", [
      after.nodes === undefined ? undefined : after.nodes - before.nodes!,
    ])
    add(entry, "remount listeners growth", [
      after.listeners === undefined
        ? undefined
        : after.listeners - before.listeners!,
    ])
    add(entry, "remount rss growth", [after.rssMiB - before.rssMiB])
  }
  addScroll(entry, "scroll", entry.scrollClosed)
  addScroll(entry, "scroll find-open", entry.scrollOpen)
  if (entry.rerender) {
    add(
      entry,
      "rerender sync",
      entry.rerender.map(([, sync]) => sync),
    )
    add(
      entry,
      "rerender work",
      entry.rerender.map(([, , work]) => work),
    )
    add(entry, "rerender task/100", [
      entry.rerenderSpent && entry.rerenderSpent[0] - entry.idleSpent![0],
    ])
    add(entry, "rerender script/100", [
      entry.rerenderSpent && entry.rerenderSpent[1] - entry.idleSpent![1],
    ])
  }
  for (const [name, list] of Object.entries(entry.edits ?? {})) {
    add(
      entry,
      `edit ${name}`,
      list.map((edit) => edit.sync + edit.frame),
    )
    add(
      entry,
      `edit ${name} late`,
      list.map((edit) => edit.late),
    )
    add(
      entry,
      `edit ${name} task`,
      list.map((edit) => edit.spent?.[0]),
    )
    add(
      entry,
      `edit ${name} script`,
      list.map((edit) => edit.spent?.[1]),
    )
    add(
      entry,
      `edit ${name} layout`,
      list.map((edit) => edit.spent?.[2]),
    )
    add(
      entry,
      `edit ${name} style`,
      list.map((edit) => edit.spent?.[3]),
    )
  }
  add(entry, "find first", [entry.find?.first])
  add(entry, "find next", [entry.find?.next])
  for (const [k, letter] of (entry.find?.letters ?? []).entries()) {
    const typed = "mangotrio".slice(0, k + 1)
    add(entry, `find type ${typed} task`, [letter.spent?.[0]])
    add(entry, `find type ${typed} layout`, [letter.spent?.[2]])
    add(entry, `find type ${typed} gap`, [letter.maxGap])
  }
}

function quantile(list: number[], q: number) {
  const sorted = list.slice().sort((a, b) => a - b)
  if (!sorted.length) return NaN
  const at = (sorted.length - 1) * q
  const low = Math.floor(at)
  return sorted[low] + (sorted[Math.ceil(at)] - sorted[low]) * (at - low)
}

const format = (value: number) =>
  Number.isNaN(value) ? "-" : value >= 100 ? value.toFixed(0) : value.toFixed(1)

function summary(list: number[] = []) {
  return {
    n: list.length,
    median: quantile(list, 0.5),
    p95: quantile(list, 0.95),
    p99: quantile(list, 0.99),
    min: Math.min(...list),
    max: Math.max(...list),
  }
}

const out: Record<string, unknown>[] = []
for (const [key, sides] of samples) {
  const [group, metric] = key.split("|")
  const row: Record<string, unknown> = { group, metric }
  for (const [side, list] of sides) row[side] = summary(list)
  out.push(row)
}

if (asJson) console.log(JSON.stringify(out))
else {
  let last = ""
  for (const row of out) {
    if (row.group !== last) console.log(`\n## ${(last = row.group as string)}`)
    const cells = Object.entries(row)
      .filter(([name]) => name !== "group" && name !== "metric")
      .map(([name, value]) => {
        const s = value as ReturnType<typeof summary>
        return `${name} ${format(s.median)} (p95 ${format(s.p95)}, ${format(s.min)}-${format(s.max)}, n=${s.n})`
      })
    console.log(`${(row.metric as string).padEnd(34)} ${cells.join("  |  ")}`)
  }
}
