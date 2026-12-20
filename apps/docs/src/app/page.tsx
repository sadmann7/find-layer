import * as React from "react"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { Brand, repository } from "@/components/brand"
import { Comparison, ThemeToggle } from "@/components/comparison"
import { GitHubIcon } from "@/components/github-icon"
import { InstallPrompt } from "@/components/install-prompt"
import { InstallCommand } from "@/components/package-manager-tabs"
import { Button } from "@/components/ui/button"
import "./home.css"

export default function Home() {
  return (
    <div className="home">
      <header className="border-b">
        <nav
          className="wrap flex h-16 items-center gap-6 text-sm font-medium"
          aria-label="Main"
        >
          <a className="skip-link" href="#main">
            Skip to content
          </a>
          <Link href="/" className="me-auto flex">
            <Brand />
          </Link>
          <Link href="/docs">Docs</Link>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="size-11"
              aria-label="GitHub"
              nativeButton={false}
              role="link"
              render={<a href={repository} />}
            >
              <GitHubIcon className="size-4.5" />
            </Button>
            <ThemeToggle />
          </div>
        </nav>
      </header>
      <main id="main" className="wrap">
        <div className="intro">
          <div>
            <h1>Browser Find for virtual lists</h1>
            <p className="lead">
              Virtual lists only render the rows you see.{" "}
              <span translate="no">find-layer</span> is a JavaScript library
              that lets your browser search every row, even the ones offscreen.
            </p>
            <div className="guides">
              <Button
                variant="default"
                size="lg"
                nativeButton={false}
                role="link"
                render={<Link href="/docs" />}
              >
                Get started <ArrowRight aria-hidden />
              </Button>
              <Button
                variant="outline"
                size="lg"
                nativeButton={false}
                role="link"
                render={<Link href="/docs/browser-support" />}
              >
                Browser support
              </Button>
            </div>
          </div>
          <section className="install">
            <InstallPrompt isCompact />
            <InstallCommand />
          </section>
        </div>
        <Comparison />
      </main>
    </div>
  )
}
