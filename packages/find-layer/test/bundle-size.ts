import { appendFileSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { gzipSync } from "node:zlib"
import { buildSync } from "esbuild"

interface Import {
  name: string
  code: string
  limit: number
  isAddOn?: boolean
}

const core = 'export { createTextLayer } from "find-layer"'
const list = 'export { useTanstackTextLayer } from "find-layer/react";'
const addOn = (path: string, limit: number): Import => ({
  name: `${path}, on top of the core`,
  code: `export * from "${path}"`,
  limit,
  isAddOn: true,
})

// CONTRIBUTING.md says when a limit can go up. Sizes are gzipped bytes.
const imports: Import[] = [
  { name: "Core", code: 'export * from "find-layer"', limit: 20400 },
  { name: "React list", code: list, limit: 23500 },
  {
    name: "React list with mouseSelection",
    code: `${list} export * from "find-layer/mouse-selection"`,
    limit: 26900,
  },
  {
    name: "React grid with appText",
    code: `${list} export * from "find-layer/app-text"`,
    limit: 32900,
  },
  {
    name: "React chat with wrapText",
    code: `${list} export * from "find-layer/wrap"`,
    limit: 32600,
  },
  addOn("find-layer/tanstack-virtual", 1200),
  addOn("find-layer/virtua", 700),
  addOn("find-layer/react-window", 900),
  addOn("find-layer/lit-virtualizer", 500),
  addOn("find-layer/react", 4500),
  addOn("find-layer/vue", 4000),
  addOn("find-layer/svelte", 3900),
  addOn("find-layer/solid", 4000),
  addOn("find-layer/angular", 4000),
  {
    name: "find-layer/search",
    code: 'export * from "find-layer/search"',
    limit: 6500,
  },
  {
    name: "find-layer/search/worker",
    code: 'import("find-layer/search/worker")',
    limit: 2500,
  },
]

const root = join(import.meta.dirname, "..")
const pkg: {
  exports: Record<string, unknown>
  peerDependencies: Record<string, string>
} = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))

for (const path of Object.keys(pkg.exports)) {
  const name = `find-layer${path.slice(1)}`
  if (!imports.some(({ code }) => code.includes(`"${name}"`)))
    throw new Error(`Missing bundle size limit for ${name}`)
}

function sizeOf(dir: string, code: string) {
  const { outputFiles } = buildSync({
    stdin: { contents: code, resolveDir: dir },
    bundle: true,
    platform: "browser",
    format: "esm",
    external: Object.keys(pkg.peerDependencies),
    minify: true,
    write: false,
  })
  return gzipSync(outputFiles[0].contents, { level: 9 }).length
}

const measure = (dir: string, { code, isAddOn }: Import) =>
  sizeOf(dir, code) - (isAddOn ? sizeOf(dir, core) : 0)

const sizes = imports.map((entry) => measure(root, entry))
console.table(
  imports.map(({ name, limit }, i) => ({
    import: name,
    "gzip (kB)": sizes[i] / 1000,
    "limit (kB)": limit / 1000,
  })),
)
for (const [i, { name, limit }] of imports.entries()) {
  if (sizes[i] <= limit) continue
  console.error(`${name} is ${sizes[i]} bytes, over the ${limit} byte limit`)
  process.exitCode = 1
}

const baseDir = process.argv[2]
if (baseDir) {
  // The base can lack an entry that this branch adds.
  const baseSizes = imports.map((entry) => {
    try {
      return measure(baseDir, entry)
    } catch {
      return undefined
    }
  })
  const lines = [
    "### Bundle size, gzipped bytes",
    "",
    "| Import | Base | PR | Difference | Limit |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...imports.map(({ name, limit }, i) => {
      const base = baseSizes[i]
      const difference = sizes[i] - (base ?? 0)
      return `| ${name} | ${base ?? "none"} | ${sizes[i]} | ${difference > 0 ? "+" : ""}${difference} | ${limit} |`
    }),
  ]
  const summary = lines.join("\n") + "\n"
  console.log(summary)
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
}
