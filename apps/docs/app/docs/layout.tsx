import * as React from "react"
import { DocsLayout } from "fumadocs-ui/layouts/docs"
import { Brand, repository } from "@/components/brand"
import { source } from "@/lib/source"

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <DocsLayout
      tree={source.pageTree}
      nav={{ title: <Brand /> }}
      githubUrl={repository}
    >
      {children}
    </DocsLayout>
  )
}
