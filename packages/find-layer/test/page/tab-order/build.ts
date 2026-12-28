import { build } from "esbuild"
import { packageDir } from "../../../scripts/package.ts"

await build({
  absWorkingDir: packageDir,
  entryPoints: {
    "tab-order": "test/page/tab-order/app.tsx",
    "chat-page": "test/page/src/chat-page.tsx",
  },
  outdir: "test/page/lib",
  bundle: true,
  format: "esm",
  target: "es2022",
  define: { "process.env.NODE_ENV": '"production"' },
  jsx: "automatic",
})
