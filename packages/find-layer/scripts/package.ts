import { execFileSync } from "node:child_process"
import { copyFileSync } from "node:fs"
import { resolve } from "node:path"

export const packageDir = resolve(import.meta.dirname, "..")
const root = resolve(packageDir, "../..")

export function preparePackage() {
  for (const file of ["README.md", "LICENSE"]) {
    copyFileSync(resolve(root, file), resolve(packageDir, file))
  }

  execFileSync(process.execPath, ["scripts/package-docs.mjs"], {
    cwd: resolve(root, "apps/docs"),
    stdio: "inherit",
  })
}
