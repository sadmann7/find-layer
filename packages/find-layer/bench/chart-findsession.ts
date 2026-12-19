// Draws the jump times from ../results/bench/findsession/ as a range chart:
// no search against the find bar open on `tyrell`, per page and browser.
//
// Usage: node chart-findsession.ts.
// Writes jumps-chart.html and jumps-chart.png next to the JSON files.
import { chromium } from "playwright"
import fs from "node:fs"
import path from "node:path"

const here = import.meta.dirname
const dir = path.resolve(here, "../results/bench/findsession")
const designs = [
  ["plain", "Plain list, no find"],
  ["layer-lazy", "find-layer (default)"],
  ["layer-all", "find-layer, split all"],
  ["layer-never", "find-layer, never merge"],
  ["layer-eager", "find-layer, eager merge"],
  ["grid-onhide", "Research grid"],
  ["ui-sdk", "UI SDK findable"],
]
const browsers = [
  ["chromium", "Chrome 160"],
  ["firefox", "Firefox 162"],
]
const range = (runs: { label: string; jumps: number[] }[], label: string) => {
  const run = runs.find((r) => r.label === label)!
  return [Math.min(...run.jumps), Math.max(...run.jumps)]
}
const facets = browsers.map(([b, name]) => ({
  name,
  rows: designs.map(([file, label]) => {
    const { runs } = JSON.parse(
      fs.readFileSync(path.join(dir, `${b}-${file}.json`), "utf8"),
    )
    return {
      label,
      idle: range(runs, "no search"),
      busy: range(runs, "bar open on tyrell"),
    }
  }),
}))

const W = 920
const left = 210
const right = 104
const plotW = W - left - right
const rowH = 30
const facetH = 34 + designs.length * rowH
const top = 112
const H = top + facets.length * facetH + 56
const lo = 10
const hi = 100000
const x = (ms: number) =>
  left +
  ((Math.log10(ms) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) *
    plotW
const fmt = (ms: number) =>
  ms < 1000
    ? `${Math.round(ms)}`
    : ms < 10000
      ? (ms / 1000).toFixed(1)
      : `${Math.round(ms / 1000)}`
const fmtRange = ([a, b]: number[]) => {
  const unit = (v: number) => (v < 1000 ? "ms" : "s")
  return unit(a) === unit(b)
    ? `${fmt(a)}–${fmt(b)} ${unit(b)}`
    : `${fmt(a)} ms–${fmt(b)} s`
}
const ticks = [10, 100, 1000, 10000, 100000]
const tickLabel = (t: number) => (t < 1000 ? `${t} ms` : `${t / 1000} s`)
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;")

let svg = ""
for (const t of ticks) {
  svg += `<line x1="${x(t)}" x2="${x(t)}" y1="${top - 8}" y2="${H - 48}" class="grid"/>`
  svg += `<text x="${x(t)}" y="${H - 30}" class="tick" text-anchor="middle">${tickLabel(t)}</text>`
}
svg += `<line x1="${x(100)}" x2="${x(100)}" y1="${top - 8}" y2="${H - 48}" class="ref"/>`
svg += `<text x="${x(100) + 6}" y="${top - 12}" class="note">Feels instant, 100 ms</text>`
const bar = (r: number[], cls: string, y: number, title: string) => {
  const x0 = x(r[0]) - 4
  const w = Math.max(8, x(r[1]) - x(r[0]) + 8)
  return `<rect x="${x0}" y="${y - 4}" width="${w}" height="8" rx="4" class="${cls}"><title>${esc(title)}</title></rect>`
}
facets.forEach((f, i) => {
  const fy = top + i * facetH
  svg += `<text x="16" y="${fy + 14}" class="facet">${f.name}</text>`
  f.rows.forEach((row, j) => {
    const y = fy + 34 + j * rowH + rowH / 2 - 6
    svg += `<text x="16" y="${y + 4}" class="row">${esc(row.label)}</text>`
    svg += bar(
      row.idle,
      "idle",
      y - 5,
      `${f.name}, ${row.label}, no search: ${fmtRange(row.idle)}`,
    )
    svg += bar(
      row.busy,
      "busy",
      y + 5,
      `${f.name}, ${row.label}, find bar open on tyrell: ${fmtRange(row.busy)}`,
    )
    const label = fmtRange(row.busy)
    const lx = Math.max(x(row.busy[1]), x(row.idle[1])) + 10
    svg += `<rect x="${lx - 3}" y="${y - 3}" width="${label.length * 7 + 6}" height="16" class="halo"/>`
    svg += `<text x="${lx}" y="${y + 9}" class="value">${label}</text>`
  })
})

const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Jump times with 12,500 matches in the find bar</title>
<style>
  .viz-root { --surface-1: #ffffff; --text-primary: #191919; --text-secondary: #666666; --grid: #e7e7e7; --accent: #257de0; --muted: #8c8c8c; }
  body { margin: 0; background: var(--surface-1); font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  #chart { width: ${W}px; background: var(--surface-1); }
  h1 { margin: 0; padding: 20px 16px 4px; font-size: 18px; font-weight: 600; color: var(--text-primary); }
  p { margin: 0; padding: 0 16px; font-size: 13px; color: var(--text-secondary); }
  .legend { display: flex; gap: 20px; padding: 10px 16px 0; font-size: 13px; color: var(--text-primary); }
  .legend span { display: inline-flex; align-items: center; gap: 6px; }
  .legend i { width: 16px; height: 8px; border-radius: 4px; display: inline-block; }
  svg { display: block; }
  .grid { stroke: var(--grid); stroke-width: 1; }
  .ref { stroke: var(--text-secondary); stroke-width: 1.5; stroke-dasharray: 6 4; }
  .idle { fill: var(--muted); }
  .busy { fill: var(--accent); }
  .tick, .note, .value { font-size: 12px; fill: var(--text-secondary); font-variant-numeric: tabular-nums; }
  .halo { fill: var(--surface-1); }
  .row { font-size: 13px; fill: var(--text-primary); }
  .facet { font-size: 14px; font-weight: 600; fill: var(--text-primary); }
</style></head>
<body class="viz-root"><div id="chart">
<h1>With 12,500 matches in the find bar, find-layer by default jumps in 68–116 ms; UI SDK takes 7.9–51 s</h1>
<p>Time to jump the list and draw two frames; each bar spans five jumps. 100,000 rows, log scale.</p>
<div class="legend"><span><i style="background: var(--muted)"></i>No search</span><span><i style="background: var(--accent)"></i>Find bar open on "tyrell" (12,500 matches)</span></div>
<svg width="${W}" height="${H - top + 40}" viewBox="0 ${top - 40} ${W} ${H - top + 40}" role="img" aria-label="Jump times per design, with and without a 12,500-match query in the find bar">${svg}</svg>
<p style="padding-bottom: 14px">Chromium 160 and Firefox 162 on a shared Linux box, query typed into the real find bar, measured 10 s later. Each phase jumps 2% further down, so no run reuses an earlier one's work. Data: results/bench/findsession/*.json.</p>
</div></body></html>`

fs.writeFileSync(path.join(dir, "jumps-chart.html"), html)
const browser = await chromium.launch()
const page = await browser.newPage({
  viewport: { width: W, height: 800 },
  deviceScaleFactor: 2,
})
await page.setContent(html)
await page
  .locator("#chart")
  .screenshot({ path: path.join(dir, "jumps-chart.png") })
await browser.close()
console.log("wrote", path.join(dir, "jumps-chart.png"))
