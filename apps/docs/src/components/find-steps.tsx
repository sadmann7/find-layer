"use client"

import * as React from "react"
import Link from "next/link"
import { Check, Copy, Ellipsis, EllipsisVertical } from "lucide-react"
import { supportsUntilFound } from "find-layer"
import { Button } from "@/components/ui/button"
import { focusRing } from "@/lib/focus-ring"
import { cn } from "@/lib/utils"

const subscribe = () => () => {}

export function useModKey() {
  return React.useSyncExternalStore(
    subscribe,
    () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "Cmd" : "Ctrl"),
    () => "Ctrl",
  )
}

export function useFindName() {
  const mod = useModKey()
  const isTouch = React.useSyncExternalStore(
    subscribe,
    () => matchMedia("(pointer: coarse)").matches,
    () => false,
  )
  return isTouch ? "Find in page" : `${mod}+F`
}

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
    off and search again: no results.
  </>
)

const ADVANCE = 0.6

export function TermButton({
  term,
  className,
}: {
  term: string
  className?: string
}) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const [status, setStatus] = React.useState("")

  React.useEffect(() => {
    // Find would count the word itself as text, so it's drawn as pixels.
    function draw() {
      const element = canvas.current
      const context = element?.getContext("2d")
      if (!element || !context) return
      const size = parseFloat(getComputedStyle(element).fontSize)
      const scale = 3
      element.width = element.clientWidth * scale
      element.height = element.clientHeight * scale
      context.scale(scale, scale)
      context.font = `600 ${size}px ${getComputedStyle(element).fontFamily}`
      context.textBaseline = "middle"
      context.fillStyle = "#261b03"
      context.fillText(term, 0, element.clientHeight / 2 + 1)
    }
    draw()
    document.fonts.ready.then(draw)
  }, [term])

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
          "h-9 gap-2 rounded-md bg-(--match) px-3 text-(--match-ink) hover:bg-[#ffd24c] pointer-coarse:h-11",
          focusRing,
          className,
        )}
        aria-label={`Copy ${term}`}
        onClick={onCopy}
      >
        <canvas
          ref={canvas}
          aria-hidden
          className="h-[1.4em] font-mono text-[15px]"
          style={{ width: `${term.length * ADVANCE}em` }}
        />
        {status === "Copied" ? <Check aria-hidden /> : <Copy aria-hidden />}
      </Button>
      <span
        role="status"
        className={cn(
          "text-sm text-(--subtle)",
          (!status || status === "Copied") && "sr-only",
        )}
      >
        {status}
      </span>
    </>
  )
}

export function Key({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="rounded-[5px] border bg-card px-1.5 py-0.5 font-sans text-[13px] font-medium whitespace-nowrap text-foreground shadow-[0_1px_0_var(--color-fd-border)]">
      {children}
    </kbd>
  )
}

export function FindSteps({
  hasSwitch,
  className,
}: {
  hasSwitch: boolean
  className?: string
}) {
  const mod = useModKey()
  const reaches = useReachesHiddenRows()
  if (!reaches)
    return (
      <p role="status" className={className}>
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
    )
  return (
    <div className={className}>
      <p className="pointer-coarse:hidden">
        Press <Key>{mod}+F</Key> and paste it.{" "}
        {hasSwitch ? (
          switchStep
        ) : (
          <>
            <Key>Enter</Key> goes to the next match.
          </>
        )}
      </p>
      <TouchSteps hasSwitch={hasSwitch} />
    </div>
  )
}

type TouchBrowser =
  | "ios-safari"
  | "ios-chrome"
  | "android-chrome"
  | "android-firefox"
  | "other"

function getTouchBrowser(): TouchBrowser {
  const ua = navigator.userAgent
  const isIOS =
    /iPhone|iPad|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  if (isIOS) {
    if (/CriOS\//.test(ua)) return "ios-chrome"
    if (/FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|Ddg\//.test(ua)) return "other"
    if (/Version\//.test(ua) && /Safari\//.test(ua)) return "ios-safari"
    return "other"
  }
  if (/Android/.test(ua)) {
    if (/Firefox\//.test(ua)) return "android-firefox"
    if (/Chrome\//.test(ua) && !/EdgA\/|OPR\/|SamsungBrowser\/|; wv\)/.test(ua))
      return "android-chrome"
  }
  return "other"
}

const touchMenus = {
  "ios-safari": { menu: "Page Menu", item: "Find on Page", icon: null },
  "ios-chrome": { menu: "More", item: "Find in Page", icon: Ellipsis },
  "android-chrome": {
    menu: "More",
    item: "Find in page",
    icon: EllipsisVertical,
  },
  "android-firefox": {
    menu: "Menu",
    item: "Find in page",
    icon: EllipsisVertical,
  },
  other: { menu: "your browser’s menu", item: "Find in page", icon: null },
}

function TouchSteps({ hasSwitch }: { hasSwitch: boolean }) {
  const browser = React.useSyncExternalStore<TouchBrowser>(
    subscribe,
    getTouchBrowser,
    () => "other",
  )
  const { menu, item, icon: Icon } = touchMenus[browser]
  return (
    <p className="hidden pointer-coarse:block">
      Copy it, open{" "}
      <strong className="font-medium text-foreground">{menu}</strong>
      {Icon && (
        <>
          {" "}
          <Icon className="inline size-3.5 align-[-0.18em]" aria-hidden />
        </>
      )}
      , choose <strong className="font-medium text-foreground">{item}</strong>{" "}
      and paste it.{" "}
      {hasSwitch ? switchStep : "The arrows go to the next match."}
    </p>
  )
}

export function FindName() {
  return useFindName()
}
