// Builds the package into dist/ and a browser bundle for the test pages.
import { buildLists } from "./lists.mjs"
import { build } from "esbuild"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

process.chdir(
  path.resolve(path.dirname(new URL(import.meta.url).pathname), ".."),
)

for (const file of ["README.md", "LICENSE"]) {
  fs.copyFileSync(`../../${file}`, file)
}

execFileSync(process.execPath, ["scripts/package-docs.mjs"], {
  cwd: "../../apps/docs",
  stdio: "inherit",
})

const entries = {
  index: "src/core/index.ts",
  "search/index": "src/search/index.ts",
  "search/worker": "src/search/worker.ts",
  "adapters/tanstack-virtual": "src/adapters/tanstack-virtual.ts",
  "adapters/virtua": "src/adapters/virtua.ts",
  "adapters/lit-virtualizer": "src/adapters/lit-virtualizer.ts",
  "adapters/react-window": "src/adapters/react-window.ts",
  "adapters/react": "src/react/index.ts",
  "vue/index": "src/vue/index.ts",
  "svelte/index": "src/svelte/index.ts",
  "solid/index": "src/solid/index.ts",
  "angular/index": "src/angular/index.ts",
}

// App search's worker ships as one bundled script inside search/index.js, so
// a consumer's bundler never transforms or splits it.
const workerCode = (
  await build({
    entryPoints: ["src/search/worker.ts"],
    bundle: true,
    format: "iife",
    target: "es2022",
    minify: true,
    write: false,
  })
).outputFiles[0].text
const inlineWorker = {
  name: "inline-worker",
  setup(b) {
    b.onResolve({ filter: /\/worker-source$/ }, (args) => ({
      path: args.path,
      namespace: "inline-worker",
    }))
    b.onLoad({ filter: /.*/, namespace: "inline-worker" }, () => ({
      contents: `export const workerSource = ${JSON.stringify(workerCode)}`,
      loader: "js",
    }))
  },
}

fs.rmSync("dist", { recursive: true, force: true })
await build({
  plugins: [inlineWorker],
  entryPoints: entries,
  outdir: "dist",
  bundle: true,
  format: "esm",
  target: "es2022",
  splitting: true,
  external: [
    "vue",
    "svelte",
    "solid-js",
    "@angular/core",
    "react",
    "react-dom",
    "@tanstack/virtual-core",
    "virtua",
    "react-window",
  ],
  logLevel: "warning",
})
execFileSync("npx", ["tsc", "--emitDeclarationOnly", "--outDir", "dist"], {
  stdio: "inherit",
})

// Keep the original declaration paths for the root entry and React.
for (const file of ["index", "text-layer", "support"]) {
  fs.renameSync(`dist/core/${file}.d.ts`, `dist/${file}.d.ts`)
}
fs.renameSync("dist/react/index.d.ts", "dist/adapters/react.d.ts")
for (const file of fs.readdirSync("dist", { recursive: true })) {
  if (!file.endsWith(".d.ts")) continue
  const declaration = fs
    .readFileSync(`dist/${file}`, "utf8")
    .replaceAll("../core/text-layer", "../text-layer")
  fs.writeFileSync(
    `dist/${file}`,
    file === path.join("adapters", "react.d.ts")
      ? declaration.replaceAll("../adapters/", "./")
      : declaration,
  )
}

for (const [outdir, entries] of Object.entries({
  "bench/fixtures/lib": {
    data: "bench/fixtures/data.ts",
    probe: "bench/fixtures/probe.ts",
  },
  "site/lib": { app: "site/app.ts" },
})) {
  await build({
    entryPoints: {
      ...entries,
      "find-layer": "./src/core/index.ts",
      "find-layer-search": "./src/search/index.ts",
    },
    outdir,
    plugins: [inlineWorker],
    bundle: true,
    format: "esm",
    target: "es2022",
    splitting: true,
    logLevel: "warning",
  })
}
await buildLists()
console.log("built", Object.keys(entries).join(", "))
