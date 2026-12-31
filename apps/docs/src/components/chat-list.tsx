"use client"

import * as React from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import { useTanstackTextLayer } from "find-layer/react"
import { wrapText } from "find-layer/wrap"
import { marked } from "marked"
import { chatMatch, type Message } from "@/components/chat-data"
import {
  chatColumn,
  ChatMessage,
  getTextClass,
} from "@/components/chat-message"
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
  onMount: () => void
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

export default function ChatList(props: ChatListProps) {
  return props.hasLayer ? <LayeredList {...props} /> : <PlainList {...props} />
}

function PlainList(props: ChatListProps) {
  return <Rows {...props} {...useChatVirtualizer(props)} />
}

function LayeredList(props: ChatListProps) {
  const { messages, onReveal } = props
  const containerRef = React.useRef<HTMLDivElement>(null)
  const { virtualizer, hasLanded, onLand } = useChatVirtualizer(props)
  const layer = useTanstackTextLayer(virtualizer, {
    containerRef,
    wrap: wrapText,
    getText: (i) => {
      const { isMine, text } = messages[i]
      return isMine ? text : toTemplate(text).content
    },
    getRowClass: (i) => getTextClass(messages[i].isMine),
    getRowId: (i) => `chat-text-${messages[i].id}`,
    onReveal: ({ row, groupStart, groupCount }) => {
      onLand()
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
    <Rows
      {...props}
      virtualizer={virtualizer}
      hasLanded={hasLanded}
      containerRef={containerRef}
    />
  )
}

function useChatVirtualizer({ messages, viewport, hasLayer }: ChatListProps) {
  const [hasLanded, setHasLanded] = React.useState(false)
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
  const onLand = () => setHasLanded(true)
  React.useLayoutEffect(
    () => virtualizer.scrollToEnd({ onSettled: () => setHasLanded(true) }),
    [virtualizer],
  )
  return { virtualizer, hasLanded, onLand }
}

interface RowsProps extends ChatListProps {
  virtualizer: ReturnType<typeof useChatVirtualizer>["virtualizer"]
  hasLanded: boolean
  containerRef?: React.Ref<HTMLDivElement>
}

function Rows({
  messages,
  hasLayer,
  viewport,
  handleRef,
  onMount,
  onView,
  virtualizer,
  hasLanded,
  containerRef,
}: RowsProps) {
  React.useImperativeHandle(
    handleRef,
    () => ({
      scrollToRow: (row) => virtualizer.scrollToIndex(row, { align: "center" }),
      scrollToEnd: () => virtualizer.scrollToEnd(),
    }),
    [virtualizer],
  )

  const items = virtualizer.getVirtualItems()
  const height = virtualizer.getTotalSize()
  const report = React.useEffectEvent(() => {
    if (!hasLanded) return
    const { scrollHeight, scrollTop, clientHeight } = viewport
    const { startIndex = 0, endIndex = 0 } = virtualizer.calculateRange() ?? {}
    onView({
      first: startIndex,
      end: endIndex + 1,
      isAtEnd: scrollHeight - scrollTop - clientHeight <= END_THRESHOLD,
    })
  })
  const onListMount = React.useEffectEvent(onMount)
  React.useLayoutEffect(() => onListMount(), [])
  React.useEffect(() => report())
  React.useEffect(() => {
    const onScroll = () => report()
    viewport.addEventListener("scroll", onScroll, { passive: true })
    return () => viewport.removeEventListener("scroll", onScroll)
  }, [viewport])

  return (
    <div
      ref={containerRef}
      className={cn("relative", chatColumn)}
      style={{ height }}
    >
      {items.map(({ key, index, start }) => (
        <ChatMessage
          key={key}
          ref={virtualizer.measureElement}
          className="absolute inset-x-0"
          style={{ top: start }}
          data-index={index}
          isMine={messages[index].isMine}
          text={messages[index].text}
          html={
            messages[index].isMine
              ? ""
              : toTemplate(messages[index].text).innerHTML
          }
          isMatch={index === chatMatch}
          authorId={`chat-author-${messages[index].id}`}
          layerTextId={hasLayer ? `chat-text-${messages[index].id}` : undefined}
          aria-posinset={index + 1}
          aria-setsize={messages.length}
        />
      ))}
    </div>
  )
}
