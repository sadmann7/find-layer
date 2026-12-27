import * as React from "react"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
} from "fumadocs-ui/page"
import mdxComponents from "fumadocs-ui/mdx"
import { MarkdownCopyButton } from "fumadocs-ui/layouts/docs/page"
import { InstallPrompt } from "@/components/install-prompt"
import {
  InstallCommand,
  PackageManagerTabs,
  PackageManagerTabsList,
  PackageManagerTabsTrigger,
} from "@/components/package-manager-tabs"
import { ogImageSize } from "@/lib/og"
import { openGraph, siteName, siteUrl } from "@/lib/site"
import { getPageImage, source } from "@/lib/source"

export const dynamicParams = false

export function generateStaticParams() {
  return source.generateParams()
}

async function getPage({ params }: PageProps<"/docs/[[...slug]]">) {
  const page = source.getPage((await params).slug)
  if (!page) notFound()
  return page
}

export async function generateMetadata(
  props: PageProps<"/docs/[[...slug]]">,
): Promise<Metadata> {
  const page = await getPage(props)
  const { title, description } = page.data
  const url = `${siteUrl}${page.url}`
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      ...openGraph,
      url,
      images: {
        ...ogImageSize,
        url: getPageImage(page).url,
        alt: `${title} in the ${siteName} docs`,
      },
    },
  }
}

export default async function DocPage(props: PageProps<"/docs/[[...slug]]">) {
  const page = await getPage(props)
  const { body: Body, title, description, toc } = page.data
  return (
    <DocsPage
      toc={toc}
      tableOfContent={{ style: "clerk" }}
      breadcrumb={{ enabled: false }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <DocsTitle className="max-sm:text-2xl">{title}</DocsTitle>
        <MarkdownCopyButton
          className="min-w-36 pointer-coarse:min-h-11"
          markdownUrl={`${page.url}.md`}
        />
      </div>
      <DocsDescription>{description}</DocsDescription>
      <DocsBody>
        <Body
          components={{
            ...mdxComponents,
            InstallPrompt,
            InstallCommand,
            CodeBlockTabs: PackageManagerTabs,
            CodeBlockTabsList: PackageManagerTabsList,
            CodeBlockTabsTrigger: PackageManagerTabsTrigger,
          }}
        />
      </DocsBody>
    </DocsPage>
  )
}
