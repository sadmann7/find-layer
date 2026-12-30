// After pnpm build, run from packages/find-layer with a fresh output file.
// xvfb-run -a -s "-screen 0 1400x1000x24" node bench/stream.ts chromium results/run.jsonl 1000 markdown 3
// Repeat with firefox, plain, pieces and counts 100 and 10000. Pieces is plain
// text drawn in inline blocks of 2,000 characters or more. Set FIND to closed,
// pastmarker or replymarker to run one state. CAPTURE names an existing directory.
// CPU=6 slows Chromium 6 times. RATE=80 schedules STEPS=40 four-character chunks per length. BATCH=1
// commits pending chunks once per animation frame. Samples are milliseconds
// for app rendering, layer.update, measurement through layout and their total.
// Take the median of each arm’s per-run p50s or p95s before subtracting off from on.
// Before and after are largest content process RSS in MiB for the whole trial.
// Frames are [interval in ms, scrolled]. Use a 60 Hz display for dropped frames.
// The view stays near the reply's start. The previous message is also visible.
import { PNG } from "pngjs"
import { appendFileSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname } from "node:path"
import { loadavg } from "node:os"
import { capture, launch, rssOfTree, serve, sleep, x } from "./lib.ts"

declare global {
  interface Window {
    stream(
      steps: number,
      rate: number,
      batch: boolean,
    ): Promise<
      {
        length: number
        ms: number
        drift: number
        samples: [number, number, number, number][]
        frames: [number, boolean][]
      }[]
    >
  }
}

const [name, out, count, format, rounds = "1"] = process.argv.slice(2)
const {
  FIND,
  CAPTURE,
  STEPS = "40",
  RATE = "80",
  BATCH,
  CPU = "1",
} = process.env
const queries = ["closed", "pastmarker", "replymarker"]
if (
  !["chromium", "firefox"].includes(name) ||
  !out ||
  !["plain", "pieces", "markdown"].includes(format) ||
  ![count, rounds, STEPS, RATE].every(
    (v) => Number.isSafeInteger(+v) && +v > 0,
  ) ||
  +count < 12 ||
  +STEPS > 496 ||
  (FIND && !queries.includes(FIND))
)
  throw new Error(
    "Expected browser, output path, count ≥ 12, format and optional rounds. Use 1–496 steps per length.",
  )
mkdirSync(dirname(out), { recursive: true })
const { server, base } = await serve()
const states = FIND ? [FIND] : queries
const marked = fileURLToPath(import.meta.resolve("marked"))

function memory() {
  return Math.round(
    Math.max(
      0,
      ...rssOfTree(process.pid)
        .filter(
          (p) =>
            /--type=renderer|-isForBrowser|tab/.test(p.cmd) &&
            !/extension/.test(p.cmd),
        )
        .map((p) => p.rssKB),
    ) / 1024,
  )
}

function highlighted(file: string) {
  const { data } = PNG.sync.read(readFileSync(capture(file)))
  let pixels = 0
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2]
    if (
      name === "chromium"
        ? r > 235 && g < 40 && b > 235
        : g > 190 && g - r > 70 && g - b > 50 && r < 140
    )
      pixels++
  }
  return pixels > 100
}

async function trial(round: number, find: string, layer: boolean) {
  const { browser, page, version } = await launch(name)
  try {
    if (+CPU > 1) {
      const cdp = await page.context().newCDPSession(page)
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: +CPU })
    }
    let failure: Error | undefined
    page.on("pageerror", (e) => {
      failure = e
    })
    await page.route("**/marked.js", (route) =>
      route.fulfill({ path: marked, contentType: "text/javascript" }),
    )
    await page.route("**/stream.html?*", async (route) => {
      const response = await route.fetch()
      await route.fulfill({
        response,
        headers: {
          ...response.headers(),
          "Cross-Origin-Opener-Policy": "same-origin",
          "Cross-Origin-Embedder-Policy": "require-corp",
        },
      })
    })
    await page.goto(
      `${base}stream.html?count=${count}&${format}${layer ? "&layer" : ""}`,
    )
    await page.waitForFunction(() => typeof window.stream === "function")
    await sleep(200)
    if (find !== "closed") {
      x("key:ctrl+f", "sleep:180", "key:ctrl+a", `type:${find}`, "sleep:550")
      const file = out + "." + process.pid + ".png"
      try {
        const deadline = Date.now() + 15000
        while (!highlighted(file)) {
          if (Date.now() > deadline)
            throw new Error("Missing native highlight for " + find)
          await sleep(250)
        }
      } finally {
        rmSync(file, { force: true })
      }
      // Find can keep counting after painting the active match.
      await page.evaluate(async () => {
        let quiet = 0
        const deadline = performance.now() + 15000
        while (quiet < 6) {
          const start = performance.now()
          await new Promise((resolve) => setTimeout(resolve, 100))
          quiet = performance.now() - start < 115 ? quiet + 1 : 0
          if (performance.now() > deadline)
            throw new Error("Find did not settle")
        }
      })
    }
    const prefix = `${CAPTURE}/${name}-${count}-${format}-${find}-${layer}-${round}`
    if (CAPTURE) capture(prefix + "-before.png")
    const before = memory()
    const load = loadavg()[0]
    const results = await page.evaluate(
      ({ steps, rate, batch }) => window.stream(steps, rate, batch),
      { steps: +STEPS, rate: +RATE, batch: BATCH === "1" },
    )
    await sleep(250)
    if (failure) throw failure
    const after = memory()
    if (CAPTURE) capture(prefix + "-after.png")
    for (const result of results) {
      const { frames, samples } = result
      const long = frames.filter(([ms]) => ms > 50).length
      const dropped = frames.reduce(
        (sum, [ms, scroll]) =>
          sum + (scroll ? Math.max(0, Math.round(ms * 0.06) - 1) : 0),
        0,
      )
      const times = samples.map((s) => s[3]).sort((a, b) => a - b)
      const data = {
        name,
        version,
        count,
        format,
        find,
        layer,
        round,
        load,
        cpu: +CPU,
        before,
        after,
        steps: +STEPS,
        rate: +RATE,
        batch: BATCH === "1",
        long,
        dropped,
        p50:
          (times[Math.floor((times.length - 1) / 2)] +
            times[Math.floor(times.length / 2)]) /
          2,
        p95: times[Math.ceil(times.length * 0.95) - 1],
        ...result,
      }
      appendFileSync(out, JSON.stringify(data) + "\n")
      console.log(
        name,
        count,
        format,
        find,
        layer,
        round,
        result.length,
        data.p50.toFixed(2),
        data.p95.toFixed(2),
        long,
        dropped,
        result.drift,
        after,
      )
    }
  } finally {
    await browser.close()
  }
}

try {
  for (let round = 1; round <= +rounds; round++)
    for (const find of states)
      for (const layer of round % 2 ? [false, true] : [true, false])
        await trial(round, find, layer)
} finally {
  server.close()
}
