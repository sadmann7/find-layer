// Logs that drop their oldest lines as new ones arrive, so the app's row count
// stays the same while the rows change.
import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { build, type BuildOptions } from "esbuild"
import { svelte, wrapPaths } from "../../scripts/lists.ts"
import { serve } from "../../bench/lib.ts"
import { engines } from "./engines.ts"
import { addLayerReaders } from "./layer-dom.ts"
import type {
  Edit,
  Line,
  ListProps,
  MountLog,
  Order,
} from "./rolling/shared.ts"

declare global {
  interface Window {
    textReads: number
    report(message: string): void
  }
}

const root = path.resolve(import.meta.dirname, "../..")
const out = path.join(root, "bench/tmp/rolling-test")
let server: import("node:http").Server, base: string

before(async () => {
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(
    path.join(out, "index.html"),
    `<!doctype html><meta charset="utf-8"><style>
body{margin:0;font:12px/1 monospace}
#host{position:relative;width:240px;height:200px;overflow:auto;overflow-anchor:none}
#track{position:relative}
.text{line-height:16px;box-sizing:border-box;overflow-wrap:break-word;white-space:pre-wrap}
:not(.fl-block)>.text{visibility:hidden}
</style><div id="host"></div>`,
  )
  const options: BuildOptions = {
    absWorkingDir: root,
    outdir: out,
    bundle: true,
    format: "esm",
    jsx: "automatic",
    plugins: [svelte],
    define: { "process.env.NODE_ENV": '"production"', ngDevMode: "false" },
    logLevel: "warning",
  }
  const entry = (name: string) => `test/unit/rolling/${name}`
  async function buildLogs(options: BuildOptions) {
    await build({
      ...options,
      entryPoints: ["react.tsx", "vue.ts", "svelte.ts", "angular.ts"].map(
        entry,
      ),
    })
    await build({ ...options, entryPoints: [entry("solid-virtua.ts")] })
    await build({
      ...options,
      entryPoints: [entry("solid-tanstack.ts")],
      alias: { "solid-js": "solid-js-1" },
    })
  }
  await buildLogs(options)
  await buildLogs({
    ...options,
    outdir: path.join(out, "wrap"),
    plugins: [svelte, wrapPaths],
  })
  ;({ server, base } = await serve(root))
})
after(() => server?.close())

interface Input {
  bundle: string
  kind: string
  mode: ListProps["mode"]
  /** Rows as tall as the virtualizer's estimate, so only a resize moves them. */
  isEstimated?: boolean
  isUntold?: boolean
}

