import { after, before, test } from "node:test"
import path from "node:path"
import { build, type Plugin } from "esbuild"
import { svelte } from "../../scripts/lists.ts"
import { serve } from "../../bench/lib.ts"
import { engines } from "./engines.ts"
import type { Case } from "../timing/page.tsx"

const root = path.resolve(import.meta.dirname, "../..")
const VARIANTS = ["main", "fix"] as const
const ROUNDS = Number(process.env.ROUNDS || 5)
const two = [0, 120]
const cases: Record<string, Case & { dpr?: number }> = {
  "2 cols varying 10k g1": { count: 10000, varying: true, columns: two, groupSize: 1 },
  "fixed 10k g1 zoom 1.1": { count: 10000, columns: two, groupSize: 1, zoom: "1.1" },
  "fixed 10k g1 zoomed back": { count: 10000, columns: two, groupSize: 1, zoom: "1.1", zoomBack: true },
  "fixed 10k g1 dpr 1.25": { count: 10000, columns: two, groupSize: 1, dpr: 1.25 },
  "1 col varying 500k": { count: 500000, varying: true },
  "control fixed 10k g1": { count: 10000, columns: two, groupSize: 1 },
  "control varying 100k": { count: 100000, varying: true, columns: two },
  "control 1 col varying 10k g1": { count: 10000, varying: true, groupSize: 1 },
}
let server: import("node:http").Server, base: string
before(async () => {
  for (const variant of VARIANTS) {
    const swap: Plugin = {
      name: "swap",
      setup(b) {
        b.onResolve({ filter: /\/text-layer(\.ts)?$/ }, () => ({
          path: path.join(root, "src/core", variant === "main" ? "text-layer.ts" : "text-layer-candidate.ts"),
        }))
      },
    }
    const common = {
      absWorkingDir: root, bundle: true, format: "esm" as const, target: "es2022", minify: true,
      outdir: "site/lib/timing-" + variant, jsx: "automatic" as const,
      define: { "process.env.NODE_ENV": '"production"', ngDevMode: "false" },
    }
    await build({ ...common, entryPoints: ["test/timing/page.tsx"], plugins: [swap, svelte] })
    await build({ ...common, entryPoints: ["test/timing/solid.ts"], plugins: [swap], alias: { "solid-js": "solid-js-1" } })
  }
  ;({ server, base } = await serve(root))
})
after(() => server?.close())
const median = (xs: number[]) => xs.toSorted((a, b) => a - b)[xs.length >> 1]
const show = (xs: number[]) => `${median(xs).toFixed(1)} [${Math.min(...xs).toFixed(1)}-${Math.max(...xs).toFixed(1)}]`

for (const [name, type] of engines)
  test(name + " timing", async (t) => {
    const browser = await type.launch()
    t.after(() => browser.close())
    console.log("RESULT browser", browser.version())
    async function run<T>(variant: string, c: Case & { dpr?: number }, fn: (page: import("playwright").Page, url: string) => Promise<T>) {
      const page = await browser.newPage({ viewport: { width: 800, height: 600 }, deviceScaleFactor: c.dpr })
      try {
        page.on("pageerror", (e) => console.log("RESULT pageerror", e.message))
        await page.goto(base + "test/timing/fixture.html")
        await page.evaluate((v) => import(`/site/lib/timing-${v}/solid.js`), variant)
        return await fn(page, `/site/lib/timing-${variant}/page.js`)
      } finally {
        await page.close()
      }
    }
    const order = (i: number) => (i % 2 ? VARIANTS : VARIANTS.toReversed())
    const geometry: Record<string, Case & { dpr?: number }> = {
      ...cases,
      "varying fraction .37": { count: 10000, varying: true, fraction: 0.37, columns: two, groupSize: 1 },
      "varying fraction .37 zoom 1.1": { count: 10000, varying: true, fraction: 0.37, columns: two, groupSize: 1, zoom: "1.1" },
      "varying fraction .37 g7 dpr 1.25": { count: 10000, varying: true, fraction: 0.37, columns: two, groupSize: 7, dpr: 1.25 },
    }
    for (const [label, c] of Object.entries(geometry)) {
      const out: string[] = []
      const shots: Record<string, string[]> = { main: [], fix: [] }
      for (const v of VARIANTS) {
        const d = await run(v, c, (page, url) => page.evaluate(async ({ url, c }) => (await import(url)).drift(c), { url, c }))
        out.push(`${v} max ${d.max.toFixed(3)} end ${d.end.toFixed(3)}`)
        await run(v, c, async (page, url) => {
          await page.evaluate(async ({ url, c }) => void (await (await import(url)).fill(c)), { url, c })
          for (const f of [0, 0.31, 0.77, 1]) {
            await page.evaluate((f) => {
              const s = document.getElementById("scroller")!
              s.scrollTop = Math.round((s.scrollHeight - s.clientHeight) * f)
            }, f)
            await page.waitForTimeout(120)
            shots[v].push((await page.screenshot()).toString("base64"))
          }
        })
      }
      const same = shots.main.map((s, i) => s === shots.fix[i])
      console.log(`RESULT geometry | ${label} | ${out.join(" | ")} | screenshots same ${same.join()}`)
    }
    for (const [label, c] of Object.entries(cases))
      for (const kind of ["react", "vue", "svelte", "angular", "core-host-first", "core", "solid"]) {
        if (label.startsWith("control") && kind !== "react" && kind !== "core-host-first") continue
        const got: Record<string, number[]> = { main: [], fix: [], mainT: [], fixT: [] }
        const pos: Record<string, string> = {}
        const rounds = label.startsWith("control") || kind === "core" || kind === "solid" ? 3 : ROUNDS
        for (let i = 0; i < rounds; i++)
          for (const v of order(i)) {
            const r = await run(v, c, (page, url) =>
              page.evaluate(async ({ url, kind, c }) => (await import(url)).timeUnmount(kind, c), { url, kind, c }))
            got[v].push(r.ms)
            got[v + "T"].push(r.total)
            pos[v] = r.position
          }
        console.log(`RESULT unmount | ${label} | ${kind} | main ${show(got.main)} ${pos.main} | fix ${show(got.fix)} ${pos.fix} | to next frame ${show(got.mainT)} | ${show(got.fixT)}`)
      }
    for (const [label, c] of Object.entries(cases)) {
      const got: Record<string, Record<string, number[]>> = { main: {}, fix: {} }
      for (let i = 0; i < 3; i++)
        for (const v of order(i)) {
          const r = await run(v, c, (page, url) => page.evaluate(async ({ url, c }) => (await import(url)).timeOps(c), { url, c }))
          for (const [k, ms] of Object.entries(r)) (got[v][k] ??= []).push(ms as number)
        }
      for (const k in got.main) console.log(`RESULT op | ${label} | ${k} | main ${show(got.main[k])} | fix ${show(got.fix[k])}`)
    }
  })
