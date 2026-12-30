// Bundles the everyday page against a copy of the published package.
//
// Usage: node bench/everyday/build.ts <name> <unpacked package folder>.
import { build } from "esbuild"
import fs from "node:fs"
import path from "node:path"

const here = import.meta.dirname
const packageDir = path.join(here, "../..")
const [name, install] = process.argv.slice(2)
const library = path.resolve(install)
const { exports } = JSON.parse(
  fs.readFileSync(path.join(library, "package.json"), "utf8"),
)
const outdir = path.join(packageDir, "bench/tmp/everyday", name)

await build({
  absWorkingDir: packageDir,
  entryPoints: { app: "bench/everyday/app.tsx" },
  outdir,
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "warning",
  plugins: [
    {
      name: "published-package",
      setup(builder) {
        builder.onResolve({ filter: /^find-layer(\/|$)/ }, ({ path: id }) => ({
          path: path.join(
            library,
            exports[id.replace("find-layer", ".")].default,
          ),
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
