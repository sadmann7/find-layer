"use client"

import * as React from "react"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { chatCount, chatTerm } from "@/components/chat-data"
import { ChatDemo } from "@/components/chat-demo"
import { examples, type Example } from "@/components/comparison-data"
import { mountList, type ListView } from "@/components/comparison-list"
import { DemoPane } from "@/components/demo-pane"
import { FindSteps, TermButton } from "@/components/find-steps"
import { STRIP_CELLS } from "@/lib/before-paint"
import { focusRing } from "@/lib/focus-ring"
import { formatNumber as format } from "@/lib/format-number"
import { cn } from "@/lib/utils"

const chat = {
  name: "AI chat",
  unit: "messages",
  count: chatCount,
  term: chatTerm,
}
const demos = [chat, ...examples]
const invoiceColumns =
  "[--columns:104px_minmax(0,1fr)_92px] @min-[640px]:[--columns:1.1fr_1.5fr_1.1fr_1fr_1fr]"

interface ComparisonProps {
  intro: React.ReactNode
  install: React.ReactNode
  chatPreview: React.ReactNode
}

export function Comparison({ intro, install, chatPreview }: ComparisonProps) {
  const [name, setName] = React.useState(chat.name)
  const [hasChat, setHasChat] = React.useState(false)
  const demo = demos.find((item) => item.name === name)!
  const example = examples.find((item) => item.name === name)

  return (
    <Tabs
      value={name}
      onValueChange={setName}
      data-loading={example || hasChat ? undefined : ""}
      className="min-h-0 flex-1 gap-0 [--pad:20px] sm:[--pad:24px] lg:grid lg:grid-cols-[400px_minmax(0,1fr)] xl:grid-cols-[428px_minmax(0,1fr)] 2xl:grid-cols-[460px_minmax(0,1fr)]"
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
            <TermButton key={demo.term} term={demo.term} />
          </div>
          <FindSteps className="mt-3 text-sm leading-[1.7] text-pretty text-(--subtle)" />
        </section>
        <section
          aria-label="Install"
          className="order-last border-t p-5 sm:px-6 lg:border-0 lg:p-0 lg:pt-8"
        >
          {install}
        </section>
      </div>
      <div className="mt-5 @container flex min-h-0 min-w-0 flex-col border-t lg:mt-0 lg:border-s lg:border-t-0">
        <div className="flex shrink-0 flex-col items-start gap-y-2 border-b px-(--pad) py-2 @min-[820px]:flex-row @min-[820px]:items-center @min-[820px]:justify-between">
          <TabsList
            aria-label="Example"
            activateOnFocus
            className="pointer-coarse:group-data-horizontal/tabs:h-auto"
          >
            {demos.map(({ name }) => (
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
          <Legend unit={`${format(demo.count / STRIP_CELLS)} ${demo.unit}`} />
        </div>
        {/* WebKit restyles every message when its panel becomes the last child. */}
        <div className="contents">
          <TabsContent
            key={name}
            value={name}
            tabIndex={-1}
            className="grid min-h-0 flex-1"
          >
            {example ? (
              <ListDemo example={example} />
            ) : (
              <ChatDemo
                preview={chatPreview}
                isLoaded={hasChat}
                onLoad={() => setHasChat(true)}
              />
            )}
          </TabsContent>
        </div>
      </div>
    </Tabs>
  )
}

function Legend({ unit }: { unit: string }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] leading-5 text-(--subtle)">
      <li className="max-sm:basis-full">Each square is {unit}</li>
      <Swatch className="bg-foreground">On screen</Swatch>
      <Swatch
        className="bg-foreground/40"
        itemClassName="in-data-[until-found=false]:hidden"
      >
        Find reaches it
      </Swatch>
      <Swatch className="bg-[#ffd24c] ring-1 ring-[#8a6500] dark:ring-[#ffd24c]">
        Has the match
      </Swatch>
    </ul>
  )
}

function Swatch({
  className,
  itemClassName,
  children,
}: {
  className: string
  itemClassName?: string
  children: React.ReactNode
}) {
  return (
    <li className={cn("flex items-center gap-1.5", itemClassName)}>
      <span className={cn("size-2.5 rounded-[2px]", className)} aria-hidden />
      {children}
    </li>
  )
}

function ListDemo({ example }: { example: Example }) {
  const [isOn, setIsOn] = React.useState(true)
  const [view, setView] = React.useState<ListView | null>(null)
  const [hasRevealed, setHasRevealed] = React.useState(false)
  const list = React.useRef<ReturnType<typeof mountList>>(null)

  function onBrowse() {
    setHasRevealed(false)
  }

  return (
    <DemoPane
      title={`Sample ${example.name.toLowerCase()}`}
      unit={example.unit}
      count={example.count}
      matches={example.matches}
      view={view}
      hasRevealed={hasRevealed}
      isOn={isOn}
      onSwitch={(next) => {
        onBrowse()
        setIsOn(next)
      }}
      onPick={(row) => {
        onBrowse()
        list.current?.scrollToRow(row)
      }}
    >
      <DemoList
        example={example}
        hasLayer={isOn}
        listRef={list}
        onView={(next) =>
          setView((old) =>
            old?.first === next.first && old.end === next.end ? old : next,
          )
        }
        onReveal={() => setHasRevealed(true)}
        onBrowse={onBrowse}
      />
    </DemoPane>
  )
}

interface DemoListProps {
  example: Example
  hasLayer: boolean
  listRef: React.RefObject<ReturnType<typeof mountList> | null>
  onView: (view: ListView) => void
  onReveal: () => void
  onBrowse: () => void
}

function DemoList({
  example,
  hasLayer,
  listRef,
  onView,
  onReveal,
  onBrowse,
}: DemoListProps) {
  const viewport = React.useRef<HTMLDivElement>(null)
  const onViewChange = React.useEffectEvent(onView)
  const onRowReveal = React.useEffectEvent(onReveal)

  React.useEffect(() => {
    const element = viewport.current!
    const mounted = mountList(element, example, {
      onView: (next) => onViewChange(next),
      onRevealSample: hasLayer ? () => onRowReveal() : undefined,
    })
    listRef.current = mounted
    return () => {
      mounted.destroy()
      element.scrollTop = 0
    }
  }, [example, hasLayer, listRef])

  return (
    <div
      className={cn(
        "@container flex min-h-0 flex-1 flex-col",
        !example.fields && "[--columns:10ch_7ch_1fr]",
      )}
      data-example={example.name}
    >
      {example.fields && (
        <div
          className={cn(
            "grid shrink-0 grid-cols-(--columns) overflow-hidden border-b px-(--pad) py-2.5 text-xs font-medium text-(--subtle) [scrollbar-gutter:stable] [scrollbar-width:thin]",
            invoiceColumns,
          )}
          aria-hidden
        >
          {example.fields.map(({ key, label, isWideOnly }) => (
            <span
              key={key}
              className={cn(
                key === "amount" && "text-end",
                isWideOnly && "@max-[640px]:hidden",
              )}
            >
              {label}
            </span>
          ))}
        </div>
      )}
      <div className="relative min-h-0 flex-1 overflow-clip">
        <div
          ref={viewport}
          className={cn(
            "viewport relative h-full overflow-y-scroll overscroll-contain outline-none [overflow-anchor:none] [scrollbar-width:thin] [--row-line:color-mix(in_srgb,var(--color-fd-border)_65%,transparent)] focus-visible:inset-ring-2 focus-visible:inset-ring-ring",
            "leading-(--row)",
            example.fields
              ? cn("font-sans text-sm tabular-nums", invoiceColumns)
              : "font-mono text-[13px]",
          )}
          role="list"
          tabIndex={0}
          onWheel={onBrowse}
          onPointerDown={onBrowse}
          onKeyDown={(event) => {
            if (event.key !== "Tab" && !event.ctrlKey && !event.metaKey)
              onBrowse()
          }}
          aria-label={example.name}
          style={
            {
              "--row": `${example.rowHeight}px`,
            } as React.CSSProperties
          }
        >
          <div className="track relative">
            <div className="rows" />
          </div>
        </div>
      </div>
    </div>
  )
}
