"use client"

import * as React from "react"
import { Check, ChevronDown, Copy } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { installPrompts } from "@/lib/install-prompts.mjs"
import { cn } from "@/lib/utils"

const frameworks = installPrompts.map(({ name }, index) => ({
  label: name,
  value: index,
}))

export function InstallPrompt({ isCompact = false }: { isCompact?: boolean }) {
  const [index, setIndex] = React.useState(0)
  const [isOpen, setIsOpen] = React.useState(false)
  const id = React.useId()
  const prompt = installPrompts[index]

  return (
    <div
      className={cn(
        "not-prose",
        isCompact
          ? "agent"
          : "my-5 rounded-xl border bg-fd-card text-fd-foreground",
      )}
    >
      {isCompact && (
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold tracking-tight">
            Install with an agent
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-me-2 text-fd-muted-foreground"
            aria-expanded={isOpen}
            aria-controls={id}
            onClick={() => setIsOpen(!isOpen)}
          >
            {isOpen ? "Hide" : "View"} prompt
            <ChevronDown className={isOpen ? "rotate-180" : ""} aria-hidden />
          </Button>
        </div>
      )}
      <div
        className={cn(
          "flex items-center justify-between gap-2 text-sm font-medium",
          isCompact ? "min-[721px]:mt-2" : "border-b p-2",
        )}
      >
        <Select
          items={frameworks}
          value={index}
          onValueChange={(value) => {
            if (value !== null) setIndex(value)
          }}
        >
          <SelectTrigger
            aria-label="Framework"
            className="min-w-28 hover:bg-fd-muted data-[size=default]:h-9"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false} align="start">
            <SelectGroup>
              {frameworks.map(({ label, value }) => (
                <SelectItem
                  key={value}
                  value={value}
                  className="pointer-coarse:min-h-11"
                >
                  {label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <CopyPrompt
          key={prompt.name}
          text={prompt.text}
          onError={() => setIsOpen(true)}
        />
      </div>
      <p
        id={id}
        hidden={isCompact && !isOpen}
        translate="no"
        className={cn(
          "text-sm leading-6 whitespace-pre-wrap wrap-anywhere select-all",
          isCompact ? "mt-4" : "p-4",
        )}
      >
        {prompt.text}
      </p>
    </div>
  )
}

function CopyPrompt({ text, onError }: { text: string; onError: () => void }) {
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
      setStatus("Copy manually")
      onError()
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
      {status || "Copy prompt"}
    </Button>
  )
}
