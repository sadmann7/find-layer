import * as React from "react"
import type { Metadata } from "next"
import Link from "next/link"
import { chatCount, chatMatch } from "@/components/chat-data"
import { ChatPreview } from "@/components/chat-preview"
import { Comparison } from "@/components/comparison"
import { FindName } from "@/components/find-steps"
import { HomeInstall } from "@/components/home-install"
import { InlineScript } from "@/components/inline-script"
import { SiteHeader } from "@/components/site-header"
import { Button } from "@/components/ui/button"
import { drawStrip, getGrid, paintDemo, STRIP_CELLS } from "@/lib/before-paint"
import { focusRing } from "@/lib/focus-ring"
import { homeTheme } from "@/lib/home-theme"
import { openGraph, siteUrl } from "@/lib/site"
import { cn } from "@/lib/utils"
import "@/styles/home.css"

export const metadata: Metadata = {
  alternates: { canonical: siteUrl },
  openGraph: { ...openGraph, url: siteUrl },
}

const firstState = {
  cells: STRIP_CELLS,
  count: chatCount,
  matches: [chatMatch],
}

export default function Home() {
  return (
    <div
      className={cn(
        homeTheme,
        "flex min-h-dvh flex-col lg:h-dvh lg:min-h-[620px]",
      )}
    >
      <link rel="expect" href="#paint-demo" blocking="render" />
      <SiteHeader>
        <a
          href="#demo"
          className={cn(
            "absolute z-10 rounded-md bg-background px-2 py-1 text-sm not-focus:sr-only",
            focusRing,
          )}
        >
          Skip to the demo
        </a>
      </SiteHeader>
      <main id="main" className="contents">
        <Comparison
          chatPreview={<ChatPreview />}
          intro={
            <div className="px-5 pt-6 sm:px-6 lg:p-0">
              <h1 className="text-[28px] leading-[1.12] font-semibold tracking-[-0.035em] text-balance xl:text-[34px]">
                Make <FindName /> work in virtual lists
              </h1>
              <p className="mt-3 text-[15px] leading-relaxed text-pretty text-(--subtle) max-sm:tracking-[-0.01em] xl:text-base">
                Long chats, logs and grids only render the rows on screen, so
                your browser can’t find the rest.{" "}
                <span className="whitespace-nowrap" translate="no">
                  find-layer
                </span>{" "}
                makes every row searchable with the browser’s own Find.
              </p>
            </div>
          }
          install={
            <>
              <HomeInstall />
              <Button
                className={cn("mt-3 h-11 w-full bg-clip-border", focusRing)}
                nativeButton={false}
                role="link"
                render={<Link href="/docs" />}
              >
                Get started
              </Button>
              <p className="mt-3 text-center text-sm text-(--subtle) pointer-coarse:mt-0 in-data-[until-found=false]:hidden">
                Try it on a canvas:{" "}
                <Link
                  href="/sky"
                  prefetch={false}
                  className={cn(
                    "rounded-sm underline underline-offset-4 pointer-coarse:inline-block pointer-coarse:py-3",
                    focusRing,
                  )}
                >
                  search 5,044 stars
                </Link>
              </p>
            </>
          }
        />
      </main>
      <InlineScript
        id="paint-demo"
        html={`(${paintDemo})(${getGrid}, ${drawStrip}, ${JSON.stringify(firstState)})`}
      />
    </div>
  )
}
