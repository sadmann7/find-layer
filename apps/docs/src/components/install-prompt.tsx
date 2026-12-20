"use client"

import * as React from "react"
import { Dialog } from "@base-ui/react/dialog"
import { Check, Copy, X } from "lucide-react"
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
  const [preview, setPreview] = React.useState<"view" | "copy" | null>(null)
  const copyButton = React.useRef<HTMLButtonElement>(null)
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
          <Dialog.Root
            open={preview !== null}
            onOpenChange={(open) => setPreview(open ? "view" : null)}
          >
            <PromptPreview
              prompt={prompt}
              isManual={preview === "copy"}
              copyButton={copyButton}
            />
          </Dialog.Root>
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
            className="min-w-28 hover:bg-fd-muted data-[size=default]:h-9 pointer-coarse:data-[size=default]:h-11"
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
          ref={copyButton}
          onError={isCompact ? () => setPreview("copy") : undefined}
        />
      </div>
      {!isCompact && (
        <p
          translate="no"
          className="p-4 text-sm leading-6 whitespace-pre-wrap wrap-anywhere select-all"
        >
          {prompt.text}
        </p>
      )}
    </div>
  )
}

function PromptPreview({
  prompt,
  isManual,
  copyButton,
}: {
  prompt: (typeof installPrompts)[number]
  isManual: boolean
  copyButton: React.RefObject<HTMLButtonElement | null>
}) {
  const field = React.useRef<HTMLTextAreaElement>(null)
  return (
    <>
      <Dialog.Trigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="-me-2 text-fd-muted-foreground"
          />
        }
      >
        View prompt
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/45" />
        <Dialog.Popup
          initialFocus={isManual ? field : undefined}
          finalFocus={isManual ? copyButton : undefined}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[min(36rem,100%-2rem)] -translate-1/2 flex-col gap-4 rounded-2xl border bg-background p-5 text-foreground shadow-xl"
        >
          <div className="flex items-center justify-between gap-2">
            <Dialog.Title className="font-semibold tracking-tight">
              {prompt.name} install prompt
            </Dialog.Title>
            <Dialog.Close
              aria-label="Close"
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  className="-me-2 pointer-coarse:size-11"
                />
              }
            >
              <X aria-hidden />
            </Dialog.Close>
          </div>
          <textarea
            ref={field}
            aria-label="Prompt"
            translate="no"
            readOnly
            value={prompt.text}
            rows={14}
            onFocus={(event) => event.currentTarget.select()}
            className="field-sizing-content min-h-0 w-full resize-none rounded-lg border bg-fd-card p-3 text-sm leading-6 wrap-anywhere outline-offset-2 pointer-coarse:text-base"
          />
          {isManual ? (
            <Dialog.Description className="text-sm text-fd-muted-foreground">
              Clipboard access is unavailable. Copy the selected prompt
              manually.
            </Dialog.Description>
          ) : (
            <CopyPrompt
              text={prompt.text}
              onError={() => {
                field.current?.focus()
                field.current?.select()
              }}
            />
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </>
  )
}

function CopyPrompt({
  text,
  onError,
  ref,
}: {
  text: string
  onError?: () => void
  ref?: React.Ref<HTMLButtonElement>
}) {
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
      onError?.()
    }
  }

  return (
    <Button
      ref={ref}
      type="button"
      aria-live="polite"
      onClick={onCopy}
      size="lg"
      className="min-w-32 pointer-coarse:min-h-11"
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
