import { build } from "esbuild"
import { compile } from "svelte/compiler"
import fs from "node:fs/promises"
import path from "node:path"

const svelte = {
  name: "svelte",
  setup(builder) {
    builder.onLoad({ filter: /\.svelte$/ }, async ({ path: filename }) => {
      const source = await fs.readFile(filename, "utf8")
      return { contents: compile(source, { filename }).js.code }
    })
  },
}

const options = {
  outdir: "site/lib",
  bundle: true,
  format: "esm",
  target: "es2022",
  define: { "process.env.NODE_ENV": '"production"', ngDevMode: "false" },
  minify: true,
  logLevel: "warning",
}

export async function buildLists() {
  await build({
    ...options,
    entryPoints: {
      lists: "site/src/lists.jsx",
      lit: "site/src/lit.js",
      vue: "site/src/vue.js",
      svelte: "site/src/svelte.js",
      "solid-virtua": "site/src/solid-virtua.js",
      angular: "site/src/angular.js",
    },
    jsx: "automatic",
    plugins: [svelte],
  })

  // TanStack Virtual needs Solid 1 from the workspace root, while virtua uses Solid 2.
  await build({
    ...options,
    alias: { "solid-js": "solid-js" },
    absWorkingDir: path.resolve("../.."),
    outdir: path.resolve("site/lib"),
    entryPoints: {
      "solid-tanstack": path.resolve("site/src/solid-tanstack.js"),
    },
  })
}
