import * as React from "react"
import Link from "next/link"
import { ArrowUpRight, ArrowRight } from "lucide-react"
import { Brand, repository } from "@/components/brand"
import { Comparison, ThemeToggle } from "@/components/comparison"
import { InstallPrompt } from "@/components/install-prompt"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import "./home.css"

export default function Home() {
  return (
    <div className="home">
      <header className="border-b">
        <nav
          className="wrap flex h-16 items-center gap-6 text-sm font-medium"
          aria-label="Main"
        >
          <Link href="/" className="me-auto flex">
            <Brand />
          </Link>
          <Link href="/docs">Docs</Link>
          <a href={repository} className="inline-flex items-center gap-1">
            GitHub <ArrowUpRight size={15} aria-hidden />
          </a>
          <ThemeToggle />
        </nav>
      </header>
      <main className="wrap">
        <h1>Find across 100,000 rows</h1>
        <Comparison>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-3 text-[13px] font-medium sm:gap-x-6 sm:text-sm">
            <Link
              href="/docs"
              className={cn(
                buttonVariants({ size: "lg" }),
                "h-10 gap-3 px-3 text-[13px] sm:px-4 sm:text-sm",
              )}
            >
              Get started <ArrowRight size={16} aria-hidden />
            </Link>
            <Link
              className="text-fd-muted-foreground hover:text-fd-foreground"
              href="/docs/core"
            >
              Core API
            </Link>
            <Link
              className="text-fd-muted-foreground hover:text-fd-foreground"
              href="/docs/browser-support"
            >
              Browser support
            </Link>
          </div>
        </Comparison>
        <section className="mt-12 max-w-3xl border-t pt-8">
          <h2 className="text-2xl font-semibold tracking-tight">Install</h2>
          <p className="mt-2 text-fd-muted-foreground">
            Pick your framework, then copy this prompt into your agent.
          </p>
          <InstallPrompt />
          <p className="text-sm text-fd-muted-foreground">
            Or install it yourself:{" "}
            <code className="text-fd-foreground">npm install find-layer</code>
          </p>
        </section>
      </main>
    </div>
  )
}
