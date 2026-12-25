import { gzipSync } from "node:zlib"
import { buildSync } from "esbuild"
import pkg from "../package.json" with { type: "json" }

const limits: Record<string, number> = {
  ".": 14230,
  "./wrap": 8750,
  "./search": 6000,
  "./search/worker": 2000,
  "./mouse-selection": 3580,
  "./app-text": 6580,
  "./tanstack-virtual": 14810,
  "./virtua": 14390,
  "./react-window": 14580,
  "./lit-virtualizer": 14310,
  "./react": 16320,
  "./vue": 15800,
  "./svelte": 15740,
  "./solid": 15800,
  "./angular": 15880,
}

const rows = []
for (const [path, entry] of Object.entries(pkg.exports)) {
  const name = pkg.name + path.slice(1)
  const limit = limits[path]
  if (limit === undefined)
    throw new Error(`Missing bundle size limit for ${name}`)

  const { outputFiles } = buildSync({
    entryPoints: [entry.default],
    bundle: true,
    platform: "browser",
    format: "esm",
    packages: "external",
    minify: true,
    write: false,
  })
  const size = gzipSync(outputFiles[0].contents, { level: 9 }).length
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
