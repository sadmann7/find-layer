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
  linkRing,
  TermButton,
  useFindName,
  useReachesHiddenRows,
} from "../_components/shared"
import { Switch as Toggle } from "../_components/switch"

interface Line {
  text: string
  only?: "on" | "off"
}

const code: Record<string, Line[]> = {
  Chat: [
    { text: "createTextLayer({", only: "on" },
    { text: "  container: track,", only: "on" },
    { text: "  scrollElement: viewport,", only: "on" },
    { text: "  count: messages.length,", only: "on" },
    { text: "  getText: (i) => messages[i],", only: "on" },
    { text: "  getRowStart: (i) => offsets[i],", only: "on" },
    { text: "  getRowSize: (i) => heights[i],", only: "on" },
    { text: "})", only: "on" },
    { text: "" },
    { text: "function drawRow(row, i) {" },
    { text: "  row.style.top = `${offsets[i]}px`" },
    { text: "  row.textContent = messages[i]", only: "off" },
    { text: "}" },
  ],
  Logs: getFixedCode("lines", 30, "10ch 7ch 1fr"),
  Invoices: getFixedCode("invoices", 38, "35% 34% 1fr"),
}

function getFixedCode(data: string, height: number, columns: string): Line[] {
  return [
    { text: "createTextLayer({", only: "on" },
    { text: "  container: track,", only: "on" },
    { text: "  scrollElement: viewport,", only: "on" },
    { text: `  count: ${data}.length,`, only: "on" },
    { text: `  getText: (i) => ${data}[i],`, only: "on" },
    { text: `  rowHeight: ${height},`, only: "on" },
    { text: `  columns: "${columns}",`, only: "on" },
    { text: "})", only: "on" },
    { text: "" },
    { text: "function drawRow(row, i) {" },
    { text: `  row.style.top = \`\${i * ${height}}px\`` },
    { text: `  row.append(...cells(${data}[i]))`, only: "off" },
    { text: "}" },
  ]
}

export function Switch() {
  const [name, setName] = React.useState("Chat")
  const [isOn, setIsOn] = React.useState(true)
  const example = examples.find((item) => item.name === name)!
  const find = useFindName()

  return (
    <div className="lab flex min-h-dvh flex-col lg:h-dvh lg:min-h-[640px]">
      <Header className="max-w-[1360px]" />
      <Tabs
        value={name}
        onValueChange={setName}
        className="mx-auto min-h-0 w-full max-w-[1360px] flex-1 gap-6 px-5 pt-6 pb-6 sm:px-6 lg:grid lg:max-h-[960px] lg:grid-cols-2 lg:gap-12 lg:pt-8 xl:gap-16 lg:[@media(max-height:720px)]:py-4"
      >
        <div className="contents lg:flex lg:min-h-0 lg:flex-col">
          <div>
            <h1 className="text-[30px] leading-[1.08] font-semibold tracking-[-0.04em] text-balance xl:text-[40px] lg:[@media(max-height:720px)]:text-[30px]">
              Let {find} reach every row of your virtual list
            </h1>
            <p className="mt-3 max-w-[56ch] text-[15px] leading-relaxed text-pretty text-(--subtle) xl:text-base">
              Virtual lists only draw the rows you see, and your browser can’t
              find the rest.{" "}
              <span className="whitespace-nowrap" translate="no">
                find-layer
              </span>{" "}
              is a JavaScript library that puts all their text in the page.
            </p>
          </div>
          <Code
            lines={code[example.name]}
            isOn={isOn}
            className="order-2 lg:order-none lg:mt-5"
          />
          <section
            aria-label="Install"
            className="order-3 flex flex-col gap-3 sm:flex-row sm:items-end lg:order-none lg:mt-auto lg:pt-4"
          >
            <Install className="min-w-0 flex-1" />
            <Button
              className="h-11 px-4"
              nativeButton={false}
              role="link"
              render={<Link href="/docs" />}
            >
              Get started
            </Button>
          </section>
        </div>
        <div
          id="demo"
          className="order-1 flex min-h-0 min-w-0 flex-col lg:order-none"
        >
          <div className="mb-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-3 sm:gap-x-4">
              <ExampleTabs />
              <TermButton key={example.term} term={example.term} />
            </div>
            <FindSteps className="text-sm leading-[1.7] text-(--subtle)" />
          </div>
          <TabsContent
            key={example.name}
            value={example.name}
            tabIndex={-1}
            className="flex min-h-0 flex-col"
          >
            <OneList example={example} isOn={isOn} onToggle={setIsOn} />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  )
}

