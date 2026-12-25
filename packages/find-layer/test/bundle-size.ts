import { gzipSync } from "node:zlib"
import { buildSync } from "esbuild"
import pkg from "../package.json" with { type: "json" }

const limits: Record<string, number> = {
  ".": 10950,
  "./wrap": 8650,
  "./search": 6000,
  "./search/worker": 2000,
  "./mouse-selection": 3500,
  "./app-text": 3600,
  "./tanstack-virtual": 11500,
  "./virtua": 11100,
  "./react-window": 11300,
  "./lit-virtualizer": 11000,
  "./react": 13000,
  "./vue": 12500,
  "./svelte": 12450,
  "./solid": 12500,
  "./angular": 12550,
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
