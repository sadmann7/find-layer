"use client"

import * as React from "react"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { examples, type Example } from "@/components/comparison-data"
import { mountList, type ListView } from "@/components/comparison-list"
import {
  FindSteps,
  TermButton,
  useReachesHiddenRows,
} from "@/components/find-steps"
import { ReachStrip, STRIP_CELLS } from "@/components/reach-strip"
import { focusRing } from "@/lib/focus-ring"
import { cn } from "@/lib/utils"

const number = new Intl.NumberFormat("en-US")
const format = (value: number) => number.format(value)

interface ComparisonProps {
  intro: React.ReactNode
  install: React.ReactNode
}

export function Comparison({ intro, install }: ComparisonProps) {
  const [name, setName] = React.useState("Chat")
  const example = examples.find((item) => item.name === name)!
  const unitPerCell = example.count / STRIP_CELLS

  return (
    <Tabs
      value={name}
      onValueChange={setName}
      className="min-h-0 flex-1 gap-0 lg:grid lg:grid-cols-[340px_minmax(0,1fr)] xl:grid-cols-[400px_minmax(0,1fr)] 2xl:grid-cols-[460px_minmax(0,1fr)]"
    >
      <div className="contents lg:flex lg:min-h-0 lg:flex-col lg:overflow-y-auto lg:p-6 lg:pt-8">
        {intro}
        <section
          id="demo"
          aria-label="Try it"
          className="px-5 pt-5 sm:px-6 lg:px-0 lg:pt-8"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h2 className="text-[17px] font-semibold tracking-tight">
              Try it: search for
            </h2>
            <TermButton key={example.term} term={example.term} />
          </div>
          <FindSteps className="mt-3 text-sm leading-[1.7] text-pretty text-(--subtle)" />
        </section>
        <section
          aria-label="Install"
          className="order-last border-t p-5 sm:px-6 lg:mt-auto lg:border-0 lg:p-0 lg:pt-8 2xl:mt-6"
        >
          {install}
        </section>
      </div>
      <div className="mt-5 flex min-h-0 min-w-0 flex-col border-t lg:mt-0 lg:border-s lg:border-t-0">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-5 gap-y-2 border-b px-5 py-2">
          <TabsList
            aria-label="Example"
            activateOnFocus
            className="pointer-coarse:group-data-horizontal/tabs:h-auto"
          >
            {examples.map(({ name }) => (
              <TabsTrigger
                key={name}
                value={name}
                className={cn(
                  "px-3 text-(--subtle) pointer-coarse:min-h-11 dark:text-(--subtle)",
                  focusRing,
                )}
              >
                {name}
              </TabsTrigger>
            ))}
          </TabsList>
          <Legend
            unit={
              unitPerCell === 1
                ? `a ${example.unit.slice(0, -1)}`
                : `${format(unitPerCell)} ${example.unit}`
            }
          />
        </div>
        {/* WebKit restyles every message when its panel becomes the last child. */}
        <div className="contents">
          <TabsContent
            key={example.name}
            value={example.name}
            tabIndex={-1}
            className="grid min-h-0 flex-1 md:grid-cols-2"
          >
            <Panes example={example} />
          </TabsContent>
        </div>
      </div>
    </Tabs>
  )
}

function Legend({ unit }: { unit: string }) {
  const reaches = useReachesHiddenRows()
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-(--subtle)">
      <li>Each square is {unit}</li>
      <Swatch className="bg-foreground">On screen</Swatch>
      {reaches && <Swatch className="bg-foreground/40">Find reaches it</Swatch>}
      <Swatch className="bg-[#ffd24c] ring-1 ring-[#8a6500] dark:ring-[#ffd24c]">
        Has the word
      </Swatch>
    </ul>
  )
}

function Swatch({
  className,
  children,
}: {
  className: string
  children: React.ReactNode
}) {
  return (
    <li className="flex items-center gap-1.5">
      <span className={cn("size-2.5 rounded-[2px]", className)} aria-hidden />
      {children}
    </li>
  )
}