async function exercise(input: Input) {
  const { bundle, kind, mode, isEstimated, isUntold } = input
  const { mountLog }: { mountLog: MountLog } = await import(`./${bundle}.js`)
  const host = document.getElementById("host")!
  let id = 0
  function makeLine(): Line {
    const isLong = !isEstimated && id % 3 === 1
    const [short, long] = mode === "wrap" && !isEstimated ? [16, 48] : [24, 40]
    const size = isLong && mode !== "fixed" ? long : short
    const text = `line ${id} ${isLong && mode === "wrap" ? "word ".repeat(12) + "end" : "end"}`
    return { id: id++, text, size }
  }
  const make = (n: number) => Array.from({ length: n }, makeLine)
  let lines = make(130)
  const log = await mountLog({ kind, mode, lines, host })
  const frame = () => new Promise(requestAnimationFrame)
  async function settle() {
    for (let i = 0; i < 2; i++) await frame()
  }
  for (let i = 0; i < 60 && !log.layer(); i++) await frame()
  await settle()

  const problems: string[] = []
  const scroller = host.querySelector<HTMLElement>("[role=list]") ?? host

  function topOf(layer: HTMLElement, line: Line) {
    const start = `line ${line.id} `
    for (const node of textNodesOf(layer)) {
      const { data } = node
      const at = data.startsWith(start) ? 0 : data.indexOf("\n" + start) + 1
      if (at === 0 && !data.startsWith(start)) continue
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + start.length - 1)
      return range.getBoundingClientRect()
    }
  }

  function inspect(name: string) {
    const problems: string[] = []
    const layer = log.layer()!
    if (layer.count !== lines.length)
      problems.push(`${name}: ${layer.count} rows instead of ${lines.length}`)
    const blocks =
      mode === "wrap"
        ? layer.element.querySelectorAll(".fl-row")
        : blocksOf(layer.element)
    const own = Array.from(blocks).flatMap((el) => el.textContent!.split("\n"))
    const at = lines.findIndex((line, i) => line.text !== own[i])
    if (at >= 0 || own.length !== lines.length)
      problems.push(`${name}: row ${at} is "${own[at]}" of ${own.length}`)
    const { top } = layer.element.getBoundingClientRect()
    const view = scroller.getBoundingClientRect()
    let start = 0
    for (const line of lines) {
      const drawn = host.querySelector(`[data-id="${line.id}"]`)
      const y = drawn?.getBoundingClientRect().top ?? top + start
      start += line.size
      if (kind !== "core" && !drawn) continue
      if (y < view.top || y + line.size > view.bottom + 1) continue
      const box = topOf(layer.element, line)
      if (!box || box.top < y - 1 || box.bottom > y + line.size + 1)
        problems.push(`${name}: ${line.text} is at ${box?.top}, not ${y}`)
    }
    const { scrollHeight } = scroller
    if (own.length && Math.abs(layer.element.offsetHeight - scrollHeight) > 1)
      problems.push(
        `${name}: ${layer.element.offsetHeight}px tall instead of ${scrollHeight}px`,
      )
    return problems
  }

  async function check(name: string) {
    // A virtualizer can grow the list as it measures the rows near the end.
    for (let i = 0; i < 3; i++) {
      await settle()
      scroller.scrollTop = scroller.scrollHeight
    }
    await settle()
    // WebKit can report a measured row's new height to the layer a frame later.
    for (let i = 0; i < 20 && inspect(name).length; i++) await frame()
    problems.push(...inspect(name))
    scroller.scrollTop = scroller.scrollHeight
    await settle()
    if (!lines.length) return
    const last = topOf(log.layer()!.element, lines.at(-1)!)
    if (
      !last?.height ||
      last.bottom > scroller.getBoundingClientRect().bottom + 1
    )
      problems.push(`${name}: the newest line isn't in view`)
  }

  function roll(drop: number, add: number, order: Order = "rows") {
    lines = [...lines.slice(drop), ...make(add)]
    log.change(lines, (layer) => layer.remove(0, drop), order)
  }

  function resize(sizes: Record<number, number>) {
    lines = lines.map((line) => ({
      ...line,
      size: line.size + (sizes[line.id] ?? 0),
    }))
    log.change(lines, () => {}, "rows")
  }

  await check("mount")
  if (isEstimated) {
    resize({ [lines.at(-6)!.id]: 8, [lines.at(-3)!.id]: -8 })
    await check("two rows resized to the same total")
    await log.destroy()
    return problems
  }
  if (isUntold) {
    const change = async (name: string, next: Line[]) => {
      lines = next
      log.change(lines, () => {}, "rows")
      await check(name)
    }
    const all = lines
    await change(
      "filter",
      all.filter(({ id }) => id % 7 === 2),
    )
    await change("clear the filter", all)
    await change("reverse", all.toReversed())
    await change("filter to rows at the end", lines.slice(-20))
    await change("filter to nothing", [])
    await change("clear the empty filter", all)
    await change("delete a row", all.toSpliced(60, 1))
    await change("insert rows", all.toSpliced(60, 0, ...make(3)))
    await change("move a row", all.toSpliced(60, 1).toSpliced(90, 0, all[60]))
    const edited = (line: Line) => ({ ...line, text: line.text + "ed" })
    await change("edit the last row", all.toSpliced(-1, 1, edited(all.at(-1)!)))
    await change("edit every row", all.map(edited))
    await change("edit the last row and append", [
      ...lines.toSpliced(-1, 1, edited(lines.at(-1)!)),
      ...make(2),
    ])
    await change("put the newest first", [...make(3), ...lines.slice(0, -3)])

    const layer = log.layer()!
    const index = lines.length - 4
    const range = layer.select(index, 0, 0, 4)!
    await settle()
    const node = range.startContainer
    for (const [name, next, row] of [
      ["roll", [...lines.slice(2), ...make(2)], index - 2],
      ["delete above", lines.toSpliced(5, 1), index - 1],
      ["load older", [...make(3), ...lines], index + 3],
      ["delete two", lines.toSpliced(60, 1).toSpliced(5, 1), index - 2],
      [
        "load older and edit the last",
        [...make(3), ...lines.toSpliced(-1, 1, edited(lines.at(-1)!))],
        index + 3,
      ],
    ] as const) {
      const before = lines
      await change(name, [...next])
      const selection = getSelection()!
      if (selection.toString() !== "line" || selection.anchorNode !== node)
        problems.push(`${name}: the match is "${selection}"`)
      if (layer.rowOfSelection() !== row)
        problems.push(`${name}: the match is in ${layer.rowOfSelection()}`)
      await change(`undo ${name}`, before)
    }
    await log.destroy()
    return problems
  }
  for (const order of ["rows", "layer", "effect"] as const) {
    // React can render the old rows again after an edit made before them, so
    // the docs ask for edits in a layout effect.
    if (bundle.endsWith("react") && order === "layer") continue
    for (let i = 0; i < 2; i++) {
      roll(1, 1, order)
      await check(`one line, ${order}`)
    }
    for (const [drop, add] of [
      [3, 3],
      [3, 1],
      [1, 3],
      [120, 120],
    ]) {
      roll(drop, add, order)
      await check(`${drop} dropped and ${add} added, ${order}`)
    }
    for (let i = 0; i < 40; i++) {
      roll(1, 1, order)
      if (i % 4 === 0) await new Promise((resolve) => setTimeout(resolve))
    }
    await check(`fast streaming, ${order}`)
  }

  if (kind === "tanstack" && mode !== "fixed") {
    const [upper, lower] = [lines.at(-6)!.id, lines.at(-3)!.id]
    resize({ [upper]: 8 })
    await check("a taller row")
    resize({ [upper]: -8, [lower]: 8 })
    await check("two rows resized to the same total")
  }

  if (mode !== "fixed") {
    const tall = mode === "wrap" ? 48 : 40
    const at = lines.findLastIndex(
      (line, i) => line.size === tall && i < lines.length - 2,
    )
    let line = makeLine()
    while (line.size !== tall) line = makeLine()
    lines = lines.with(at, line)
    log.change(
      lines,
      (layer) => {
        layer.remove(at)
        layer.insert(at)
      },
      "rows",
    )
    await check("a row swapped for one of the same height")
  }

  const edits: [string, Edit][] = [
    [
      "insert",
      (layer) => {
        layer.insert(0)
        if (!layer.element.offsetHeight)
          problems.push("an insert left the layer without a height")
      },
    ],
    [
      "insert, then remove",
      (layer) => {
        layer.insert(0)
        layer.remove(lines.length)
      },
    ],
    [
      "remove, then insert",
      (layer) => {
        layer.remove(lines.length - 1)
        layer.insert(0)
      },
    ],
  ]
  for (const [name, edit] of edits) {
    lines = [...make(1), ...lines.slice(0, -1)]
    log.change(lines, edit, "rows")
    await check(`a line at the top, ${name}`)
  }

  lines = [...lines.slice(1), ...make(1)]
  window.textReads = 0
  log.change(
    lines,
    (layer) => {
      layer.remove(0)
      layer.setCount(lines.length)
    },
    "rows",
  )
  await settle()
  if (window.textReads)
    problems.push("a line added with setCount read the whole list again")
  await check("the app calls setCount")

  const layer = log.layer()!
  const kept = lines[100]
  const index = lines.indexOf(kept)
  const range = layer.select(index, 0, 0, 4)!
  await settle()
  const node = range.startContainer
  for (let i = 0; i < 20; i++) {
    roll(1, 1)
    await frame()
  }
  await settle()
  const selection = getSelection()!
  if (selection.toString() !== "line" || selection.anchorNode !== node)
    problems.push(`the match is "${selection}"`)
  if (layer.rowOfSelection() !== index - 20)
    problems.push(`the match is in row ${layer.rowOfSelection()}`)
  await log.destroy()
  return problems
}

