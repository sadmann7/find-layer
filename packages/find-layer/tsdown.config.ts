import { defineConfig } from "tsdown"
import { preparePackage } from "./scripts/package.ts"
import { buildPages } from "./scripts/pages.ts"
import { workerModule } from "./scripts/worker.ts"
import { wrapBindings, wrapEntries } from "./scripts/wrap-bindings.ts"

const worker = await workerModule()

export default defineConfig({
  entry: {
    index: "src/core/index.ts",
    "wrap/index": "src/wrap/index.ts",
    "search/index": "src/search/index.ts",
    "search/worker": "src/search/worker.ts",
    "mouse-selection/index": "src/mouse-selection/index.ts",
    "app-text/index": "src/app-text/index.ts",
    "adapters/tanstack-virtual": "src/adapters/tanstack-virtual.ts",
    "adapters/virtua": "src/adapters/virtua.ts",
    "adapters/lit-virtualizer": "src/adapters/lit-virtualizer.ts",
    "adapters/react-window": "src/adapters/react-window.ts",
    "adapters/react": "src/react/index.ts",
    "vue/index": "src/vue/index.ts",
    "svelte/index": "src/svelte/index.ts",
    "solid/index": "src/solid/index.ts",
    "angular/index": "src/angular/index.ts",
    ...wrapEntries,
  },
  format: ["esm"],
  dts: { cwd: import.meta.dirname, entry: "src/**/*.ts" },
  outDir: "dist",
  tsconfig: "tsconfig.json",
  platform: "browser",
  target: "es2022",
  // The browser platform fills this in, which would drop development warnings.
  define: { "process.env.NODE_ENV": "process.env.NODE_ENV" },
  minify: { compress: true, mangle: false, codegen: false },
  outputOptions: {
    // Declarations without a JavaScript entry otherwise land at the root of dist.
    entryFileNames({ name }) {
      if (name === "binding.d" || name === "edits.d")
        return "adapters/[name].js"
      if (name === "edit.d" || name === "drag.d") return "wrap/[name].js"
      if (name === "engine.d" || name === "worker-source.d") {
        return "search/[name].js"
      }
      return "[name].js"
    },
  },
  plugins: [
    wrapBindings,
    {
      name: "inline-worker",
      load(id) {
        if (id.endsWith("/search/worker-source.ts")) return worker
      },
    },
  ],
  hooks: {
    "build:prepare": preparePackage,
    "build:done": () => buildPages(worker),
  },
  publint: true,
  attw: { profile: "esm-only", level: "error" },
})