function Panes({ example }: { example: Example }) {
  const [plain, setPlain] = React.useState<ListView | null>(null)
  const [layer, setLayer] = React.useState<ListView | null>(null)
  const [hasRevealed, setHasRevealed] = React.useState(false)
  const reaches = useReachesHiddenRows()
  const scrollPlain = React.useRef<(row: number) => void>(null)
  const scrollLayer = React.useRef<(row: number) => void>(null)
  const found = getFoundRow(example, layer, hasRevealed)
  const total = example.matches.length
  const drawn = plain ? format(plain.end - plain.first) : "a few"
  const layerDrawn = layer ? format(layer.end - layer.first) : "a few"

  return (
    <>
      <Pane
        title="Without find-layer"
        reach={`Find can reach ${drawn} of ${format(example.count)} ${example.unit}`}
        result={
          found === undefined
            ? undefined
            : `${countMatches(example, plain)} of ${total} matches in reach`
        }
        className="max-md:order-last max-md:border-t md:border-e"
        strip={
          <ReachStrip
            example={example}
            view={plain}
            isFull={false}
            onPick={(row) => scrollPlain.current?.(row)}
          />
        }
      >
        <DemoList
          example={example}
          hasLayer={false}
          view={plain}
          onView={setPlain}
          scrollRef={scrollPlain}
          className="h-[230px] md:h-[420px] lg:h-auto lg:flex-1"
        />
      </Pane>
      <Pane
        title="With find-layer"
        reach={
          reaches
            ? `Find can reach all ${format(example.count)} ${example.unit}`
            : `Find can reach ${layerDrawn} of ${format(example.count)} ${example.unit}`
        }
        result={
          found === undefined
            ? undefined
            : `Jumped to ${example.unit.slice(0, -1)} ${format(found + 1)}`
        }
        isFull
        strip={
          <ReachStrip
            example={example}
            view={layer}
            isFull={reaches}
            onPick={(row) => {
              setHasRevealed(false)
              scrollLayer.current?.(row)
            }}
          />
        }
      >
        <DemoList
          example={example}
          hasLayer
          view={layer}
          onView={setLayer}
          scrollRef={scrollLayer}
          onReveal={() => setHasRevealed(true)}
          onBrowse={() => setHasRevealed(false)}
          className="h-[230px] md:h-[420px] lg:h-auto lg:flex-1"
        />
      </Pane>
    </>
  )
}

function Pane({
  title,
  reach,
  result,
  isFull = false,
  strip,
  className,
  children,
}: {
  title: string
  reach: string
  result?: string
  isFull?: boolean
  strip: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  return (
    <section
      aria-label={title}
      className={cn("flex min-h-0 min-w-0 flex-col", className)}
    >
      <div className="shrink-0 border-b px-5 py-3">
        <h3 className="text-[15px] font-semibold tracking-tight">{title}</h3>
        <p
          className={cn(
            "mt-0.5 truncate text-sm tabular-nums",
            isFull ? "text-foreground" : "text-(--subtle)",
          )}
        >
          <span hidden={result !== undefined}>{reach}</span>
          <span role="status">{result}</span>
        </p>
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="w-7 shrink-0 border-e p-1.5 sm:w-9 sm:p-2">{strip}</div>
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
    </section>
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

function DemoList({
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
      onView: (next) => onViewChange(next),
      onRevealSample: hasLayer ? () => onRowReveal() : undefined,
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
      className={cn(
        "@container flex min-h-0 flex-col [--pad:20px]",
        example.name === "Invoices"
          ? "[--columns:35cqw_34cqw_1fr]"
          : "[--columns:10ch_7ch_1fr]",
        className,
      )}
      data-example={example.name}
    >
      {example.fields && (
        <div
          className="grid shrink-0 grid-cols-(--columns) border-b py-2 ps-(--pad) text-xs font-medium text-(--subtle)"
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
            "viewport relative h-full overflow-y-scroll overscroll-contain outline-none [overflow-anchor:none] [scrollbar-width:thin] [--row-line:color-mix(in_srgb,var(--color-fd-border)_65%,transparent)] focus-visible:inset-ring-2 focus-visible:inset-ring-ring",
            example.rowHeight && example.name !== "Invoices"
              ? "font-mono text-[13px]"
              : "font-sans text-sm",
            example.name === "Invoices" && "tabular-nums",
            example.rowHeight
              ? "max-h-[round(down,100%,var(--row))] leading-(--row)"
              : "leading-5",
          )}
          role="list"
          tabIndex={0}
          onWheel={onBrowse}
          onPointerDown={onBrowse}
          onKeyDown={(event) => {
            if (event.key !== "Tab" && !event.ctrlKey && !event.metaKey)
              onBrowse?.()
          }}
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
          <div className="track relative">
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

function countMatches(example: Example, view: ListView | null) {
  if (!view) return 0
  return example.matches.filter((row) => row >= view.first && row < view.end)
    .length
}

function getFoundRow(
  example: Example,
  view: ListView | null,
  hasRevealed: boolean,
) {
  if (!view || !hasRevealed) return
  return example.matches.find((row) => row >= view.first && row < view.end)
}
