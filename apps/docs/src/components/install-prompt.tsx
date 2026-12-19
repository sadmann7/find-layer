"use client"

import * as React from "react"
import { Check, Copy } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { installPrompts } from "@/lib/install-prompts.mjs"

const frameworks = installPrompts.map(({ name }, index) => ({
  label: name,
  value: index,
}))

export function InstallPrompt() {
  const [index, setIndex] = React.useState(0)
  const prompt = installPrompts[index]

  return (
    <div className="not-prose my-5 rounded-xl border bg-fd-card text-fd-foreground">
      <div className="flex items-center justify-between gap-2 border-b p-2 text-sm font-medium">
        <Select
          items={frameworks}
          value={index}
          onValueChange={(value) => {
            if (value !== null) setIndex(value)
          }}
        >
          <SelectTrigger
            aria-label="Framework"
            className="min-w-28 data-[size=default]:h-9"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {frameworks.map(({ label, value }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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
    <Button
      type="button"
      aria-live="polite"
      onClick={onCopy}
      size="lg"
      className="min-w-32"
    >
      {status === "Copied" ? (
        <Check size={15} aria-hidden />
      ) : (
        <Copy size={15} aria-hidden />
      )}
      {status || "Copy Prompt"}
    </Button>
  )
}
