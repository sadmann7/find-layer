import { build } from "esbuild"
import { packageDir } from "./package.ts"

// Consumers can split modules or rewrite function names, so ship a complete script as a string.
export async function workerModule() {
  const { outputFiles } = await build({
    absWorkingDir: packageDir,
    entryPoints: ["src/search/worker.ts"],
    bundle: true,
    format: "iife",
    target: "es2022",
    minify: true,
    write: false,
  })
  return `export const workerSource: string = ${JSON.stringify(outputFiles[0].text)}`
}
