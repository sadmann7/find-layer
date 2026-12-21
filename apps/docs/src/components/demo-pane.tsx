import * as React from "react"
import { cn } from "@/lib/utils"

export function DemoPane({
  title,
  reach,
  result,
  isFull = false,
  strip,
  action,
  className,
  children,
}: {
  title: string
  reach: string
  result?: string
  isFull?: boolean
  strip: React.ReactNode
  action?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  return (
    <section
      aria-label={title}
      className={cn("flex min-h-0 min-w-0 flex-col", className)}
    >
      <div className="flex shrink-0 items-center justify-between gap-4 border-b px-5 py-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold tracking-tight">{title}</h3>
          <p
            className={cn(
              "mt-0.5 text-sm md:truncate tabular-nums",
              isFull ? "text-foreground" : "text-(--subtle)",
            )}
          >
            <span hidden={result !== undefined}>{reach}</span>
            <span role="status">{result}</span>
          </p>
        </div>
        {action}
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="w-7 shrink-0 border-e p-1.5 sm:w-9 sm:p-2">{strip}</div>
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
    </section>
  )
}
