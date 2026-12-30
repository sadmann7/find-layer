import { createHash } from "node:crypto"
import { appendFileSync, mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { launch, rssOfTree, serve, sleep, x } from "./lib.ts"

const [output = "results/scale.jsonl", rounds = "4"] = process.argv.slice(2)
mkdirSync(dirname(output), { recursive: true })
const notesOnly = !!process.env.NOTES_ONLY
function bundle(dir: string) {
  const file = join(import.meta.dirname, "fixtures", dir, "find-layer.js")
  const body = readFileSync(file)
  return { body, sha256: createHash("sha256").update(body).digest("hex") }
}
const after = bundle("lib")
const candidateOnly = !!process.env.CANDIDATE_ONLY
const before = notesOnly || candidateOnly ? after : bundle("lib-base")
if (!notesOnly && !candidateOnly && before.sha256 === after.sha256)
  throw new Error("Both layer builds are identical")
const { server, base } = await serve()
process.env.XK_DELAY_MS = "0"

function memory() {
  const processes = rssOfTree(process.pid).slice(1)
  return {
    contentMiB: Math.round(
      Math.max(
        0,
        ...processes
          .filter(
            (p) =>
              /--type=renderer|-isForBrowser|tab/.test(p.cmd) &&
              !/extension/.test(p.cmd),
          )
          .map((p) => p.rssKB),
      ) / 1024,
    ),
    largestMiB: Math.round(Math.max(...processes.map((p) => p.rssKB)) / 1024),
    totalMiB: Math.round(processes.reduce((s, p) => s + p.rssKB, 0) / 1024),
  }
}

async function trial(
  name: string,
  rows: number,
  variable: boolean,
  baseline: boolean,
) {
  const { browser, page, version } = await launch(name)
  try {
    const lib = baseline ? before : after
    let loaded = false
    await page.route("**/lib/find-layer.js", (route) => {
      loaded = true
      return route.fulfill({ body: lib.body, contentType: "text/javascript" })
    })
    const url = new URL("layer.html", base)
    url.searchParams.set("n", String(rows))
    url.searchParams.set("row", "16")
    if (variable) url.searchParams.set("variable", "1")
    if (process.env.ARIA_HIDDEN) url.searchParams.set("ariahidden", "1")
    if (!baseline && notesOnly) {
      url.searchParams.set("searchable", "0,0,1")
    }
    await page.goto(url.href)
    if (!loaded) throw new Error("Fixture did not request the layer bundle")
    await page.waitForFunction(() => document.documentElement.dataset.ready)
    await sleep(300)
    const layer = await page.evaluate(() => ({
      ...window.__page.timings,
      ...window.__page.layer!.stats(),
    }))
    const ready = memory()
    await page.evaluate(() => {
      const el = document.getElementById("scroller")!
      el.scrollTop = el.scrollHeight / 2
    })
    await sleep(150)
    const scroll = await page.evaluate(() => window.__probe.scrollTest())
    await page.evaluate(() => {
      document.getElementById("scroller")!.scrollTop = 0
      window.__probe.clear()
    })
    x(
      "move:300,420",
      "key:ctrl+f",
      "sleep:300",
      "key:ctrl+a",
      "key:BackSpace",
      "sleep:200",
    )
    async function match(action: string, index: number) {
      await page.evaluate((i) => {
        const scroller = document.getElementById("scroller")!
        function frame() {
          const row = window.__page.rowEl?.(i)?.getBoundingClientRect()
          const box = scroller.getBoundingClientRect()
          if (row && row.top >= box.top && row.bottom <= box.bottom) {
            window.__probe.push("visible", { row: i })
          } else requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      }, index)
      // xkeys pauses 20 ms between the final key and the stamp.
      const at = Number(x(action, "stamp")) - 20
      const group = Math.floor(index / 100) * 100
      const visible = await page.waitForFunction(
        (i) =>
          window.__probe.log.find((e) => e.kind === "visible" && e.row === i),
        index,
        { timeout: 90000 },
      )
      const reveal = await page.evaluate(
        (first) =>
          window.__probe.log.find(
            (e) => e.kind === "beforematch" && e.row === first,
          ),
        group,
      )
      if (!reveal) throw new Error("The target did not fire beforematch")
      return {
        native: reveal.wall - at,
        frame: (await visible.jsonValue())!.wall - at,
      }
    }
    const first = await match("type:mangotrio", Math.floor(rows * 0.305))
    await sleep(450)
    const next = await match("key:Return", Math.floor(rows * 0.61))
    await sleep(150)
    const searching = memory()
    x("key:Escape", "sleep:150")
    const edits = await page.evaluate(() => {
      const { layer, rows, resizeTrack } = window.__page
      if (!layer || !rows || !resizeTrack)
        throw new Error("Missing scale fixture")
      const index = Math.floor(rows.length * 0.9) + 50
      const clock = performance
      const time = (fn: () => void) => {
        const t = clock.now()
        fn()
        layer.sync()
        return clock.now() - t
      }
      const edit =
        time(() => {
          for (let j = 0; j < 500; j++) {
            rows[index].note = "changed " + j
            layer.update(index)
          }
        }) / 500
      const fresh = Array.from({ length: 1000 }, (_, i) => ({
        id: "NEW" + i,
        customer: "Fresh",
        note: "word",
      }))
      rows.pop()
      resizeTrack()
      layer.remove(rows.length)
      rows.push(...fresh)
      resizeTrack()
      const append = time(() => layer.insert(rows.length - 1000, 1000))
      rows.length -= 1000
      resizeTrack()
      const drop = time(() => layer.remove(rows.length, 1000))
      rows.splice(index, 0, ...fresh)
      resizeTrack()
      const insert = time(() => layer.insert(index, 1000))
      return { edit, append, drop, insert }
    })
    return {
      version,
      sha256: lib.sha256,
      url: url.search,
      ...layer,
      ready,
      scroll,
      first: first.native,
      firstFrame: first.frame,
      next: next.native,
      nextFrame: next.frame,
      searching,
      ...edits,
    }
  } finally {
    await browser.close()
  }
}

try {
  for (let round = 1; round <= Number(rounds); round++) {
    for (const rows of (process.env.ROWS ?? "10000,100000,1000000")
      .split(",")
      .map(Number)) {
      for (const name of (process.env.BROWSERS ?? "chromium,firefox").split(
        ",",
      )) {
        for (const variable of process.env.FIXED_ONLY
          ? [false]
          : [false, true]) {
          for (const baseline of candidateOnly
            ? [false]
            : round % 2
              ? [true, false]
              : [false, true]) {
            const sample = await trial(name, rows, variable, baseline)
            const result = { round, name, rows, variable, baseline, ...sample }
            appendFileSync(output, JSON.stringify(result) + "\n")
            console.log(
              name,
              rows,
              variable,
              baseline,
              sample.first,
              sample.firstFrame,
            )
          }
        }
      }
    }
  }
} finally {
  server.close()
}
