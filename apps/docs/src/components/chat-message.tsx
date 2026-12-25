import type * as React from "react"
import { cn } from "@/lib/utils"

// On a half pixel, the list and the preview it replaces would round differently.
export const chatColumn =
  "mx-auto w-[min(100%-2*var(--pad),720px)] supports-[width:round(1px,1px)]:ms-[round(down,max(var(--pad),50%-360px),1px)]"

export const getTextClass = (isMine: boolean) =>
  isMine ? "chat-text mine" : "chat-text"

interface ChatMessageProps extends Omit<
  React.ComponentProps<"article">,
  "children"
> {
  isMine: boolean
  text: string
  html: string
  isMatch?: boolean
  authorId?: string
  layerTextId?: string
}

export function ChatMessage({
  isMine,
  text,
  html,
  isMatch = false,
  authorId,
  layerTextId,
  className,
  ...props
}: ChatMessageProps) {
  const textClass = cn(getTextClass(isMine), layerTextId && "invisible")
  return (
    <article
      className={cn("py-2.5", className)}
      aria-labelledby={authorId}
      {...props}
    >
      <h4 id={authorId} className="sr-only">
        {isMine ? "You" : "Assistant"}
      </h4>
      {layerTextId && <div aria-owns={layerTextId} />}
      {isMine ? (
        <div
          className={cn(
            "ms-auto w-fit max-w-[85%] rounded-2xl rounded-ee-sm",
            isMatch
              ? "bg-[color-mix(in_srgb,#ffd24c_22%,var(--color-fd-background))]"
              : "bg-muted",
          )}
        >
          <div className={textClass}>{text}</div>
        </div>
      ) : (
        <div className={textClass} dangerouslySetInnerHTML={{ __html: html }} />
      )}
    </article>
  )
}
