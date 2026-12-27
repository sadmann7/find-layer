import { readFile } from "node:fs/promises"
import path from "node:path"
import { notFound } from "next/navigation"
import { ImageResponse } from "next/og"
import { ogImageSize, OgImage } from "@/lib/og"
import { getPageImage, source } from "@/lib/source"

export const dynamicParams = false

export function generateStaticParams() {
  return source.getPages().map((page) => ({
    slug: getPageImage(page).segments,
  }))
}

function readFont(file: string) {
  return readFile(
    path.join(process.cwd(), "node_modules/geist/dist/fonts/geist-sans", file),
  )
}

export async function GET(
  _request: Request,
  { params }: RouteContext<"/og/docs/[...slug]">,
) {
  const { slug } = await params
  const page = source.getPage(slug.slice(0, -1))
  if (!page) notFound()

  const [regular, semibold] = await Promise.all([
    readFont("Geist-Regular.ttf"),
    readFont("Geist-SemiBold.ttf"),
  ])

  return new ImageResponse(
    <OgImage title={page.data.title} description={page.data.description} />,
    {
      ...ogImageSize,
      fonts: [
        { name: "Geist", data: regular, weight: 400 },
        { name: "Geist", data: semibold, weight: 600 },
      ],
    },
  )
}
