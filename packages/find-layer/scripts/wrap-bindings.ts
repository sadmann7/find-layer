import { readFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { packageDir } from "./package.ts"

const SUFFIX = "?wrap"
const src = resolve(packageDir, "src")

const files = {
  "tanstack-virtual": "adapters/tanstack-virtual.ts",
  virtua: "adapters/virtua.ts",
  "react-window": "adapters/react-window.ts",
  "lit-virtualizer": "adapters/lit-virtualizer.ts",
  react: "react/index.ts",
  vue: "vue/index.ts",
  svelte: "svelte/index.ts",
  solid: "solid/index.ts",
  angular: "angular/index.ts",
}

export const wrapEntries = Object.fromEntries(
  Object.entries(files).map(([name, file]) => [
    `wrap/${name}`,
    resolve(src, file) + SUFFIX,
  ]),
)

// Builds each adapter and binding a second time on `src/wrap/layer.ts`, so a
// chat can import it without the core.
export const wrapBindings = {
  name: "wrap-bindings",
  resolveId(source: string, importer?: string) {
    if (source.endsWith(SUFFIX)) return source
    if (!importer?.endsWith(SUFFIX) || !source.startsWith(".")) return
    const file = resolve(dirname(importer), `${source}.ts`)
    if (file === resolve(src, "adapters/layer.ts"))
      return resolve(src, "wrap/layer.ts")
    // Following rows never creates a layer, so both builds share it.
    return file === resolve(src, "adapters/edits.ts") ? file : file + SUFFIX
  },
  load(id: string) {
    if (!id.endsWith(SUFFIX)) return
    const code = readFileSync(id.slice(0, -SUFFIX.length), "utf8")
    return { code, moduleType: "ts" as const }
  },
}
