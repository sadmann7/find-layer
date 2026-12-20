"use client"

import * as React from "react"
import Link from "next/link"
import { useTheme } from "next-themes"
import {
  Check,
  Copy,
  Ellipsis,
  EllipsisVertical,
  Moon,
  Sun,
} from "lucide-react"
import { supportsUntilFound } from "find-layer"
import { Brand, repository } from "@/components/brand"
import { GitHubIcon } from "@/components/github-icon"
import { Button } from "@/components/ui/button"
import { TabsList, TabsTrigger } from "@/components/ui/tabs"
import { examples, type Example } from "@/components/comparison-data"
import { cn } from "@/lib/utils"
import { mountList, type ListView } from "./mount-list"

const number = new Intl.NumberFormat("en-US")
export const format = (value: number) => number.format(value)

export const linkRing =
  "rounded-md border border-transparent outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"

export function Header({ className }: { className?: string }) {
  const { resolvedTheme, setTheme } = useTheme()
  return (
    <header className="shrink-0 border-b">
      <nav
        aria-label="Main"
        className={cn(
          "mx-auto flex h-14 w-full items-center px-5 sm:px-6",
          className,
        )}
      >
        <a
          href="#demo"
          className={cn(
            "absolute z-10 bg-background px-2 py-1 text-sm not-focus:sr-only",
            linkRing,
          )}
        >
          Skip to the demo
        </a>
        <Link
          href="/"
          className={cn(
            "-ms-1.5 me-auto flex items-center px-1.25 py-0.5 pointer-coarse:min-h-11",
            linkRing,
          )}
        >
          <Brand />
        </Link>
        <div className="-me-2 flex items-center gap-1 pointer-coarse:-me-3.5 pointer-coarse:gap-0">
          <Button
            variant="ghost"
            className="px-2 pointer-coarse:h-11 pointer-coarse:px-3.5"
            nativeButton={false}
            role="link"
            render={<Link href="/docs" />}
          >
            Docs
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="pointer-coarse:size-11"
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
            className="pointer-coarse:size-11"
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

export function ExampleTabs({ className }: { className?: string }) {
  return (
    <TabsList
      aria-label="Example"
      activateOnFocus
      className={cn(
        "pointer-coarse:group-data-horizontal/tabs:h-auto",
        className,
      )}
    >
      {examples.map(({ name }) => (
        <TabsTrigger
          key={name}
          value={name}
          className="px-3 text-(--subtle) focus-visible:outline-none dark:text-(--subtle) pointer-coarse:min-h-11"
        >
          {name}
        </TabsTrigger>
      ))}
    </TabsList>
  )
}

interface DemoListProps {
  example: Example
  hasLayer: boolean
  view: ListView | null
  onView: (view: ListView) => void
  onReveal?: () => void
  onBrowse?: () => void
  scrollRef?: React.Ref<(row: number) => void>
  className?: string
}

export function DemoList({
  example,
  hasLayer,
  view,
  onView,
  onReveal,
  onBrowse,
  scrollRef,
  className,
}: DemoListProps) {
  const viewport = React.useRef<HTMLDivElement>(null)
  const list = React.useRef<ReturnType<typeof mountList>>(null)
  const last = React.useRef("")
  const onViewChange = React.useEffectEvent((next: ListView) => {
    const key = Object.values(next).join()
    if (key === last.current) return
    last.current = key
    onView(next)
  })
  const onRowReveal = React.useEffectEvent(() => onReveal?.())

  React.useEffect(() => {
    const element = viewport.current!
    const mounted = mountList(element, example, {
      hasLayer,
      onView: (next) => onViewChange(next),
      onReveal: () => onRowReveal(),
    })
    list.current = mounted
    return () => {
      mounted.destroy()
      element.scrollTop = 0
    }
  }, [example, hasLayer])

  React.useImperativeHandle(
    scrollRef,
    () => (row: number) => list.current?.scrollToRow(row),
    [],
  )

  const label = hasLayer ? "with find-layer" : "without find-layer"
  return (
    <div
      className={cn("demo flex min-h-0 flex-col", className)}
      data-example={example.name}
    >
      {example.fields && (
        <div
          className="fields grid shrink-0 grid-cols-(--columns) border-b py-2 ps-(--pad) text-xs font-medium text-(--subtle)"
          aria-hidden
        >
          {example.fields.map((field) => (
            <span key={field}>{field}</span>
          ))}
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        <div
          ref={viewport}
          className={cn(
            "viewport h-full outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-ring",
            example.rowHeight && "max-h-[round(down,100%,var(--row))]",
          )}
          role="list"
          tabIndex={0}
          onWheel={onBrowse}
          onPointerDown={onBrowse}
          onKeyDown={onBrowse}
          aria-label={`${example.name} ${label}`}
          data-example={example.name}
          data-rows={example.rowHeight}
          data-layer={hasLayer || undefined}
          style={
            {
              "--row": example.rowHeight && `${example.rowHeight}px`,
            } as React.CSSProperties
          }
        >
          <div className="track">
            <div className="rows" />
          </div>
        </div>
        {!example.rowHeight && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-2 me-3 h-10 bg-linear-to-t from-background from-20% to-transparent" />
        )}
      </div>
      <p
        className="shrink-0 border-t px-(--pad) py-2 text-[13px] text-(--subtle) tabular-nums"
        aria-hidden
      >
        {view
          ? `Showing ${format(view.first + 1)}–${format(view.end)} of ${format(example.count)} ${example.unit}`
          : "\u00a0"}
      </p>
    </div>
  )
}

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
      setStatus("Couldn’t copy. Type the word instead.")
    }
  }

  return (
    <>
      <Button
        className={cn(
          "h-9 gap-2 rounded-md bg-(--match) px-3 text-(--match-ink) hover:bg-[#ffd24c] pointer-coarse:h-11",
          className,
        )}
        aria-label={`Copy the search word ${term}`}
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

export function FindSteps({ className }: { className?: string }) {
  const mod = useModKey()
  const reaches = useReachesHiddenRows()
  if (!reaches)
    return (
      <p role="status" className={className}>
        This browser can only search the rows on screen, in either list.
      </p>
    )
  return (
    <div className={className}>
      <p className="pointer-coarse:hidden">
        Press <Key>{mod === "Cmd" ? "⌘ F" : "Ctrl F"}</Key> and paste the word.{" "}
        <Key>Enter</Key> goes to the next match.
      </p>
      <TouchSteps />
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

function TouchSteps() {
  const browser = React.useSyncExternalStore<TouchBrowser>(
    subscribe,
    getTouchBrowser,
    () => "other",
  )
  const { menu, item, icon: Icon } = touchMenus[browser]
  return (
    <p className="hidden pointer-coarse:block">
      Copy the word, open{" "}
      <strong className="font-medium text-foreground">{menu}</strong>
      {Icon && (
        <>
          {" "}
          <Icon className="inline size-3.5 align-[-0.18em]" aria-hidden />
        </>
      )}
      , choose <strong className="font-medium text-foreground">{item}</strong>{" "}
      and paste it. The arrows go to the next match.
    </p>
  )
}

export function countMatches(example: Example, view: ListView | null) {
  if (!view) return 0
  return example.matches.filter((row) => row >= view.first && row < view.end)
    .length
}

export function getFoundRow(
  example: Example,
  view: ListView | null,
  hasRevealed: boolean,
) {
  if (!view || !hasRevealed) return
  return example.matches.find((row) => row >= view.first && row < view.end)
}
