// Prints medians per case from run.ts output, with find-layer beside without.
//
// Usage: node bench/everyday/table.ts <out.jsonl>...
// Each cell is "with / without (lowest to highest median of a single run)".
import fs from "node:fs"

interface Timing {
  sync: number
  frame: number
  late: number
}
interface Entry {
  browser: string
  build: string
  app: string
  rows: number
  fl: number
  cpu: number
  loads?: Timing[]
  steady?: number[][]
  jumps?: number[][]
  edits?: Timing[]
  memory?: number
  memoryFind?: number
  first?: number
  errors?: string[]
}

const entries = process.argv
  .slice(2)
  .flatMap((file) => fs.readFileSync(file, "utf8").trim().split("\n"))
  .map((line) => JSON.parse(line) as Entry)

for (const { browser, app, rows, fl, cpu, errors } of entries)
  if (errors) console.error(browser, app, rows, fl, cpu, errors)

function median(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2
}

// The first frames after a scroll starts still include the previous step.
const settled = (frames: number[][] = []) => frames.slice(5)

function lateShare(frames: number[][] | undefined) {
  const mine = settled(frames)
  const gaps = mine.slice(1).map(([start], k) => start - mine[k][0])
  return gaps.length
    ? [(100 * gaps.filter((gap) => gap > 25).length) / gaps.length]
    : []
}

const some = (value: number | undefined) => (value === undefined ? [] : [value])

const metrics: Record<string, (entry: Entry) => number[]> = {
  "first mount ms": ({ loads }) =>
    (loads ?? [])
      .slice(0, 1)
      .map(({ sync, frame, late }) => sync + frame + late),
  "mount again ms": ({ loads = [] }) =>
    loads.slice(1).map(({ sync, frame, late }) => sync + frame + late),
  "edit ms": ({ edits = [] }) => edits.map(({ sync, frame }) => sync + frame),
  "scroll ms": ({ steady }) => settled(steady).map(([, work]) => work),
  "scroll late %": ({ steady }) => lateShare(steady),
  "jump ms": ({ jumps }) => settled(jumps).map(([, work]) => work),
  "jump late %": ({ jumps }) => lateShare(jumps),
  "memory MiB": ({ memory }) => some(memory),
  "memory, Find open MiB": ({ memoryFind }) => some(memoryFind),
  "first match ms": ({ first }) => some(first),
}

const groups = new Map<string, Entry[]>()
for (const entry of entries) {
  const { browser, build, app, cpu } = entry
  const name = `${browser} ${build} ${app} CPU ÷${cpu}`
  groups.set(name, [...(groups.get(name) ?? []), entry])
}

const short = (value: number) => value.toFixed(value < 10 ? 1 : 0)

for (const [name, group] of groups) {
  const sizes = [...new Set(group.map(({ rows }) => rows))].toSorted(
    (a, b) => a - b,
  )
  console.log(`\n## ${name}\n`)
  console.log(
    `| | ${sizes.join(" | ")} |\n| --- |${" --- |".repeat(sizes.length)}`,
  )
  for (const [metric, read] of Object.entries(metrics)) {
    const cells = sizes.map((rows) =>
      [1, 0]
        .map((side) => {
          const runs = group
            .filter((entry) => entry.rows === rows && entry.fl === side)
            .map(read)
            .filter((values) => values.length)
          if (!runs.length) return "–"
          const each = runs.map(median)
          return `${short(median(runs.flat()))} (${short(Math.min(...each))}–${short(Math.max(...each))}, ${runs.length})`
        })
        .join(" / "),
    )
    if (cells.some((cell) => /\d/.test(cell)))
      console.log(`| ${metric} | ${cells.join(" | ")} |`)
  }
}
