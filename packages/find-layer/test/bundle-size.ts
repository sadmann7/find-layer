import { gzipSync } from "node:zlib"
import { buildSync } from "esbuild"
import pkg from "../package.json" with { type: "json" }

const limits: Record<string, number> = {
  ".": 16300,
  "./wrap": 8750,
  "./search": 6000,
  "./search/worker": 2000,
  "./mouse-selection": 3240,
  "./app-text": 5350,
  "./tanstack-virtual": 16870,
  "./virtua": 16460,
  "./react-window": 16650,
  "./lit-virtualizer": 16380,
  "./react": 18360,
  "./vue": 17850,
  "./svelte": 17790,
  "./solid": 17850,
  "./angular": 17930,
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
