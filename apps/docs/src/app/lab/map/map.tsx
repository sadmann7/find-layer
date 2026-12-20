"use client"

import * as React from "react"
import Link from "next/link"
import { useTheme } from "next-themes"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { examples, type Example } from "@/components/comparison-data"
import { cn } from "@/lib/utils"
import { Install } from "../_components/install"
import type { ListView } from "../_components/mount-list"
import {
  DemoList,
  ExampleTabs,
  FindSteps,
  format,
  getFoundRow,
  Header,
  TermButton,
  useFindName,
  useReachesHiddenRows,
} from "../_components/shared"

const CELLS = 1_000

export function Map() {
  const [name, setName] = React.useState("Chat")
  const example = examples.find((item) => item.name === name)!
  const find = useFindName()

  return (
    <div className="lab">
      <div className="flex flex-col lg:h-dvh lg:max-h-[1080px] lg:min-h-[660px]">
        <Header className="max-w-[1480px]" />
        <Tabs
          value={name}
          onValueChange={setName}
          className="mx-auto min-h-0 w-full max-w-[1480px] flex-1 gap-0 px-5 pt-6 pb-6 sm:px-6 lg:pt-8"
        >
          <div className="grid items-end gap-4 lg:grid-cols-2 lg:gap-5">
            <div>
              <h1 className="max-w-[22ch] text-[30px] leading-[1.08] font-semibold tracking-[-0.04em] text-balance sm:text-[38px] xl:text-[42px]">
                {find} only sees the rows your virtual list has drawn
              </h1>
            </div>
            <div className="max-w-[54ch] lg:pb-1">
              <p className="text-base leading-relaxed text-pretty text-(--subtle)">
                <span className="whitespace-nowrap" translate="no">
                find-layer
              </span> is a JavaScript library
                that puts every row’s text in the page, so your browser’s own
                Find reaches all of them.
              </p>
              <div className="mt-3 flex gap-2">
                <Button
                  className="h-9 px-3.5 pointer-coarse:h-11"
                  nativeButton={false}
                  role="link"
                  render={<Link href="/docs" />}
                >
                  Get started
                </Button>
                <Button
                  variant="ghost"
                  className="h-9 px-3.5 pointer-coarse:h-11"
                  nativeButton={false}
                  render={<a href="#install" />}
                  role="link"
                >
                  Install
                </Button>
              </div>
            </div>
          </div>
          <section
            id="demo"
            aria-label="Try it"
            className="mt-5 flex flex-wrap lg:mt-6 items-center gap-x-3 gap-y-3 border-t pt-4 sm:gap-x-4"
          >
            <ExampleTabs />
            <TermButton key={example.term} term={example.term} />
            <FindSteps className="text-sm leading-[1.7] text-(--subtle) max-lg:w-full" />
          </section>
          <TabsContent
            key={example.name}
            value={example.name}
            tabIndex={-1}
            className="mt-4 min-h-0"
          >
            <Reach example={example} />
          </TabsContent>
        </Tabs>
      </div>
      <section
        id="install"
        aria-labelledby="install-title"
        className="border-t bg-card"
      >
        <div className="mx-auto grid max-w-[1480px] items-center gap-6 px-5 py-10 sm:px-6 md:grid-cols-2 md:gap-12">
          <div>
            <h2
              id="install-title"
              className="text-xl font-semibold tracking-tight"
            >
              Add it to the list you already have
            </h2>
            <p className="mt-2 max-w-[52ch] text-[15px] leading-relaxed text-pretty text-(--subtle)">
              Use it with TanStack Virtual, virtua, react-window or your own
              list. It has bindings for React, Vue, Svelte, Solid and Angular,
              and no runtime dependencies.
            </p>
          </div>
          <Install />
        </div>
      </section>
    </div>
  )
}

