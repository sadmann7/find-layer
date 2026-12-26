// Collects the harness results in results/find/ into test/page/recorded.json, so
// the public test page shows the automated runs next to the visitor's own.
// Usage: node bench/record-site.ts.
import fs from "node:fs"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..")
const dir = path.join(root, "results/find")
interface Verdict {
  verdict: string
  date: string
}
const byBrowser = new Map<
  string,
  { label: string; results: Record<string, Record<string, Verdict>> }
>()
for (const name of fs.readdirSync(dir).sort()) {
  const file = path.join(dir, name, "results.json")
  if (!fs.existsSync(file)) continue
  const r: {
    browser: string
    version: string
    extra: string
    list: string
    rows: number
    date: string
    scenarios: Record<string, { verdict: string }>
  } = JSON.parse(fs.readFileSync(file, "utf8"))
  if (r.extra || name.endsWith("-delay")) continue
  const label = `${r.browser === "chromium" ? "Chromium" : "Firefox"} ${r.version.split(".")[0]} (harness)`
  if (!byBrowser.has(label)) byBrowser.set(label, { label, results: {} })
  const key =
    !r.list || r.list === "own" ? String(r.rows) : `${r.rows}:${r.list}`
  const into = (byBrowser.get(label)!.results[key] ??= {})
  for (const [id, s] of Object.entries(r.scenarios))
    into[id] = { verdict: s.verdict, date: r.date }
}
const out = [...byBrowser.values()]
fs.writeFileSync(
  path.join(root, "test/page/recorded.json"),
  JSON.stringify(out, null, 1) + "\n",
)
console.log(
  "wrote test/page/recorded.json:",
  out.map((o) => `${o.label} ${Object.keys(o.results).join(", ")}`).join("; "),
)
