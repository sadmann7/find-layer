"use client"

import * as React from "react"
import Link from "next/link"
import { Check, Copy, Ellipsis, EllipsisVertical } from "lucide-react"
import { supportsUntilFound } from "find-layer"
import { Button } from "@/components/ui/button"
import { focusRing } from "@/lib/focus-ring"
import { termGlyphs } from "@/lib/term-glyphs"
import { cn } from "@/lib/utils"

const subscribe = () => () => {}

export function useReachesHiddenRows() {
  return React.useSyncExternalStore(
    subscribe,
    () => supportsUntilFound(),
    () => true,
  )
}

const switchStep = (
  <>
    Then switch{" "}
    <span className="whitespace-nowrap" translate="no">
      find-layer
    </span>{" "}
    off and search again: no results. Turn it back on, then retype the last
    letter.
  </>
)

export function TermButton({
  term,
  className,
}: {
  term: string
  className?: string
}) {
  const [status, setStatus] = React.useState("")

  React.useEffect(() => {
    if (!status) return
    const timer = window.setTimeout(() => setStatus(""), 2000)
    return () => window.clearTimeout(timer)
  }, [status])

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(term)
      setStatus("Copied")
    } catch {
      setStatus("Couldn’t copy. Type it instead.")
    }
  }

  return (
    <>
      <Button
        className={cn(
          "h-9 gap-2 rounded-md bg-(--match) px-3 text-(--match-ink) transition-colors hover:bg-[#ffd24c] pointer-coarse:h-11",
          focusRing,
          className,
        )}
        aria-label={`Copy ${term}`}
        onClick={onCopy}
      >
        <TermOutline term={term} />
        {status === "Copied" ? <Check aria-hidden /> : <Copy aria-hidden />}
      </Button>
      <span
        role="status"
        className={cn(
          "text-sm tracking-normal text-(--subtle)",
          (!status || status === "Copied") && "sr-only",
        )}
      >
        {status}
      </span>
    </>
  )
}

// Find would count the word itself as text, so it's drawn as outlines.
function TermOutline({ term }: { term: string }) {
  return (
    <svg
      viewBox={`0 -1040 ${term.length * 600} 1400`}
      className="size-auto h-[1.4em] text-[15px]"
      fill="currentColor"
      aria-hidden
    >
      {Array.from(term, (letter, index) => (
        <path
          key={index}
          d={termGlyphs[letter]}
          transform={`translate(${index * 600})`}
        />
      ))}
    </svg>
  )
}

export function Key({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}) {
  return (
    <kbd
      className={cn(
        "rounded-[5px] border bg-card px-1.5 py-0.5 font-sans text-[13px] font-medium whitespace-nowrap text-foreground shadow-[0_1px_0_var(--color-fd-border)]",
        className,
      )}
    >
      {children}
    </kbd>
  )
}

export function FindShortcut() {
  return (
    <>
      <span className="in-data-[mod-key=cmd]:hidden">Ctrl</span>
      <span className="hidden in-data-[mod-key=cmd]:inline">Cmd</span>+F
    </>
  )
}

export function FindName() {
  return (
    <>
      <span className="pointer-coarse:hidden">
        <FindShortcut />
      </span>
      <span className="hidden pointer-coarse:inline">Find in page</span>
    </>
  )
}

export function FindSteps({ className }: { className?: string }) {
  return (
    <div className={className}>
      <p className="hidden in-data-[until-found=false]:block">
        This browser can only search the rows on screen, with or without
        find-layer. See{" "}
        <Link
          href="/docs/browser-support"
          className={cn("rounded-sm underline underline-offset-4", focusRing)}
        >
          browser support
        </Link>
        .
      </p>
      <div className="in-data-[until-found=false]:hidden">
        <p className="hidden in-data-[touch-browser=x]:block">
          X may not have Find. Open this page in your own browser, then search
          for it there.
        </p>
        <div className="grid *:col-start-1 *:row-start-1 in-data-[touch-browser=x]:hidden">
          <p className="shown-while-loading">
            The chat is still loading. Search once it’s ready.
          </p>
          <p className="hidden-while-loading pointer-coarse:hidden">
            Press{" "}
            <Key>
              <FindShortcut />
            </Key>{" "}
            and paste it. {switchStep}
          </p>
          <p className="hidden-while-loading hidden pointer-coarse:block">
            Copy it, open <TouchMenus /> and paste it. {switchStep}
          </p>
        </div>
      </div>
    </div>
  )
}

const touchMenus = [
  {
    menu: "your browser’s menu",
    item: "Find in page",
    icon: null,
    className: "in-data-touch-browser:hidden",
  },
  {
    menu: "Page Menu",
    item: "Find on Page",
    icon: null,
    className: "hidden in-data-[touch-browser=ios-safari]:inline",
  },
  {
    menu: "More",
    item: "Find in Page",
    icon: Ellipsis,
    className: "hidden in-data-[touch-browser=ios-chrome]:inline",
  },
  {
    menu: "More",
    item: "Find in page",
    icon: EllipsisVertical,
    className: "hidden in-data-[touch-browser=android-chrome]:inline",
  },
  {
    menu: "Menu",
    item: "Find in page",
    icon: EllipsisVertical,
    className: "hidden in-data-[touch-browser=android-firefox]:inline",
  },
]

export function TouchMenus() {
  return touchMenus.map(({ menu, item, icon: Icon, className }) => (
    <span key={className} className={className}>
      <strong className="font-medium text-foreground">{menu}</strong>
      {Icon && (
        <>
          {" "}
          <Icon className="inline size-3.5 align-[-0.18em]" aria-hidden />
        </>
      )}
      , choose <strong className="font-medium text-foreground">{item}</strong>
    </span>
  ))
}
