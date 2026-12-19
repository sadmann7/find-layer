// How long the real find bar takes on a big page: time from the last typed
// key to the first beforematch (the jump), to the count settling (read off
// screen captures of the find bar), and how long the main thread was blocked.
//
// Usage: DISPLAY=:87 node latency.ts <chromium|firefox> <out-dir> <query> <label=page?params>...
import { serve, launch, x, capture, sleep } from "./lib.ts"
import { execFileSync } from "node:child_process"
import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"

const [browserName, outDir, query, ...cases] = process.argv.slice(2)
fs.mkdirSync(outDir, { recursive: true })
const ffmpeg = process.env.FFMPEG || "ffmpeg"
// The count only, so the blinking caret in the find field doesn't count as a change.
const countCrop = browserName === "firefox" ? "330:30:790:864" : "80:30:1140:92"
const { server, base } = await serve()
interface Latency {
  label: string
  url: string
  loadMs: number
  timings: Record<string, number>
  firstBeforematchMs: number | null
  beforematchCount: number
  countChanges: { at: number; file: string }[]
  countSettledMs: number | null
  countShown: boolean
  longTasks: { count: number; totalMs: number; maxMs: number }
}
const results: {
  browser: string
  query: string
  version?: string
  cases: Latency[]
} = { browser: browserName, query, cases: [] }

// A fresh browser per case, so no find state, cache or memory carries over.
for (const c of cases) {
  const { browser, page, version } = await launch(browserName)
  results.version = version
  const [label, url] =
    c.split("=", 2).length === 2
      ? [c.slice(0, c.indexOf("=")), c.slice(c.indexOf("=") + 1)]
      : [c, c]
  const t0 = Date.now()
  await page.goto(base + url)
  await page.waitForSelector('html[data-ready="1"]', { timeout: 600000 })
  const loadMs = Date.now() - t0
  const timings = await page.evaluate(() => window.__page.timings)
  await sleep(1500)
  x("move:300,420")
  const before = await page.evaluate(() => ({
    log: window.__probe.log.length,
    lt: window.__probe.longTasks.length,
  }))
  // Open the bar and empty it, then type; the clock starts at the last key.
  x("key:ctrl+f", "sleep:400", "key:ctrl+a", "key:BackSpace", "sleep:600")
  const typedAt = Number(x("type:" + query, "stamp"))
  const seen = []
  let last = ""
  let lastChange = 0
  const start = Date.now()
  let i = 0
  let inked = false
  while (Date.now() - start < +(process.env.LAT_MAX_MS || 90000)) {
    const full = path.join(outDir, `tmp-${browserName}.png`)
    capture(full)
    const crop = path.join(
      outDir,
      `${browserName}-${label}-count-${String(i).padStart(3, "0")}.png`,
    )
    execFileSync(ffmpeg, [
      "-loglevel",
      "error",
      "-y",
      "-i",
      full,
      "-vf",
      `crop=${countCrop}`,
      crop,
    ])
    const hash = crypto
      .createHash("sha1")
      .update(fs.readFileSync(crop))
      .digest("hex")
    const at = Date.now() - typedAt
    if (!inked) inked = hasInk(crop)
    if (hash !== last) {
      seen.push({ at, file: path.basename(crop) })
      last = hash
      lastChange = Date.now()
      i++
    } else {
      fs.unlinkSync(crop)
    }
    // A blank count area means the renderer hasn't answered yet, not a settled count.
    if (inked && Date.now() - lastChange > +(process.env.LAT_STABLE_MS || 6000))
      break
    await sleep(150)
  }
  fs.copyFileSync(
    path.join(outDir, `tmp-${browserName}.png`),
    path.join(outDir, `${browserName}-${label}-final.png`),
  )
  const after = await page.evaluate(
    (b) => ({
      log: window.__probe.log.slice(b.log),
      lt: window.__probe.longTasks.slice(b.lt),
    }),
    before,
  )
  const firstMatch = after.log.find((e) => e.kind === "beforematch")
  const blocked = after.lt.filter((t) => t.wall >= typedAt - 2000)
  const entry = {
    label,
    url,
    loadMs,
    timings,
    firstBeforematchMs: firstMatch ? firstMatch.wall - typedAt : null,
    beforematchCount: after.log.filter((e) => e.kind === "beforematch").length,
    countChanges: seen,
    countSettledMs: inked && seen.length ? seen[seen.length - 1].at : null,
    countShown: inked,
    longTasks: {
      count: blocked.length,
      totalMs: blocked.reduce((a, t) => a + t.ms, 0),
      maxMs: Math.max(0, ...blocked.map((t) => t.ms)),
    },
  }
  results.cases.push(entry)
  console.log(
    JSON.stringify({
      label,
      loadMs,
      timings,
      firstBeforematchMs: entry.firstBeforematchMs,
      countSettledMs: entry.countSettledMs,
      changes: seen.length,
      longTasks: entry.longTasks,
    }),
  )
  x("key:Escape", "sleep:300")
  await browser.close()
}
function hasInk(file: string) {
  const raw = execFileSync(ffmpeg, [
    "-loglevel",
    "error",
    "-i",
    file,
    "-f",
    "rawvideo",
    "-pix_fmt",
    "gray",
    "-",
  ])
  let dark = 0
  for (const v of raw) if (v < 128) dark++
  return dark > 10
}
fs.rmSync(path.join(outDir, `tmp-${browserName}.png`), { force: true })
// Merge with earlier runs into the same file, newest result per label.
const file = path.join(outDir, `${browserName}-${query}-latency.json`)
if (fs.existsSync(file)) {
  const old: typeof results = JSON.parse(fs.readFileSync(file, "utf8"))
  const fresh = new Set(results.cases.map((c) => c.label))
  results.cases = [
    ...old.cases.filter((c) => !fresh.has(c.label)),
    ...results.cases,
  ]
}
fs.writeFileSync(file, JSON.stringify(results, null, 2))
server.close()
