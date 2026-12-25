// Bundles the pages into out/. The grid page needs AG Grid and tablecn, which
// aren't dependencies here: set GRIDS to a folder whose node_modules has
// ag-grid-react, and TABLECN to a tablecn checkout.
import { build, type BuildOptions } from "esbuild"
import path from "node:path"

const here = import.meta.dirname
const options: BuildOptions = {
  bundle: true,
  format: "esm",
  target: "es2022",
  jsx: "automatic",
  outdir: path.join(here, process.env.OUT ?? "out"),
  define: { "process.env.NODE_ENV": JSON.stringify(process.env.MODE ?? "production") },
  loader: { ".ttf": "empty" },
  logLevel: "warning",
}
await build({ ...options, entryPoints: [path.join(here, "page.tsx")] })
const { GRIDS, TABLECN } = process.env
if (GRIDS && TABLECN) {
  const modules = path.join(GRIDS, "node_modules")
  await build({
    ...options,
    entryPoints: [path.join(here, "grid.tsx")],
    nodePaths: [modules],
    alias: {
      "@": path.join(TABLECN, "src"),
      react: path.join(modules, "react"),
      "react-dom": path.join(modules, "react-dom"),
    },
    tsconfigRaw: { compilerOptions: { jsx: "react-jsx" } },
  })
}