function OneList({
  example,
  isOn,
  onToggle,
}: {
  example: Example
  isOn: boolean
  onToggle: (isOn: boolean) => void
}) {
  const [view, setView] = React.useState<ListView | null>(null)
  const [hasRevealed, setHasRevealed] = React.useState(false)
  const reaches = useReachesHiddenRows()
  const count = format(example.count)
  const found = getFoundRow(example, view, hasRevealed && isOn)
  const drawn = view ? format(view.end - view.first) : "a few"
  const isFull = isOn && reaches

  function onSwitch(next: boolean) {
    setHasRevealed(false)
    onToggle(next)
  }

  return (
    <section
      aria-label={isOn ? "With find-layer" : "Without find-layer"}
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border"
    >
      <label className="flex shrink-0 cursor-pointer items-center justify-between gap-4 border-b bg-card px-5 py-3">
        <span>
          <span className="block text-[15px] font-semibold tracking-tight">
            {isOn ? "With find-layer" : "Without find-layer"}
          </span>
          <span
            role="status"
            className="block text-sm text-(--subtle) tabular-nums"
          >
            {found !== undefined
              ? `Found ${example.unit.slice(0, -1)} ${format(found + 1)} of ${count}`
              : isFull
                ? `Find can reach all ${count} ${example.unit}`
                : `Find can reach ${drawn} of ${count} ${example.unit}, with ${countMatches(example, view)} of ${example.matches.length} matches`}
          </span>
        </span>
        <Toggle
          aria-label="Use find-layer"
          checked={isOn}
          onCheckedChange={onSwitch}
        />
      </label>
      <DemoList
        example={example}
        hasLayer={isOn}
        view={view}
        onView={setView}
        onReveal={() => setHasRevealed(true)}
        onBrowse={() => setHasRevealed(false)}
        className="h-[330px] lg:h-auto lg:flex-1"
      />
    </section>
  )
}

function Code({
  lines,
  isOn,
  className,
}: {
  lines: Line[]
  isOn: boolean
  className?: string
}) {
  return (
    <figure
      className={cn(
        "shrink-0 overflow-hidden rounded-xl border bg-card",
        className,
      )}
    >
      <figcaption className="flex items-center justify-between gap-3 border-b py-2 ps-4 pe-2 text-sm text-(--subtle)">
        The main lines the switch changes
        <Link
          href="/docs/core"
          className={cn(
            "px-2 py-0.5 font-medium text-foreground underline underline-offset-4 pointer-coarse:py-2.5",
            linkRing,
          )}
        >
          All options
        </Link>
      </figcaption>
      <pre
        className="overflow-x-auto py-2.5 font-mono text-[13px] leading-5 lg:[@media(min-height:860px)]:py-4 lg:[@media(min-height:860px)]:text-sm lg:[@media(min-height:860px)]:leading-6.5"
        translate="no"
      >
        <code className="block w-max min-w-full">
          {lines.map(({ text, only }, index) => {
            const isLive = !only || (only === "on") === isOn
            return (
              <span
                key={index}
                className={cn(
                  "block min-h-[1lh] px-4 whitespace-pre transition-colors duration-150 motion-reduce:transition-none",
                  isLive ? "text-foreground" : "text-(--subtle)",
                  only && isLive && "bg-foreground/8",
                )}
              >
                {isLive ? text : text.replace(/^(\s*)/, "$1// ")}
              </span>
            )
          })}
        </code>
      </pre>
    </figure>
  )
}
