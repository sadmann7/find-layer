import { loader } from "fumadocs-core/source"
import { toFumadocsSource } from "fumadocs-mdx/runtime/server"
import { docs, meta } from "@/.source/server"

export const source = loader({
  source: toFumadocsSource(docs, meta),
  baseUrl: "/docs",
})

export function getPageImage(page: (typeof source)["$inferPage"]) {
  const segments = [...page.slugs, "image.png"]
  return { segments, url: `/og/docs/${segments.join("/")}` }
}
