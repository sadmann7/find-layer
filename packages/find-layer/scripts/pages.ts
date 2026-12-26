import { build } from "esbuild"
import { buildLists } from "./lists.ts"
import { packageDir } from "./package.ts"

const pageEntries: Record<string, Record<string, string>> = {
  "bench/fixtures/lib": {
    data: "bench/fixtures/data.ts",
    probe: "bench/fixtures/probe.ts",
  },
  "site/lib": { app: "site/app.ts" },
}

export async function buildPages(worker: string) {
  for (const [outdir, entries] of Object.entries(pageEntries)) {
    await build({
      absWorkingDir: packageDir,
      entryPoints: {
        ...entries,
        "find-layer": "src/core/index.ts",
        "find-layer-wrap": "src/wrap/index.ts",
        "find-layer-search": "src/search/index.ts",
        "find-layer-app-text": "src/app-text/index.ts",
        "find-layer-mouse-selection": "src/mouse-selection/index.ts",
      },
      outdir,
      plugins: [
        {
          name: "inline-worker",
          setup(builder) {
            builder.onLoad({ filter: /\/worker-source\.ts$/ }, () => ({
              contents: worker,
              loader: "ts",
            }))
          },
        },
      ],
      bundle: true,
      format: "esm",
      target: "es2022",
      // Timings are of the code an app ships.
      define: outdir.startsWith("bench")
        ? { "process.env.NODE_ENV": '"production"' }
        : undefined,
      splitting: true,
      logLevel: "warning",
    })
  }
  await buildLists()
}
