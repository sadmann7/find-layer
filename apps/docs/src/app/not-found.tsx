import * as React from "react"
import type { Metadata } from "next"
import Link from "next/link"
import { SiteHeader } from "@/components/site-header"
import { Button } from "@/components/ui/button"
import { focusRing } from "@/lib/focus-ring"
import { homeTheme } from "@/lib/home-theme"
import { cn } from "@/lib/utils"

export const metadata: Metadata = { title: "Page not found" }

export default function NotFound() {
  return (
    <div className={cn(homeTheme, "flex min-h-dvh flex-col")}>
      <SiteHeader />
      <main className="flex flex-1 flex-col items-center justify-center px-5 py-16 text-center">
        <p className="rounded-md bg-(--match) px-3 py-1 text-lg font-semibold text-(--match-ink)">
          404
        </p>
        <h1 className="mt-5 text-[28px] leading-[1.12] font-semibold tracking-[-0.035em] text-balance xl:text-[34px]">
          There’s no page here
        </h1>
        <p className="mt-3 max-w-md leading-relaxed text-pretty text-(--subtle)">
          The address may be mistyped, or the page may have moved. Start from
          the docs to find it.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button
            className={cn("h-11 bg-clip-border px-5", focusRing)}
            nativeButton={false}
            role="link"
            render={<Link href="/docs" />}
          >
            Go to the docs
          </Button>
          <Button
            variant="outline"
            className={cn("h-11 px-5", focusRing)}
            nativeButton={false}
            role="link"
            render={<Link href="/" />}
          >
            Home page
          </Button>
        </div>
      </main>
    </div>
  )
}
