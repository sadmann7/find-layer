"use client"

import * as React from "react"
import { Dialog } from "@base-ui/react/dialog"
import { Check, Copy, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { installPrompts } from "@/lib/install-prompts.mjs"
import { focusRing } from "@/lib/focus-ring"
import { homeTheme } from "@/lib/home-theme"
import { cn } from "@/lib/utils"

const commands = {
  npm: "npm install find-layer",
  pnpm: "pnpm add find-layer",
  yarn: "yarn add find-layer",
  bun: "bun add find-layer",
}

const frameworks = installPrompts.map(({ name }, index) => ({
  label: name,
  value: index,
}))

export function HomeInstall({ className }: { className?: string }) {
  return (
    <Tabs defaultValue="npm" className={cn("gap-1.5", className)}>
      <TabsList
        variant="line"
        aria-label="Install with"
        className="-ms-3 gap-0 max-[359px]:-ms-2.5 pointer-coarse:group-data-horizontal/tabs:h-auto"
      >
        {Object.keys(commands).map((name) => (
          <InstallTab key={name} value={name}>
            {name}
          </InstallTab>
        ))}
        <InstallTab value="prompt">Prompt</InstallTab>
      </TabsList>
      {Object.entries(commands).map(([name, command]) => (
        <TabsContent
          key={name}
          value={name}
          tabIndex={-1}
          className="flex h-11 flex-none items-center rounded-lg border bg-card ps-3.5 pe-1.5 pointer-coarse:pe-0"
        >
          <code
            className="min-w-0 flex-1 truncate font-mono text-[13px]"
            translate="no"
          >
            {command}
          </code>
          <CopyButton text={command} label="Copy command" isIcon />
        </TabsContent>
      ))}
      <TabsContent
        value="prompt"
        tabIndex={-1}
        className="flex h-11 flex-none items-center gap-2"
      >
        <InstallPrompt />
      </TabsContent>
    </Tabs>
  )
}

function InstallTab(props: React.ComponentProps<typeof TabsTrigger>) {
  return (
    <TabsTrigger
      className={cn(
        "px-2 text-[13px] text-(--subtle) dark:text-(--subtle) group-data-horizontal/tabs:after:inset-x-2 group-data-horizontal/tabs:after:bottom-0 pointer-coarse:min-h-11 max-[359px]:px-1.5",
        focusRing,
      )}
      {...props}
    />
  )
}

function InstallPrompt() {
  const [index, setIndex] = React.useState(0)
  const [isOpen, setIsOpen] = React.useState(false)
  const prompt = installPrompts[index]
  return (
    <>
      <Select
        items={frameworks}
        value={index}
        onValueChange={(value) => {
          if (value !== null) setIndex(value)
        }}
      >
        <SelectTrigger
          aria-label="Framework"
          className={cn("min-w-0 flex-1 data-[size=default]:h-11", focusRing)}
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
      <Dialog.Root open={isOpen} onOpenChange={setIsOpen}>
        <ButtonGroup aria-label="Prompt actions" className="shrink-0">
          <CopyButton
            text={prompt.text}
            label="Copy"
            subject="prompt"
            className="min-w-24 justify-start bg-clip-border pe-2.5 active:not-aria-[haspopup]:translate-y-0"
            onError={() => setIsOpen(true)}
          />
          <Dialog.Trigger
            aria-label="View prompt"
            render={
              <Button
                variant="outline"
                className={cn("h-11 bg-clip-border px-3.5", focusRing)}
              />
            }
          >
            View
          </Dialog.Trigger>
        </ButtonGroup>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/45" />
          <Dialog.Popup
            className={cn(
              homeTheme,
              "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[min(36rem,100%-2rem)] -translate-1/2 flex-col gap-4 rounded-2xl border bg-background p-5 text-foreground shadow-xl outline-none",
            )}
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
                    className={cn("-me-2 pointer-coarse:size-11", focusRing)}
                  />
                }
              >
                <X aria-hidden />
              </Dialog.Close>
            </div>
            <textarea
              aria-label="Prompt"
              translate="no"
              readOnly
              value={prompt.text}
              rows={14}
              className={cn(
                "field-sizing-content min-h-0 w-full resize-none rounded-lg border bg-card p-3 text-sm leading-6 wrap-anywhere pointer-coarse:text-base",
                focusRing,
              )}
            />
            <CopyButton text={prompt.text} label="Copy prompt" />
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  )
}

function CopyButton({
  text,
  label,
  subject,
  isIcon = false,
  className,
  onError,
}: {
  text: string
  label: string
  subject?: string
  isIcon?: boolean
  className?: string
  onError?: () => void
}) {
  const [isCopied, setIsCopied] = React.useState(false)

  React.useEffect(() => {
    if (!isCopied) return
    const timer = window.setTimeout(() => setIsCopied(false), 2000)
    return () => window.clearTimeout(timer)
  }, [isCopied])

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(text)
      setIsCopied(true)
    } catch {
      onError?.()
    }
  }

  const visibleLabel = isCopied ? "Copied" : label

  return (
    <>
      <Button
        variant={isIcon ? "ghost" : "outline"}
        size={isIcon ? "icon" : "default"}
        className={cn(
          isIcon ? "pointer-coarse:size-11" : "h-11 min-w-34 px-3.5",
          focusRing,
          className,
        )}
        aria-label={
          isIcon ? label : subject ? `${visibleLabel} ${subject}` : undefined
        }
        onClick={onCopy}
      >
        {isCopied ? <Check aria-hidden /> : <Copy aria-hidden />}
        {!isIcon && visibleLabel}
      </Button>
      <span role="status" className="sr-only">
        {isCopied ? "Copied" : ""}
      </span>
    </>
  )
}
