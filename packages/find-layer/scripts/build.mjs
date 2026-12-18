// Builds the package into dist/ and a browser bundle for the test pages.
import { build } from "esbuild"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"

process.chdir(path.resolve(path.dirname(new URL(import.meta.url).pathname), ".."))

for (const file of ["README.md", "LICENSE"]) {
  fs.copyFileSync(`../../${file}`, file)
}

const entries = {
  index: "src/index.ts",
  "search/index": "src/search/index.ts",
  "search/worker": "src/search/worker.ts",
  "adapters/tanstack-virtual": "src/adapters/tanstack-virtual.ts",
  "adapters/virtua": "src/adapters/virtua.ts",
  "adapters/react-window": "src/adapters/react-window.ts",
  "adapters/react": "src/adapters/react.ts",
}
const present = Object.fromEntries(Object.entries(entries).filter(([, file]) => fs.existsSync(file)).map(([k, f]) => [k, "./" + f]))

// App search's worker ships as one bundled script inside search/index.js, so
// a consumer's bundler never transforms or splits it.
const workerCode = (
  await build({ entryPoints: ["src/search/worker.ts"], bundle: true, format: "iife", target: "es2022", minify: true, write: false })
).outputFiles[0].text
const inlineWorker = {
  name: "inline-worker",
  setup(b) {
    b.onResolve({ filter: /\/worker-source$/ }, (args) => ({ path: args.path, namespace: "inline-worker" }))
    b.onLoad({ filter: /.*/, namespace: "inline-worker" }, () => ({ contents: `export const workerSource = ${JSON.stringify(workerCode)}`, loader: "js" }))
  },
}

fs.rmSync("dist", { recursive: true, force: true })
await build({
  plugins: [inlineWorker],
  entryPoints: present,
  outdir: "dist",
  bundle: true,
  format: "esm",
  target: "es2022",
  splitting: true,
  external: ["react", "react-dom", "@tanstack/virtual-core", "virtua", "react-window"],
  logLevel: "warning",
})
execFileSync("npx", ["tsc", "--emitDeclarationOnly", "--outDir", "dist"], { stdio: "inherit" })

for (const outdir of ["pages/lib", "site/lib"]) {
  await build({
    entryPoints: { "find-layer": "./src/index.ts", ...(present["search/index"] ? { "find-layer-search": "./src/search/index.ts" } : {}) },
    outdir,
    plugins: [inlineWorker],
    bundle: true,
    format: "esm",
    target: "es2022",
    splitting: true,
    logLevel: "warning",
  })
}
await build({
  entryPoints: { lists: "./site/src/lists.jsx" },
  outdir: "site/lib",
  bundle: true,
  format: "esm",
  target: "es2022",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  minify: true,
  logLevel: "warning",
})
console.log("built", Object.keys(present).join(", "))
