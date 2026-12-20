import * as React from "react"
import Link from "next/link"
import { Comparison } from "@/components/comparison"
import { FindName } from "@/components/find-steps"
import { HomeInstall } from "@/components/home-install"
import { SiteHeader } from "@/components/site-header"
import { Button } from "@/components/ui/button"
import { focusRing } from "@/lib/focus-ring"
import { homeTheme } from "@/lib/home-theme"
import { cn } from "@/lib/utils"
import "@/styles/home.css"

export default function Home() {
  return (
    <div
      className={cn(
        homeTheme,
        "flex min-h-dvh flex-col lg:h-dvh lg:min-h-[620px]",
      )}
    >
      <SiteHeader />
      <main id="main" className="contents">
        <Comparison
          intro={
            <div className="px-5 pt-6 sm:px-6 lg:p-0">
              <h1 className="text-[28px] leading-[1.12] font-semibold tracking-[-0.035em] text-balance xl:text-[34px]">
                <FindName /> only sees the rows your virtual list has drawn
              </h1>
              <p className="mt-3 text-[15px] leading-relaxed text-pretty text-(--subtle) xl:text-base">
                <span className="whitespace-nowrap" translate="no">
                  find-layer
                </span>{" "}
                is a JavaScript library that puts every row’s text in the page,
                so your browser’s own Find reaches all of them.
              </p>
            </div>
          }
          install={
            <>
              <HomeInstall />
              <Button
                className={cn("mt-3 h-11 w-full", focusRing)}
                nativeButton={false}
                role="link"
                render={<Link href="/docs" />}
              >
                Get started
              </Button>
            </>
          }
        />
      </main>
    </div>
  )
}
