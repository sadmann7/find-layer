// Medians per phase across the rounds bench/ab.sh wrote.
import fs from "node:fs"
const dir = process.argv[2]
interface Metrics {
  j: number[]
  p: number[]
}
const groups = new Map<string, Record<string, Metrics>>()
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
  const [b, size, v] = f.split("-")
  const d = JSON.parse(fs.readFileSync(`${dir}/${f}`, "utf8"))
  for (const r of d.runs) {
    const key = `${b} ${size} | ${r.label}`
    const g: Record<string, Metrics> = groups.get(key) || {
      base: { j: [], p: [] },
      new: { j: [], p: [] },
    }
    g[v].j.push(...r.jumps)
    g[v].p.push(r.scroll.p95)
    groups.set(key, g)
  }
}
const med = (a: number[]) =>
  a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : NaN
console.log(
  "| Browser, rows, phase | jump median base | new | scroll p95 median base | new | rounds |\n|---|---|---|---|---|---|",
)
for (const [k, g] of [...groups].sort())
  console.log(
    `| ${k} | ${med(g.base.j)} | ${med(g.new.j)} | ${med(g.base.p)} | ${med(g.new.p)} | ${g.base.p.length}/${g.new.p.length} |`,
  )
