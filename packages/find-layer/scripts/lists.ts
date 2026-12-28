import { build, type BuildOptions, type Plugin } from "esbuild"
import { compile } from "svelte/compiler"
import fs from "node:fs/promises"
import path from "node:path"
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

// Moves a page written for the `wrap` option to `find-layer/wrap/react` and its siblings.
export const wrapPaths: Plugin = {
  name: "wrap-paths",
  setup(builder) {
    builder.onResolve(
      { filter: /\/src\/(react|vue|svelte|solid|angular)\/index\.ts$/ },
      ({ path: file }) => ({
        path: path.join(
          packageDir,
          `dist/wrap/${path.basename(path.dirname(file))}.js`,
        ),
      }),
    )
    builder.onResolve({ filter: /\/src\/wrap\/index\.ts$/ }, () => ({
      path: "wrap",
      namespace: "wrap-paths",
    }))
    builder.onLoad({ filter: /.*/, namespace: "wrap-paths" }, () => ({
      contents: "export const wrapText = undefined",
    }))
  },
}

const options: BuildOptions = {
  absWorkingDir: packageDir,
  outdir: "test/page/lib",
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
      lists: "test/page/src/lists.tsx",
      "chat-list": "test/page/src/chat-list.tsx",
      "chat-page": "test/page/src/chat-page.tsx",
      lit: "test/page/src/lit.ts",
      vue: "test/page/src/vue.ts",
      svelte: "test/page/src/svelte.ts",
      "solid-virtua": "test/page/src/solid-virtua.ts",
      angular: "test/page/src/angular.ts",
    },
    jsx: "automatic",
    plugins: [svelte],
  })

  await build({
    ...options,
    entryPoints: {
      "chat-list-wrap": "test/page/src/chat-list.tsx",
      "chat-page-wrap": "test/page/src/chat-page.tsx",
    },
    jsx: "automatic",
    plugins: [wrapPaths],
  })

  // TanStack Virtual needs Solid 1, while virtua uses Solid 2.
  await build({
    ...options,
    alias: { "solid-js": "solid-js-1" },
    entryPoints: {
      "solid-tanstack": "test/page/src/solid-tanstack.ts",
    },
  })
}