const virtualizers = ["core", "tanstack", "virtua"]
const cases: [string, string[]][] = [
  ["react", [...virtualizers, "react-window"]],
  ["vue", virtualizers],
  ["svelte", virtualizers],
  ["solid-tanstack", ["core", "tanstack"]],
  ["solid-virtua", ["core", "virtua"]],
  ["angular", virtualizers],
]

for (const [, engine] of engines)
  test(`${engine.name()} rolling logs`, { concurrency: 8 }, async (t) => {
    const browser = await engine.launch()
    t.after(() => browser.close())
    async function run(input: Input) {
      const page = await browser.newPage()
      await addLayerReaders(page)
      const errors: string[] = []
      // These virtualizers cause resize loops without a layer too.
      const loopsAlone =
        input.kind === "virtua" ||
        (input.mode === "wrap" && /vue|solid|angular/.test(input.bundle))
      await page.exposeFunction("report", (message: string) => {
        if (!loopsAlone || !message.startsWith("ResizeObserver loop"))
          errors.push(message)
      })
      // Playwright leaves out resize loops in Chromium and Firefox.
      await page.addInitScript(() =>
        addEventListener("error", ({ message }) => window.report(message)),
      )
      try {
        await page.goto(`${base}bench/tmp/rolling-test/index.html`)
        assert.deepEqual(await page.evaluate(exercise, input), [])
        assert.deepEqual(errors, [])
      } finally {
        await page.close()
      }
    }
    const inputs: Input[] = cases.flatMap(([bundle, kinds]) =>
      kinds.flatMap((kind) =>
        (["fixed", "varying", "wrap"] as const)
          .filter((mode) => kind !== "react-window" || mode !== "wrap")
          .map((mode) => ({ bundle, kind, mode })),
      ),
    )
    const estimated = inputs
      .filter(({ kind, mode }) => kind === "tanstack" && mode !== "fixed")
      .map((input) => ({ ...input, isEstimated: true }))
    const wrapped = inputs
      .filter(({ mode }) => mode === "wrap")
      .map((input) => ({ ...input, bundle: `wrap/${input.bundle}` }))
    const untold = inputs.map((input) => ({ ...input, isUntold: true }))
    await Promise.all(
      [...inputs, ...estimated, ...untold, ...wrapped].map((input) =>
        t.test(
          `${input.bundle} ${input.kind}, ${input.isEstimated ? "estimated " : ""}${input.mode} heights${input.isUntold ? ", without edits" : ""}`,
          () => run(input),
        ),
      ),
    )
  })
