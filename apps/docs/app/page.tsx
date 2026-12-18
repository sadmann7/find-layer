import * as React from "react"
import Link from "next/link"
import { ArrowUpRight, ArrowRight } from "lucide-react"
import { Brand, repository } from "@/components/brand"
import { Comparison, ThemeToggle } from "@/components/comparison"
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
        <p className="intro">
          Both virtual lists show the same invoices. With find-layer, your
          browser can find rows offscreen.
        </p>
        <Comparison>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-3 text-[13px] font-medium sm:gap-x-6 sm:text-sm">
            <Link
              href="/docs"
              className="inline-flex items-center gap-3 rounded-lg bg-fd-primary px-3 py-2.5 sm:px-4 text-fd-primary-foreground hover:opacity-85"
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
      </main>
    </div>
  )
}
