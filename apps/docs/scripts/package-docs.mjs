import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { llms, loader } from "fumadocs-core/source"
import { postInstall } from "fumadocs-mdx/next"
import { register } from "fumadocs-mdx/node"
import { toFumadocsSource } from "fumadocs-mdx/runtime/server"
import { renderPage } from "../src/lib/markdown.mjs"

const outDir = ".source/package"
await postInstall({ outDir })
register({ outDir })
const { docs, meta } = await import("../.source/package/server.ts")
const source = loader({
  source: toFumadocsSource(docs, meta),
  baseUrl: "/docs",
})
const output = fileURLToPath(
  new URL("../../../packages/find-layer/docs/", import.meta.url),
)

function fileName(url) {
  return `${url.slice("/docs/".length) || "index"}.md`
}

const index = llms(source, { renderUrl: (item) => fileName(item.url) })
fs.rmSync(output, { recursive: true, force: true })
for (const page of source.getPages()) {
  const name = fileName(page.url)
  const file = path.join(output, name)
  const markdown = await renderPage(page)
  const body = markdown
    .replaceAll(
      /\]\((\/docs(?:\/[\w-]+)*)(?=[)#])/g,
      (_, url) =>
        `](${path.posix.relative(path.posix.dirname(name), fileName(url))}`,
    )
    .replaceAll("](/)", "](https://find-layer.vercel.app/)")
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, body)
}
fs.writeFileSync(path.join(output, "llms.txt"), index.index() + "\n")
