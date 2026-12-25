import { gzipSync } from "node:zlib"
import { buildSync } from "esbuild"
import pkg from "../package.json" with { type: "json" }

const limits: Record<string, number> = {
  ".": 13920,
  "./wrap": 8650,
  "./search": 6000,
  "./search/worker": 2000,
  "./mouse-selection": 3570,
  "./app-text": 3600,
  "./tanstack-virtual": 14490,
  "./virtua": 14080,
  "./react-window": 14280,
  "./lit-virtualizer": 14000,
  "./react": 16000,
  "./vue": 15490,
  "./svelte": 15430,
  "./solid": 15480,
  "./angular": 15570,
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
