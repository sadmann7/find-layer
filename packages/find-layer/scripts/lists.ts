import { build, type BuildOptions, type Plugin } from "esbuild"
import { compile } from "svelte/compiler"
import fs from "node:fs/promises"
import { packageDir } from "./package.ts"

export const svelte: Plugin = {
  name: "svelte",
  setup(builder) {
    builder.onLoad({ filter: /\.svelte$/ }, async ({ path: filename }) => {
      const source = await fs.readFile(filename, "utf8")
      return { contents: compile(source, { filename }).js.code }
    })
  },
}

const options: BuildOptions = {
  absWorkingDir: packageDir,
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
      lists: "site/src/lists.tsx",
      "chat-list": "site/src/chat-list.tsx",
      "chat-page": "site/src/chat-page.tsx",
      lit: "site/src/lit.ts",
      vue: "site/src/vue.ts",
      svelte: "site/src/svelte.ts",
      "solid-virtua": "site/src/solid-virtua.ts",
      angular: "site/src/angular.ts",
    },
    jsx: "automatic",
    plugins: [svelte],
  })

  // TanStack Virtual needs Solid 1, while virtua uses Solid 2.
  await build({
    ...options,
    alias: { "solid-js": "solid-js-1" },
    entryPoints: {
      "solid-tanstack": "site/src/solid-tanstack.ts",
    },
  })
}
