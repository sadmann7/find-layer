import { notFound } from "next/navigation"
import { llms } from "fumadocs-core/source"
import { renderPage } from "@/lib/markdown.mjs"
import { source } from "@/lib/source"

const markdown = llms(source, { renderPage })

export const dynamicParams = false

export async function generateStaticParams() {
  return (await markdown.files()).map((file) => ({
    path: file.slice(1).split("/"),
  }))
}

export async function GET(
  _request: Request,
  { params }: RouteContext<"/llms/[...path]">,
) {
  const { path } = await params
  return (await markdown.serve("/" + path.join("/"))) ?? notFound()
}
