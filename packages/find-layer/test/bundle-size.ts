import { gzipSync } from "node:zlib"
import { buildSync } from "esbuild"
import pkg from "../package.json" with { type: "json" }

const limits: Record<string, number> = {
  ".": 17010,
  "./wrap": 9000,
  "./search": 6000,
  "./search/worker": 2000,
  "./mouse-selection": 3800,
  "./app-text": 9960,
  "./tanstack-virtual": 17560,
  "./virtua": 17150,
  "./react-window": 17340,
  "./lit-virtualizer": 17030,
  "./react": 19070,
  "./vue": 18560,
  "./svelte": 18500,
  "./solid": 18550,
  "./angular": 18640,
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