function Reach({ example }: { example: Example }) {
  const [plain, setPlain] = React.useState<ListView | null>(null)
  const [layer, setLayer] = React.useState<ListView | null>(null)
  const [hasRevealed, setHasRevealed] = React.useState(false)
  const scrollPlain = React.useRef<(row: number) => void>(null)
  const scrollLayer = React.useRef<(row: number) => void>(null)
  const reaches = useReachesHiddenRows()
  const found = getFoundRow(example, layer, hasRevealed)
  const count = format(example.count)
  const perCell = example.count / CELLS

  const plainMap = (
    <RowMap
      example={example}
      view={plain}
      isFull={false}
      onPick={(row) => scrollPlain.current?.(row)}
    />
  )
  const layerMap = (
    <RowMap
      example={example}
      view={layer}
      isFull={reaches}
      onPick={(row) => {
        setHasRevealed(false)
        scrollLayer.current?.(row)
      }}
    />
  )

  return (
    <div className="grid h-full min-h-0 grid-cols-2 gap-x-4 gap-y-4 lg:grid-cols-[minmax(0,1fr)_clamp(150px,16vw,260px)_clamp(150px,16vw,260px)_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)_auto] lg:gap-x-5 lg:gap-y-3">
      <Heading
        title="Without find-layer"
        className="lg:col-span-2 lg:text-end"
        result={
          plain
            ? `Find can reach ${format(plain.end - plain.first)} of ${count} ${example.unit}`
            : "\u00a0"
        }
      />
      <Heading
        title="With find-layer"
        className="lg:col-span-2"
        result={
          found === undefined
            ? reaches
              ? `Find can reach all ${count} ${example.unit}`
              : "This browser can only reach rows on screen"
            : `Found ${example.unit.slice(0, -1)} ${format(found + 1)} of ${count}`
        }
      />
      <div className="h-[170px] sm:h-[220px] lg:order-2 lg:h-auto lg:min-h-0">
        {plainMap}
      </div>
      <div className="h-[170px] sm:h-[220px] lg:order-3 lg:h-auto lg:min-h-0">
        {layerMap}
      </div>
      <ul className="col-span-2 flex flex-wrap max-lg:order-1 gap-x-5 gap-y-1 text-[13px] text-(--subtle) lg:order-5 lg:col-span-4 lg:justify-center">
        <li>
          Each square is{" "}
          {perCell === 1
            ? "a message"
            : `${format(perCell)} ${example.unit}`}
          <span className="pointer-coarse:hidden">. Click one to go there.</span>
        </li>
        <Legend className="bg-foreground">On screen</Legend>
        {reaches && (
          <Legend className="bg-foreground/40">
            Offscreen, but Find reaches it
          </Legend>
        )}
        <Legend className="border border-foreground/30">
          Find can’t reach it
        </Legend>
        <Legend className="bg-[#ffd24c] ring-1 ring-[#8a6500] dark:ring-[#ffd24c]">
          Has the word
        </Legend>
      </ul>
      <List className="max-lg:order-2 lg:order-1" label="Without find-layer">
        <DemoList
          example={example}
          hasLayer={false}
          view={plain}
          onView={setPlain}
          scrollRef={scrollPlain}
          className="h-[240px] lg:h-full"
        />
      </List>
      <List className="max-lg:order-1 lg:order-4" label="With find-layer">
        <DemoList
          example={example}
          hasLayer
          view={layer}
          onView={setLayer}
          onReveal={() => setHasRevealed(true)}
          onBrowse={() => setHasRevealed(false)}
          scrollRef={scrollLayer}
          className="h-[240px] lg:h-full"
        />
      </List>
    </div>
  )
}

function Heading({
  title,
  result,
  className,
}: {
  title: string
  result: string
  className?: string
}) {
  return (
    <div className={cn("max-lg:self-end", className)}>
      <h2 className="text-[15px] font-semibold tracking-tight">{title}</h2>
      <p role="status" className="text-sm text-(--subtle) tabular-nums">
        {result}
      </p>
    </div>
  )
}

function List({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <section
      aria-label={label}
      className={cn(
        "min-h-0 min-w-0 overflow-hidden rounded-lg border max-lg:col-span-2",
        className,
      )}
    >
      <p className="border-b px-5 py-2 text-sm font-medium lg:hidden">
        {label}
      </p>
      {children}
    </section>
  )
}

function Legend({
  className,
  children,
}: {
  className: string
  children: React.ReactNode
}) {
  return (
    <li className="flex items-center gap-2">
      <span className={cn("size-2.5 rounded-[2px]", className)} aria-hidden />
      {children}
    </li>
  )
}

