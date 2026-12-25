// Bundles the working tree's layer into bench/fixtures/<name>, for bench/styled.ts.
import { build } from "esbuild"
import { packageDir } from "../scripts/package.ts"

const [name = "lib-new"] = process.argv.slice(2)
const options = {
  absWorkingDir: packageDir,
  bundle: true,
  format: "esm",
  target: "es2022",
} as const
await build({
  ...options,
  splitting: true,
  entryPoints: {
    "find-layer": "src/core/index.ts",
    "find-layer-app-text": "src/app-text/index.ts",
    "find-layer-mouse-selection": "src/mouse-selection/index.ts",
  },
  outdir: `bench/fixtures/${name}`,
})
await build({
  ...options,
  entryPoints: { "styled-data": "bench/fixtures/styled-data.ts" },
  outdir: "bench/fixtures/lib-page",
})
