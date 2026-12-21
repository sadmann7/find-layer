"use client"

import * as React from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import { useTanstackTextLayer } from "find-layer/react"
import { wrapText } from "find-layer/wrap"
import { marked } from "marked"
import { chatMatch, type Message } from "@/components/chat-data"
import type { ListView } from "@/components/comparison-list"
import { cn } from "@/lib/utils"

export interface ChatView extends ListView {
  isAtEnd: boolean
}

export interface ChatListHandle {
  scrollToRow: (row: number) => void
  scrollToEnd: () => void
}

interface ChatListProps {
  messages: Message[]
  hasLayer: boolean
  viewport: HTMLElement
  handleRef: React.Ref<ChatListHandle>
  onView: (view: ChatView) => void
  onReveal: () => void
}

const MAX_CACHED = 1_000
const ESTIMATED_HEIGHT = 130
const END_THRESHOLD = 40
const cache = new Map<string, HTMLTemplateElement>()

// The replies are written in chat-data.ts. An app would sanitize the HTML.
function toTemplate(text: string) {
  let template = cache.get(text)
  if (!template) {
    template = document.createElement("template")
    template.innerHTML = marked.parse(text, { async: false })
    if (cache.size >= MAX_CACHED) cache.clear()
    cache.set(text, template)
  }
  return template
}

const getTextClass = ({ isMine }: Message) =>
  isMine ? "chat-text mine" : "chat-text"

export default function ChatList(props: ChatListProps) {
  return props.hasLayer ? <LayeredList {...props} /> : <PlainList {...props} />
}

function PlainList(props: ChatListProps) {
  return <Rows {...props} virtualizer={useChatVirtualizer(props)} />
}

function LayeredList(props: ChatListProps) {
  const { messages, onReveal } = props
  const containerRef = React.useRef<HTMLDivElement>(null)
  const virtualizer = useChatVirtualizer(props)
  const layer = useTanstackTextLayer(virtualizer, {
    containerRef,
    wrap: wrapText,
    getText: (i) => {
      const { isMine, text } = messages[i]
      return isMine ? text : toTemplate(text).content
    },
    getRowClass: (i) => getTextClass(messages[i]),
    getRowId: (i) => `chat-text-${messages[i].id}`,
    onReveal: ({ row, groupStart, groupCount }) => {
      // Chromium reports the group without a row.
      const isMatch =
        row === undefined
          ? chatMatch >= groupStart && chatMatch < groupStart + groupCount
          : row === chatMatch
      if (isMatch) onReveal()
    },
  })

  React.useLayoutEffect(() => {
    layer?.update(messages.length - 1)
  }, [layer, messages])

  return (
    <Rows {...props} virtualizer={virtualizer} containerRef={containerRef} />
  )
}

function useChatVirtualizer({ messages, viewport, hasLayer }: ChatListProps) {
  const virtualizer = useVirtualizer({
    count: messages.length,
    getScrollElement: () => viewport,
    getItemKey: (i) => messages[i].id,
    estimateSize: () => ESTIMATED_HEIGHT,
    initialOffset: messages.length * ESTIMATED_HEIGHT,
    anchorTo: "end",
    followOnAppend: true,
    scrollEndThreshold: END_THRESHOLD,
    paddingStart: 10,
    paddingEnd: 10,
    // Without the layer, Find would also reach the extra rows.
    overscan: hasLayer ? 4 : 0,
  })
  React.useLayoutEffect(() => virtualizer.scrollToEnd(), [virtualizer])
  return virtualizer
}

interface RowsProps extends ChatListProps {
  virtualizer: ReturnType<typeof useChatVirtualizer>
  containerRef?: React.Ref<HTMLDivElement>
}

function Rows({
  messages,
  hasLayer,
  viewport,
  handleRef,
  onView,
  virtualizer,
  containerRef,
}: RowsProps) {
  React.useImperativeHandle(handleRef, () => {
    // find-layer scrolls back to a match for a second after Find lands on it,
    // unless the list itself gets a pointer or key event.
    function releaseMatch() {
      viewport.dispatchEvent(new Event("pointerdown"))
    }
    return {
      scrollToRow: (row) => {
        releaseMatch()
        virtualizer.scrollToIndex(row, { align: "center" })
      },
      scrollToEnd: () => {
        releaseMatch()
        virtualizer.scrollToEnd()
      },
    }
  }, [virtualizer, viewport])

  // Reading the items brings the range up to date.
  const items = virtualizer.getVirtualItems()
  const { startIndex = 0, endIndex = 0 } = virtualizer.range ?? {}
  const height = virtualizer.getTotalSize()
  const report = React.useEffectEvent(() => {
    const { scrollHeight, scrollTop, clientHeight } = viewport
    onView({
      first: startIndex,
      end: endIndex + 1,
      isAtEnd: scrollHeight - scrollTop - clientHeight <= END_THRESHOLD,
    })
  })
  React.useEffect(() => report())
  React.useEffect(() => {
    const onScroll = () => report()
    viewport.addEventListener("scroll", onScroll, { passive: true })
    return () => viewport.removeEventListener("scroll", onScroll)
  }, [viewport])

  return (
    <div
      ref={containerRef}
      className="relative mx-auto w-[min(100%-40px,720px)]"
      style={{ height }}
    >
      {items.map(({ key, index, start }) => (
        <MessageRow
          key={key}
          ref={virtualizer.measureElement}
          message={messages[index]}
          index={index}
          count={messages.length}
          top={start}
          hasLayer={hasLayer}
        />
      ))}
    </div>
  )
}

interface MessageRowProps {
  message: Message
  index: number
  count: number
  top: number
  hasLayer: boolean
  ref: React.Ref<HTMLElement>
}

function MessageRow({
  message,
  index,
  count,
  top,
  hasLayer,
  ref,
}: MessageRowProps) {
  const { id, isMine, text } = message
  const authorId = `chat-author-${id}`
  const textClass = cn(getTextClass(message), hasLayer && "invisible")
  return (
    <article
      ref={ref}
      data-index={index}
      className="absolute inset-x-0 py-2.5"
      style={{ top }}
      aria-labelledby={authorId}
      aria-posinset={index + 1}
      aria-setsize={count}
    >
      <h4 id={authorId} className="sr-only">
        {isMine ? "You" : "Assistant"}
      </h4>
      {hasLayer && <div aria-owns={`chat-text-${id}`} />}
      {isMine ? (
        <div
          className={cn(
            "ms-auto w-fit max-w-[85%] rounded-2xl rounded-ee-sm",
            index === chatMatch
              ? "bg-[color-mix(in_srgb,#ffd24c_22%,var(--color-fd-background))]"
              : "bg-muted",
          )}
        >
          <div className={textClass}>{text}</div>
        </div>
      ) : (
        <div
          className={textClass}
          dangerouslySetInnerHTML={{ __html: toTemplate(text).innerHTML }}
        />
      )}
    </article>
  )
}