function RowMap({
  example,
  view,
  isFull,
  onPick,
}: {
  example: Example
  view: ListView | null
  isFull: boolean
  onPick: (row: number) => void
}) {
  const canvas = React.useRef<HTMLCanvasElement>(null)
  const { resolvedTheme } = useTheme()
  const isDark = resolvedTheme === "dark"
  const perCell = example.count / CELLS
  const first = view ? Math.floor(view.first / perCell) : -1
  const last = view ? Math.floor((view.end - 1) / perCell) : -1

  const onDraw = React.useEffectEvent(() => {
    const element = canvas.current
    const context = element?.getContext("2d")
    if (!element || !context) return
    const { columns, cellWidth, cellHeight } = getGrid(element)
    const scale = window.devicePixelRatio || 1
    element.width = element.clientWidth * scale
    element.height = element.clientHeight * scale
    context.scale(scale, scale)
    const { color, backgroundColor } = getComputedStyle(element)
    const gap = Math.max(1.5, Math.min(cellWidth, cellHeight) * 0.24)
    const width = cellWidth - gap
    const height = cellHeight - gap
    const x = (cell: number) => (cell % columns) * cellWidth + gap / 2
    const y = (cell: number) =>
      Math.floor(cell / columns) * cellHeight + gap / 2

    context.fillStyle = color
    context.strokeStyle = color
    for (let cell = 0; cell < CELLS; cell++) {
      const isInView = cell >= first && cell <= last
      // A square stands for many rows, so only the drawn share of it is filled.
      const share =
        isFull || perCell === 1 || !view
          ? 1
          : (view.end - view.first) / perCell
      if (isInView && share < 1) {
        context.globalAlpha = 1
        context.strokeRect(x(cell) + 0.5, y(cell) + 0.5, width - 1, height - 1)
        context.fillRect(x(cell), y(cell), Math.max(2.5, width * share), height)
      } else if (isFull || isInView) {
        context.globalAlpha = isInView ? 1 : 0.4
        context.fillRect(x(cell), y(cell), width, height)
      } else {
        context.globalAlpha = 0.17
        context.strokeRect(x(cell) + 0.5, y(cell) + 0.5, width - 1, height - 1)
      }
    }

    context.globalAlpha = 1
    const grow = gap + 1
    for (const row of example.matches) {
      const cell = Math.floor(row / perCell)
      const canReach = isFull || (view && row >= view.first && row < view.end)
      const box = [
        x(cell) - grow,
        y(cell) - grow,
        width + grow * 2,
        height + grow * 2,
      ] as const
      context.lineWidth = 4
      context.strokeStyle = backgroundColor
      context.strokeRect(...box)
      context.fillStyle = canReach ? "#ffd24c" : backgroundColor
      context.fillRect(...box)
      context.lineWidth = 1.5
      context.strokeStyle = isDark ? "#ffd24c" : "#8a6500"
      context.strokeRect(...box)
    }
  })

  React.useEffect(() => {
    const observer = new ResizeObserver(() => onDraw())
    observer.observe(canvas.current!)
    return () => observer.disconnect()
  }, [])

  React.useEffect(() => {
    onDraw()
  }, [example, view, isFull, resolvedTheme])

  function onClick(event: React.MouseEvent<HTMLCanvasElement>) {
    const { columns, cellWidth, cellHeight } = getGrid(event.currentTarget)
    const box = event.currentTarget.getBoundingClientRect()
    const column = Math.floor((event.clientX - box.left) / cellWidth)
    const cell =
      Math.floor((event.clientY - box.top) / cellHeight) * columns + column
    if (column >= columns || cell >= CELLS) return
    const match = example.matches.find(
      (row) => Math.floor(row / perCell) === cell,
    )
    onPick(match ?? Math.floor(cell * perCell))
  }

  const reach = isFull
    ? `all ${format(example.count)}`
    : view
      ? format(view.end - view.first)
      : "a few"
  return (
    <canvas
      ref={canvas}
      role="img"
      aria-label={`Map of ${format(example.count)} ${example.unit}. Find can reach ${reach}.`}
      onClick={onClick}
      className="block size-full cursor-pointer bg-background"
    />
  )
}

function getGrid(element: HTMLElement) {
  const { clientWidth, clientHeight } = element
  const getSize = (columns: number) => ({
    columns,
    cellWidth: clientWidth / columns,
    cellHeight: clientHeight / (CELLS / columns),
  })
  return [10, 20, 25, 40, 50]
    .map(getSize)
    .reduce((best, size) =>
      getStretch(size) < getStretch(best) ? size : best,
    )
}

function getStretch(size: { cellWidth: number; cellHeight: number }) {
  return Math.abs(Math.log(size.cellWidth / size.cellHeight / 1.3))
}
