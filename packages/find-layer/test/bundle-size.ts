import { gzipSync } from "node:zlib"
import { buildSync } from "esbuild"
import pkg from "../package.json" with { type: "json" }

const limits: Record<string, number> = {
  ".": 13900,
  "./wrap": 8650,
  "./search": 6000,
  "./search/worker": 2000,
  "./mouse-selection": 3500,
  "./app-text": 3600,
  "./tanstack-virtual": 14480,
  "./virtua": 14060,
  "./react-window": 14260,
  "./lit-virtualizer": 13980,
  "./react": 15990,
  "./vue": 15480,
  "./svelte": 15410,
  "./solid": 15470,
  "./angular": 15540,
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
