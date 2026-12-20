"use client"

import * as React from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent } from "@/components/ui/tabs"
import { examples, type Example } from "@/components/comparison-data"
import { cn } from "@/lib/utils"
import { Install } from "../_components/install"
import type { ListView } from "../_components/mount-list"
import {
  countMatches,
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

export function Workbench() {
  const [name, setName] = React.useState("Chat")
  const example = examples.find((item) => item.name === name)!
  const find = useFindName()

  return (
    <div className="lab flex min-h-dvh flex-col lg:h-dvh lg:min-h-[620px]">
      <Header />
      <Tabs
        value={name}
        onValueChange={setName}
        className="min-h-0 flex-1 gap-0 lg:grid lg:grid-cols-[340px_minmax(0,1fr)] xl:grid-cols-[400px_minmax(0,1fr)] 2xl:grid-cols-[460px_minmax(0,1fr)]"
      >
        <div className="contents lg:flex lg:min-h-0 lg:flex-col lg:overflow-y-auto lg:p-6 lg:pt-8">
          <div className="px-5 pt-6 sm:px-6 lg:p-0">
            <h1 className="text-[28px] leading-[1.12] font-semibold tracking-[-0.035em] text-balance xl:text-[34px]">
              Make {find} reach every row in a virtual list
            </h1>
            <p className="mt-3 text-[15px] leading-relaxed text-pretty text-(--subtle) xl:text-base">
              Virtual lists only draw the rows you see, so your browser can’t
              find the rest.{" "}
              <span className="whitespace-nowrap" translate="no">
                find-layer
              </span>{" "}
              is a JavaScript library that puts every row’s text within its
              reach.
            </p>
          </div>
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
            className="order-last border-t p-5 sm:px-6 lg:mt-auto lg:border-0 2xl:mt-6 lg:p-0 lg:pt-8"
          >
            <Install />
            <Button
              className="mt-3 h-11 w-full"
              nativeButton={false}
              role="link"
              render={<Link href="/docs" />}
            >
              Get started
            </Button>
          </section>
        </div>
        <div className="mt-5 flex min-h-0 min-w-0 flex-col border-t lg:mt-0 lg:border-s lg:border-t-0">
          <div className="flex shrink-0 items-center justify-between gap-3 border-b px-5 py-2">
            <ExampleTabs />
            <p className="text-[13px] text-(--subtle) max-sm:hidden">
              The same {format(example.count)} {example.unit} in both lists
            </p>
          </div>
          <TabsContent
            key={example.name}
            value={example.name}
            tabIndex={-1}
            className="grid min-h-0 flex-1 md:grid-cols-2"
          >
            <Panes example={example} />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  )
}

function Panes({ example }: { example: Example }) {
  const [plain, setPlain] = React.useState<ListView | null>(null)
  const [layer, setLayer] = React.useState<ListView | null>(null)
  const [hasRevealed, setHasRevealed] = React.useState(false)
  const reaches = useReachesHiddenRows()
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
      >
        <DemoList
          example={example}
          hasLayer={false}
          view={plain}
          onView={setPlain}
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
      >
        <DemoList
          example={example}
          hasLayer
          view={layer}
          onView={setLayer}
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
  className,
  children,
}: {
  title: string
  reach: string
  result?: string
  isFull?: boolean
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
          role="status"
          className={cn(
            "mt-0.5 truncate text-sm tabular-nums",
            isFull ? "text-foreground" : "text-(--subtle)",
          )}
        >
          {result ?? reach}
        </p>
      </div>
      {children}
    </section>
  )
}
