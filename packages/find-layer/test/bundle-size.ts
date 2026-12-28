import { appendFileSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { gzipSync } from "node:zlib"
import { buildSync } from "esbuild"

// A safety net with 3 to 4 kB of room, less for the small entries and more for
// app-text, which is still growing. A pull request's job summary shows changes.
const limits: Record<string, number> = {
  ".": 20000,
  "./wrap": 11000,
  "./search": 6500,
  "./search/worker": 2500,
  "./mouse-selection": 4500,
  "./app-text": 12000,
  "./tanstack-virtual": 20500,
  "./virtua": 20000,
  "./react-window": 20500,
  "./lit-virtualizer": 20000,
  "./react": 23000,
  "./vue": 22500,
  "./svelte": 22500,
  "./solid": 22500,
  "./angular": 22500,
  "./wrap/tanstack-virtual": 13500,
  "./wrap/virtua": 13500,
  "./wrap/react-window": 13500,
  "./wrap/lit-virtualizer": 13500,
  "./wrap/react": 17000,
  "./wrap/vue": 17000,
  "./wrap/svelte": 17000,
  "./wrap/solid": 17000,
  "./wrap/angular": 17000,
}

function measure(dir: string) {
  const pkg: { exports: Record<string, { default: string }> } = JSON.parse(
    readFileSync(join(dir, "package.json"), "utf8"),
  )
  const sizes = new Map<string, number>()
  for (const [path, entry] of Object.entries(pkg.exports)) {
    const { outputFiles } = buildSync({
      absWorkingDir: dir,
      entryPoints: [entry.default],
      bundle: true,
      platform: "browser",
      format: "esm",
      packages: "external",
      minify: true,
      write: false,
    })
    sizes.set(path, gzipSync(outputFiles[0].contents, { level: 9 }).length)
  }
  return sizes
}

const sizes = measure(join(import.meta.dirname, ".."))
const rows = []
for (const [path, size] of sizes) {
  const name = `find-layer${path.slice(1)}`
  const limit = limits[path]
  if (limit === undefined)
    throw new Error(`Missing bundle size limit for ${name}`)

  rows.push({
    import: name,
    "gzip (kB)": size / 1000,
    "limit (kB)": limit / 1000,
  })
  if (size > limit) {
    console.error(
      `${name} is ${size} bytes gzipped, over the ${limit} byte limit`,
    )
    process.exitCode = 1
  }
}
console.table(rows)

const baseDir = process.argv[2]
if (baseDir) {
  const baseSizes = measure(baseDir)
  const lines = [
    "### Bundle size, gzipped bytes",
    "",
    "| Import | Base | PR | Difference |",
    "| --- | ---: | ---: | ---: |",
  ]
  for (const path of new Set([...baseSizes.keys(), ...sizes.keys()])) {
    const base = baseSizes.get(path)
    const size = sizes.get(path)
    const difference = (size ?? 0) - (base ?? 0)
    lines.push(
      `| \`find-layer${path.slice(1)}\` | ${base ?? "none"} | ${size ?? "none"} | ${difference > 0 ? "+" : ""}${difference} |`,
    )
  }
  const summary = lines.join("\n") + "\n"
  console.log(summary)
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary)
}
