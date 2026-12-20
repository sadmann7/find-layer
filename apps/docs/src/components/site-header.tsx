"use client"

import * as React from "react"
import Link from "next/link"
import { useTheme } from "next-themes"
import { Moon, Sun } from "lucide-react"
import { Brand, repository } from "@/components/brand"
import { GitHubIcon } from "@/components/github-icon"
import { Button } from "@/components/ui/button"
import { focusRing } from "@/lib/focus-ring"
import { cn } from "@/lib/utils"

export function SiteHeader() {
  const { resolvedTheme, setTheme } = useTheme()
  return (
    <header className="shrink-0 border-b">
      <nav
        aria-label="Main"
        className="flex h-14 w-full items-center px-5 sm:px-6"
      >
        <a
          href="#demo"
          className={cn(
            "absolute z-10 rounded-md bg-background px-2 py-1 text-sm not-focus:sr-only",
            focusRing,
          )}
        >
          Skip to the demo
        </a>
        <Link
          href="/"
          className={cn(
            "-ms-1.5 me-auto flex items-center rounded-md px-1.5 py-0.5 pointer-coarse:min-h-11",
            focusRing,
          )}
        >
          <Brand />
        </Link>
        <div className="-me-2 flex items-center gap-1 pointer-coarse:-me-3.5 pointer-coarse:gap-0">
          <Button
            variant="ghost"
            className={cn(
              "px-2 pointer-coarse:h-11 pointer-coarse:px-3.5",
              focusRing,
            )}
            nativeButton={false}
            role="link"
            render={<Link href="/docs" />}
          >
            Docs
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={cn("pointer-coarse:size-11", focusRing)}
            aria-label="GitHub"
            nativeButton={false}
            role="link"
            render={<a href={repository} />}
          >
            <GitHubIcon className="size-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={cn("pointer-coarse:size-11", focusRing)}
            aria-label="Toggle color theme"
            onClick={() =>
              setTheme(resolvedTheme === "dark" ? "light" : "dark")
            }
          >
            <Sun className="dark:hidden" aria-hidden />
            <Moon className="hidden dark:block" aria-hidden />
          </Button>
        </div>
      </nav>
    </header>
  )
}
