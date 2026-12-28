// Bundles the everyday page against one copy of the library's source.
//
// Usage: node bench/everyday/build.ts <name> [source root]
// The source root defaults to src.
import { build } from "esbuild"
import fs from "node:fs"
import path from "node:path"
import { workerModule } from "../../scripts/worker.ts"

const here = import.meta.dirname
const packageDir = path.join(here, "../..")
const [name = "new", source = "src"] = process.argv.slice(2)
const src = path.resolve(packageDir, source)
const outdir = path.join(packageDir, "bench/tmp/everyday", name)
const entries: Record<string, string> = {
  "find-layer": "core/index.ts",
  "find-layer/app-text": "app-text/index.ts",
  "find-layer/mouse-selection": "mouse-selection/index.ts",
  "find-layer/react": "react/index.ts",
  "find-layer/wrap": "wrap/index.ts",
}
const worker = await workerModule()

await build({
  absWorkingDir: packageDir,
  entryPoints: { app: "bench/everyday/app.tsx" },
  outdir,
  bundle: true,
  format: "esm",
  target: "es2022",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "warning",
  plugins: [
    {
      name: "source",
      setup(builder) {
        builder.onResolve({ filter: /^find-layer(\/|$)/ }, ({ path: id }) => ({
          path: path.join(src, entries[id]),
        }))
        builder.onLoad({ filter: /\/worker-source\.ts$/ }, () => ({
          contents: worker,
          loader: "ts",
        }))
      },
    },
  ],
})
fs.copyFileSync(path.join(here, "index.html"), path.join(outdir, "index.html"))
fs.copyFileSync(
  path.join(packageDir, "test/page/chat.css"),
  path.join(outdir, "chat.css"),
)
