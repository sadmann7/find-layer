import * as React from "react"
import type { Metadata, Viewport } from "next"
import Link from "next/link"
import { preload } from "react-dom"
import { Brand } from "@/components/brand"
import { StarMap } from "@/components/star-map"
import { Button } from "@/components/ui/button"
import { focusRing } from "@/lib/focus-ring"
import { homeTheme } from "@/lib/home-theme"
import { openGraph, siteUrl } from "@/lib/site"
import { skyUrl } from "@/lib/sky"
import { cn } from "@/lib/utils"

const title = "Star map"
const description =
  "Search 5,044 real stars on a canvas with your browser’s own Find."

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${siteUrl}/sky` },
  openGraph: { ...openGraph, title, description, url: `${siteUrl}/sky` },
}

export const viewport: Viewport = { themeColor: "#05070d" }

const creditLink = cn(
  "pointer-events-auto rounded-sm whitespace-nowrap underline underline-offset-2",
  focusRing,
)

export default function SkyPage() {
  preload(skyUrl, { as: "fetch", crossOrigin: "anonymous" })
  return (
    <main
      className={cn(
        homeTheme,
        "dark fixed inset-0 overflow-clip bg-[#05070d] text-foreground scheme-dark",
      )}
    >
      <StarMap
        nav={
          <nav aria-label="Main" className="flex items-center">
            <Link
              href="/"
              className={cn(
                "-ms-1.5 flex items-center rounded-md px-1.5 py-0.5 pointer-coarse:min-h-11",
                focusRing,
              )}
            >
              <Brand />
            </Link>
            <Button
              variant="ghost"
              className={cn(
                "ms-2 px-2 max-[345px]:ms-0 pointer-coarse:h-11 pointer-coarse:px-3.5",
                focusRing,
              )}
              nativeButton={false}
              role="link"
              render={<Link href="/docs" />}
            >
              Docs
            </Button>
          </nav>
        }
      >
        <h1 className="sr-only">{title}</h1>
        <p className="text-[15px] leading-normal text-pretty">
          <span className="whitespace-nowrap" translate="no">
            find-layer
          </span>{" "}
          makes long lists, chats and canvas apps searchable with the browser’s
          own Find.{" "}
          <Link
            href="/"
            className={cn(
              creditLink,
              "relative after:absolute after:inset-x-0 after:-inset-y-3",
            )}
          >
            See how it works
          </Link>
        </p>
        <p className="text-[13px] leading-normal text-pretty text-[#aab3c8]">
          <strong className="font-semibold text-foreground">5,044 stars</strong>{" "}
          on a canvas. Stars, names, lines and the Milky Way’s outline come from{" "}
          <a
            href="https://github.com/ofrohn/d3-celestial"
            className={creditLink}
          >
            d3-celestial
          </a>{" "}
          by Olaf Frohn (
          <a href="/sky/LICENSE.txt" className={creditLink}>
            BSD 3-Clause
          </a>
          ). The Milky Way’s dots are random points inside it.
        </p>
      </StarMap>
    </main>
  )
}
