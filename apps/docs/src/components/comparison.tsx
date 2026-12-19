"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import { Check, Copy, Layers, Moon, RotateCcw, Rows3, Sun } from "lucide-react"
import { createTextLayer, supportsUntilFound } from "find-layer"
import { Button } from "@/components/ui/button"
import {
  makeRows,
  plantedTokens,
} from "../../../../packages/find-layer/site/data"

const count = 100_000
const rowHeight = 38
const sample = plantedTokens(count).find(({ rows }) => rows.length === 3)!
const term = sample.token
const columns = "var(--id-width) var(--customer-width) 1fr"
const format = new Intl.NumberFormat("en-US")

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  return (
    <Button
      type="button"
      aria-label="Toggle color theme"
      variant="ghost"
      size="icon"
      className="-me-2 size-11 [&_svg]:size-[18px]"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
    >
      <Sun size={18} className="dark:hidden" aria-hidden />
      <Moon size={18} className="hidden dark:block" aria-hidden />
    </Button>
  )
}

function SearchTerm() {
  const [status, setStatus] = React.useState("")
  const canvas = React.useRef<HTMLCanvasElement>(null)
  React.useEffect(() => {
    // Firefox also counts words in CSS generated content.
    const context = canvas.current?.getContext("2d")
    if (!context) return
    context.font = "600 28px monospace"
    context.fillStyle = "#261b03"
    context.fillText(term, 0, 28, context.canvas.width)
  }, [])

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
    const rows = makeRows(count).map(({ id, customer, note }) => [
      id,
      customer,
      note.slice(note.lastIndexOf(" ") + 1),
    ])
    const getText = (index: number) => rows[index]
    const left = mountList(plain.current!, getText, setHasPlainMatch)
    const right = mountList(enhanced.current!, getText, setHasLayerMatch, () =>
      setHasRevealedSample(true),
    )
    return () => {
      left.destroy()
      right.destroy()
    }
  }, [])

  function onReset() {
    setHasRevealedSample(false)
    plain.current?.scrollTo(0, 0)
    enhanced.current?.scrollTo(0, 0)
  }

  const showResults = shortcut && hasRevealedSample && hasLayerMatch
  const searchable = shortcut ? "All rows searchable" : "Visible rows only"
  const matches = sample.rows.length

  return (
    <section aria-labelledby="demo">
      <div className="demo-header">
        <h2 id="demo">Try it on {format.format(count)} rows</h2>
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
            <SearchTerm />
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
      <div
        className="comparison"
        style={{ "--row": `${rowHeight}px` } as React.CSSProperties}
      >
        <InvoiceList
          ref={plain}
          result={
            showResults ? `Found ${Number(hasPlainMatch)}` : "Visible rows only"
          }
        />
        <InvoiceList
          ref={enhanced}
          hasLayer
          result={showResults ? `Found all ${matches}` : searchable}
        />
      </div>
    </section>
  )
}

function InvoiceList({
  ref,
  hasLayer = false,
  result,
}: {
  ref: React.Ref<HTMLDivElement>
  hasLayer?: boolean
  result: string
}) {
  const label = hasLayer ? "With find-layer" : "Without find-layer"
  const Icon = hasLayer ? Layers : Rows3
  return (
    <section className="invoices" data-enhanced={hasLayer || undefined}>
      <div className="list-heading">
        <h3>
          <Icon size={17} aria-hidden />
          {label}
        </h3>
        <span role="status" aria-label={label}>
          {result}
        </span>
      </div>
      <div className="fields" aria-hidden="true">
        <span>Invoice</span>
        <span>Customer</span>
        <span>Note</span>
      </div>
      <div
        ref={ref}
        className="viewport"
        role="list"
        tabIndex={0}
        aria-label={`Invoices ${label.toLowerCase()}`}
        data-layer={hasLayer || undefined}
        data-plain={!hasLayer || undefined}
      >
        <div className="track" style={{ height: count * rowHeight }} />
      </div>
      <div className="range" aria-hidden="true" />
    </section>
  )
}

function mountList(
  viewport: HTMLElement,
  getText: (index: number) => string[],
  onMatchChange: (hasMatch: boolean) => void,
  onRevealSample?: () => void,
) {
  const track = viewport.firstElementChild as HTMLElement
  const range = viewport.nextElementSibling as HTMLElement
  const drawn = new Map<number, HTMLElement>()
  const layer = onRevealSample
    ? createTextLayer({
        container: track,
        scrollElement: viewport,
        count,
        rowHeight,
        columns,
        getText,
        ariaHidden: true,
        onReveal({ row, groupStart, groupCount }) {
          // Chromium reports the group without a row.
          if (
            sample.rows.some((index) =>
              row === undefined
                ? index >= groupStart && index < groupStart + groupCount
                : index === row,
            )
          )
            onRevealSample()
        },
      })
    : undefined

  let hasMatch = false
  function render() {
    const first = Math.max(0, Math.floor(viewport.scrollTop / rowHeight))
    const end = Math.min(
      count,
      Math.ceil((viewport.scrollTop + viewport.clientHeight) / rowHeight),
    )
    const isVisible = sample.rows.some((index) => index >= first && index < end)
    if (isVisible !== hasMatch) {
      hasMatch = isVisible
      onMatchChange(hasMatch)
    }
    const startRow = Math.max(0, Math.round(viewport.scrollTop / rowHeight))
    const endRow = Math.min(
      count,
      startRow + Math.round(viewport.clientHeight / rowHeight),
    )
    range.textContent = `Rows ${format.format(startRow + 1)}–${format.format(endRow)} of ${format.format(count)}`
    for (const [index, row] of drawn) {
      if (index >= first && index < end) continue
      row.remove()
      drawn.delete(index)
    }
    for (let i = end - 1; i >= first; i--) {
      if (drawn.has(i)) continue
      const row = document.createElement("div")
      row.className = "invoice"
      row.setAttribute("role", "listitem")
      row.setAttribute("aria-posinset", String(i + 1))
      row.setAttribute("aria-setsize", String(count))
      row.style.top = i * rowHeight + "px"
      const cells = getText(i)
      if (cells[2] === term) row.dataset.sample = ""
      row.setAttribute(
        "aria-label",
        `Invoice ${cells[0]}, customer ${cells[1]}, note ${cells[2]}`,
      )
      if (!layer)
        for (const text of cells) {
          const cell = document.createElement("span")
          cell.textContent = text
          row.append(cell)
        }
      track.insertBefore(row, drawn.get(i + 1) ?? null)
      drawn.set(i, row)
    }
  }

  const observer = new ResizeObserver(render)
  observer.observe(viewport)
  viewport.addEventListener("scroll", render, { passive: true })
  render()
  return {
    destroy() {
      observer.disconnect()
      viewport.removeEventListener("scroll", render)
      layer?.destroy()
      for (const row of drawn.values()) row.remove()
    },
  }
}
