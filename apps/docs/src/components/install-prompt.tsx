"use client"

import * as React from "react"
import { Check, ChevronDown, Copy } from "lucide-react"
import { installPrompts } from "@/lib/install-prompts.mjs"

export function InstallPrompt() {
  const [index, setIndex] = React.useState(0)
  const prompt = installPrompts[index]

  return (
    <div className="not-prose my-5 rounded-xl border bg-fd-card text-fd-foreground">
      <div className="flex items-center justify-between gap-2 border-b p-2 text-sm font-medium">
        <div className="relative">
          <select
            aria-label="Framework"
            value={index}
            onChange={(event) => setIndex(event.target.selectedIndex)}
            className="h-9 cursor-pointer appearance-none rounded-md bg-fd-card ps-2 pe-8 hover:bg-fd-muted"
          >
            {installPrompts.map(({ name }, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </select>
          <ChevronDown
            size={14}
            aria-hidden
            className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2"
          />
        </div>
        <CopyPrompt key={prompt.name} text={prompt.text} />
      </div>
      <p className="p-4 text-sm leading-6 whitespace-pre-wrap wrap-anywhere">
        {prompt.text}
      </p>
    </div>
  )
}

function CopyPrompt({ text }: { text: string }) {
  const [status, setStatus] = React.useState("")

  React.useEffect(() => {
    if (!status) return
    const timer = window.setTimeout(() => setStatus(""), 2500)
    return () => window.clearTimeout(timer)
  }, [status])

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(text)
      setStatus("Copied")
    } catch {
      setStatus("Copy failed")
    }
  }

  return (
    <button
      type="button"
      aria-live="polite"
      onClick={onCopy}
      className="inline-flex h-9 min-w-32 items-center justify-center gap-2 rounded-md bg-fd-primary px-3 text-fd-primary-foreground hover:opacity-85"
    >
      {status === "Copied" ? (
        <Check size={15} aria-hidden />
      ) : (
        <Copy size={15} aria-hidden />
      )}
      {status || "Copy Prompt"}
    </button>
  )
}
