"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import { Check, Copy, Layers, Moon, RotateCcw, Rows3, Sun } from "lucide-react"
import { supportsUntilFound } from "find-layer"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { examples, type Example } from "@/components/comparison-data"
import { mountList } from "@/components/comparison-list"

const format = new Intl.NumberFormat("en-US")

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  return (
    <Button
      type="button"
      aria-label="Toggle color theme"
      variant="ghost"
      size="icon"
      className="-me-2 size-11"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
    >
      <Sun className="size-4.5 dark:hidden" aria-hidden />
      <Moon className="hidden size-4.5 dark:block" aria-hidden />
    </Button>
  )
}

function SearchTerm({ term }: { term: string }) {
  const [status, setStatus] = React.useState("")
  const canvas = React.useRef<HTMLCanvasElement>(null)
  React.useEffect(() => {
    // Firefox also counts words in CSS generated content.
    const context = canvas.current?.getContext("2d")
    if (!context) return
    context.font = "600 28px monospace"
    context.fillStyle = "#261b03"
    context.fillText(term, 0, 28, context.canvas.width)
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
      setStatus("Type the word manually.")
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="search-term"
        aria-label={`Copy search term ${term}`}
        onClick={onCopy}
      >
        {status === "Copied" ? <Check aria-hidden /> : <Copy aria-hidden />}
        <span aria-hidden className="min-w-11 text-left">
          {status === "Copied" ? "Copied" : "Copy"}
        </span>
        <canvas
          className="h-5 w-[68px]"
          ref={canvas}
          aria-hidden
          width={136}
          height={40}
        />
      </Button>
      <span
        role="status"
        className={!status || status === "Copied" ? "sr-only" : ""}
      >
        {status}
      </span>
    </>
  )
}

function getShortcut() {
  if (!supportsUntilFound()) return null
  return navigator.platform.startsWith("Mac") ? "⌘ F" : "Ctrl F"
}

const subscribe = () => () => {}

export function Comparison() {
  return (
    <section aria-label="Try find-layer">
      <Tabs defaultValue="Chat">
        <TabsList
          aria-label="Example"
          activateOnFocus
          className="pointer-coarse:group-data-horizontal/tabs:h-11"
        >
          {examples.map(({ name }) => (
            <TabsTrigger key={name} value={name} className="px-4">
              {name}
            </TabsTrigger>
          ))}
        </TabsList>
        {examples.map((example) => (
          <TabsContent key={example.name} value={example.name}>
            <Demo example={example} />
          </TabsContent>
        ))}
      </Tabs>
    </section>
  )
}

function Demo({ example }: { example: Example }) {
  const plain = React.useRef<HTMLDivElement>(null)
  const enhanced = React.useRef<HTMLDivElement>(null)
  const [hasPlainMatch, setHasPlainMatch] = React.useState(false)
  const [hasLayerMatch, setHasLayerMatch] = React.useState(false)
  const [hasRevealedSample, setHasRevealedSample] = React.useState(false)
  const shortcut = React.useSyncExternalStore(
    subscribe,
    getShortcut,
    () => "Ctrl F",
  )

  React.useEffect(() => {
    const getRow = example.createRows(example)
    const left = mountList(plain.current!, example, getRow, setHasPlainMatch)
    const right = mountList(
      enhanced.current!,
      example,
      getRow,
      setHasLayerMatch,
      () => setHasRevealedSample(true),
    )
    return () => {
      left()
      right()
    }
  }, [example])

  function onReset() {
    setHasRevealedSample(false)
    plain.current?.scrollTo(0, 0)
    enhanced.current?.scrollTo(0, 0)
  }

  const showResults = shortcut && hasRevealedSample && hasLayerMatch
  const searchable = shortcut ? "All rows searchable" : "Visible rows only"
  const matches = example.matches.length

  return (
    <>
      <div className="demo-header">
        <h2>
          Try it on {format.format(example.count)} {example.unit}
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-me-2 h-11 text-fd-muted-foreground"
          onClick={onReset}
        >
          <RotateCcw aria-hidden />
          Reset lists
        </Button>
      </div>
      {!shortcut ? (
        <p role="status" className="instructions">
          This browser can only search visible rows in either list.
        </p>
      ) : (
        <div className="instructions">
          <div className="sample">
            <SearchTerm term={example.term} />
          </div>
          <p className="keyboard">
            Press <kbd>{shortcut}</kbd> and paste the word. Use <kbd>Enter</kbd>{" "}
            for the next match.
          </p>
          <p className="touch">
            Tap to copy. Choose <strong>Find in Page</strong> in your browser’s
            menu, paste the word and tap the arrows to see each match.
          </p>
        </div>
      )}
      <div className="comparison">
        <ExampleList
          example={example}
          ref={plain}
          result={
            showResults ? `Found ${Number(hasPlainMatch)}` : "Visible rows only"
          }
        />
        <ExampleList
          example={example}
          ref={enhanced}
          hasLayer
          result={showResults ? `Found all ${matches}` : searchable}
        />
      </div>
    </>
  )
}

function ExampleList({
  example,
  ref,
  hasLayer = false,
  result,
}: {
  example: Example
  ref: React.Ref<HTMLDivElement>
  hasLayer?: boolean
  result: string
}) {
  const label = hasLayer ? "With find-layer" : "Without find-layer"
  const Icon = hasLayer ? Layers : Rows3
  return (
    <section
      className="example"
      data-example={example.name}
      style={
        example.rowHeight !== "auto"
          ? ({ "--row": `${example.rowHeight}px` } as React.CSSProperties)
          : undefined
      }
      data-enhanced={hasLayer || undefined}
    >
      <div className="list-heading">
        <h3>
          <Icon size={17} aria-hidden />
          {label}
        </h3>
        <span role="status" aria-label={label}>
          {result}
        </span>
      </div>
      {example.fields && (
        <div className="fields" aria-hidden="true">
          {example.fields.map((field) => (
            <span key={field}>{field}</span>
          ))}
        </div>
      )}
      <div
        ref={ref}
        className="viewport"
        role="list"
        tabIndex={0}
        aria-label={`${example.name} ${label.toLowerCase()}`}
        data-layer={hasLayer || undefined}
        data-plain={!hasLayer || undefined}
      >
        <div className="track" />
      </div>
      <div className="range" aria-hidden="true" />
    </section>
  )
}
