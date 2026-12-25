// Gzipped size of each export today, with mouseSelection in the core by
// default, and with it in appText. Usage: node bench/selection/size.ts [core dir].
import { gzipSync } from "node:zlib"
import { readFileSync } from "node:fs"
import path from "node:path"
import { build, type Plugin } from "esbuild"

const src = path.resolve(process.argv[2] ?? path.join(import.meta.dirname, "../../src"))
const add = (name: string, from: string, to: string): Plugin => ({
  name,
  setup(builder) {
    const file = name === "core" ? "text-layer" : "app-text/index"
    builder.onLoad({ filter: new RegExp(`${file}\\.ts$`) }, ({ path: p }) => {
      const code = readFileSync(p, "utf8")
      if (!code.includes(from)) throw new Error("Nothing to replace in " + p)
      return {
        contents:
          `import { mouseSelection } from "${src}/mouse-selection/index.ts"\n` +
          code.replace(from, to),
        loader: "ts",
      }
    })
  },
})
const variants: Record<string, Plugin[]> = {
  today: [],
  "on in the core": [
    add(
      "core",
      "options.selectable?.(host)",
      "(options.selectable ?? mouseSelection)(host)",
    ),
  ],
  "on in appText": [
    add("app", "rootCss: SELECTION_CSS,", "rootCss: SELECTION_CSS, selectable: mouseSelection,"),
  ],
}
const app = (imports: string) => imports
const entries: Record<string, string> = {
  ".": `export * from "${src}/core/index.ts"`,
  "./wrap": `export * from "${src}/wrap/index.ts"`,
  "./mouse-selection": `export * from "${src}/mouse-selection/index.ts"`,
  "./app-text": `export * from "${src}/app-text/index.ts"`,
  "./tanstack-virtual": `export * from "${src}/adapters/tanstack-virtual.ts"`,
  "./virtua": `export * from "${src}/adapters/virtua.ts"`,
  "./react-window": `export * from "${src}/adapters/react-window.ts"`,
  "./lit-virtualizer": `export * from "${src}/adapters/lit-virtualizer.ts"`,
  "./react": `export * from "${src}/react/index.ts"`,
  "./vue": `export * from "${src}/vue/index.ts"`,
  "./svelte": `export * from "${src}/svelte/index.ts"`,
  "./solid": `export * from "${src}/solid/index.ts"`,
  "./angular": `export * from "${src}/angular/index.ts"`,
  "app: useTanstackTextLayer": app(`export { useTanstackTextLayer } from "${src}/react/index.ts"`),
  "app: the same + appText": app(
    `export { useTanstackTextLayer } from "${src}/react/index.ts"; export { appText } from "${src}/app-text/index.ts"`,
  ),
}
const rows: Record<string, Record<string, number>> = {}
for (const [name, contents] of Object.entries(entries)) {
  rows[name] = {}
  for (const [variant, plugins] of Object.entries(variants)) {
    try {
      const { outputFiles } = await build({
        stdin: { contents, resolveDir: src, loader: "ts" },
        bundle: true,
        format: "esm",
        minify: true,
        target: "es2022",
        packages: "external",
        external: ["react", "vue", "svelte", "solid-js", "@angular/core"],
        plugins,
        write: false,
        logLevel: "silent",
      })
      rows[name][variant] = gzipSync(outputFiles[0].contents, { level: 9 }).length
    } catch (error) {
      rows[name][variant] = NaN
      console.error(name, String(error).slice(0, 200))
    }
  }
}
console.table(rows)
