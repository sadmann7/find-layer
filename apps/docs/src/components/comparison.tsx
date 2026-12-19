"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import { Check, Copy, Moon, RotateCcw, Sun } from "lucide-react"
import { createTextLayer } from "find-layer"
import { Button } from "@/components/ui/button"
import {
  makeRows,
  plantedTokens,
} from "../../../../packages/find-layer/site/data"

const count = 100_000
const rowHeight = 38
const term = plantedTokens(count).find(({ rows }) => rows.length === 3)!.token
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
      className="-me-2 [&_svg]:size-[18px]"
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
    context.fillText(term, 0, 28)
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
      setStatus("Copy unavailable. Type the word in the find bar.")
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="ms-0.5 h-auto gap-[7px] rounded-[5px] bg-[#ffdf77] px-2 py-[3px] align-middle text-[#261b03] hover:bg-[#ffd24c] hover:text-[#261b03] dark:hover:bg-[#ffd24c] [&_svg]:size-3.5"
        aria-label={`Copy search term ${term}`}
        onClick={onCopy}
      >
        <canvas
          className="h-5 w-[77px]"
          ref={canvas}
          aria-hidden
          width={154}
          height={40}
        />
        {status === "Copied" ? (
          <Check size={14} aria-hidden />
        ) : (
          <Copy size={14} aria-hidden />
        )}
      </Button>
      <span
        role="status"
        className={status === "Copied" ? "sr-only" : "text-sm"}
      >
        {status}
      </span>
    </>
  )
}

export function Comparison({ children }: { children: React.ReactNode }) {
  const plain = React.useRef<HTMLDivElement>(null)
  const enhanced = React.useRef<HTMLDivElement>(null)
  const [isUnsupported, setIsUnsupported] = React.useState(false)

  React.useEffect(() => {
    const rows = makeRows(count).map(({ id, customer, note }) => [
      id,
      customer,
      note.slice(note.lastIndexOf(" ") + 1),
    ])
    const getText = (index: number) => rows[index]
    const left = mountList(plain.current!, getText, false)
    const right = mountList(enhanced.current!, getText, true)
    setIsUnsupported(!right.layer?.reachesHiddenRows)
    return () => {
      left.destroy()
      right.destroy()
    }
  }, [])

  function onReset() {
    plain.current?.scrollTo(0, 0)
    enhanced.current?.scrollTo(0, 0)
  }

  return (
    <>
      <p className="intro" role="status">
        Both virtual lists show the same invoices.{" "}
        {isUnsupported
          ? "This browser can only search visible rows in either list."
          : "With find-layer, your browser can find rows offscreen."}
      </p>
      {!isUnsupported && (
        <div className="instructions">
          <span>
            Press <kbd>⌘</kbd> <kbd>F</kbd> or <kbd>Ctrl</kbd> <kbd>F</kbd> and
            search for <SearchTerm />
          </span>
          <span>
            Press <kbd>Enter</kbd> to cycle through three matches.
          </span>
        </div>
      )}
      <div
        className="comparison"
        style={{ "--row": `${rowHeight}px` } as React.CSSProperties}
      >
        <InvoiceList ref={plain} />
        <InvoiceList ref={enhanced} hasLayer canSearchAll={!isUnsupported} />
      </div>
      <div className="reset">
        {children}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-me-2 text-[13px] text-fd-muted-foreground max-[820px]:self-end"
          onClick={onReset}
        >
          <RotateCcw size={14} aria-hidden />
          Reset lists
        </Button>
      </div>
    </>
  )
}

function InvoiceList({
  ref,
  hasLayer = false,
  canSearchAll = false,
}: {
  ref: React.Ref<HTMLDivElement>
  hasLayer?: boolean
  canSearchAll?: boolean
}) {
  const label = hasLayer ? "With find-layer" : "Without find-layer"
  return (
    <section className="invoices">
      <div className="list-heading">
        <h2>{label}</h2>
        <span>
          {canSearchAll ? "All rows searchable" : "Visible rows only"}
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
  hasLayer: boolean,
) {
  const track = viewport.firstElementChild as HTMLElement
  const range = viewport.nextElementSibling as HTMLElement
  const drawn = new Map<number, HTMLElement>()
  const layer = hasLayer
    ? createTextLayer({
        container: track,
        scrollElement: viewport,
        count,
        rowHeight,
        columns,
        getText,
        ariaHidden: true,
      })
    : undefined

  function render() {
    const first = Math.max(0, Math.floor(viewport.scrollTop / rowHeight))
    const end = Math.min(
      count,
      Math.ceil((viewport.scrollTop + viewport.clientHeight) / rowHeight),
    )
    range.textContent = `Rows ${format.format(first + 1)}–${format.format(end)} of 100,000`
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
      row.dataset.customer = String(i % 8)
      const cells = getText(i)
      if (hasLayer) row.setAttribute("aria-label", cells.join(", "))
      else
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
    layer,
    destroy() {
      observer.disconnect()
      viewport.removeEventListener("scroll", render)
      layer?.destroy()
      for (const row of drawn.values()) row.remove()
    },
  }
}
