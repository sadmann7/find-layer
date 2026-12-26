import { gzipSync } from "node:zlib"
import { buildSync } from "esbuild"
import pkg from "../package.json" with { type: "json" }

const limits: Record<string, number> = {
  ".": 16460,
  "./wrap": 8970,
  "./search": 6000,
  "./search/worker": 2000,
  "./mouse-selection": 3240,
  "./app-text": 5350,
  "./tanstack-virtual": 17040,
  "./virtua": 16620,
  "./react-window": 16810,
  "./lit-virtualizer": 16550,
  "./react": 19430,
  "./vue": 19030,
  "./svelte": 18990,
  "./solid": 19030,
  "./angular": 19120,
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
