// A React chat with Markdown and streaming replies, drawn by TanStack Virtual
// with guessed heights, whose text sits in a wrapped text layer.
import type { TextLayer } from "find-layer"
import { useVirtualizer } from "@tanstack/react-virtual"
import { marked } from "marked"
import { useEffect, useLayoutEffect, useRef, type Ref } from "react"
import { useTanstackTextLayer } from "../../../src/react/index.ts"
import { wrapText } from "../../../src/wrap/index.ts"

export interface Message {
  id: string
  author: string
  text: string
  isMine?: boolean
}

export interface ChatProps {
  messages: readonly Message[]
  scrollElement: HTMLElement
  /** Draws messages as plain text with their line breaks, instead of Markdown. */
  isPlain?: boolean
  /** A row's first guess, before it's drawn. */
  estimateSize?: (index: number) => number
  onReady?: (layer: TextLayer) => void
  onReveal?: (row: number | undefined) => void
  onCopy?: (message: Message) => void
  /** Hands out a function that scrolls to a row. */
  onScroller?: (scrollTo: (index: number) => void) => void
}

const cache = new Map<string, string>()

// The text is the page's own. An app would sanitize what it didn't write.
function toHtml(text: string) {
  let html = cache.get(text)
  if (html === undefined) {
    html = marked.parse(text, { async: false, gfm: true })
    if (cache.size > 2000) cache.clear()
    cache.set(text, html)
  }
  return html
}

const template = document.createElement("template")

export function toNode(text: string) {
  template.innerHTML = toHtml(text)
  return template.content
}

export function Chat({
  messages,
  scrollElement,
  isPlain = false,
  estimateSize = () => 90,
  onReady,
  onReveal,
  onCopy,
  onScroller,
}: ChatProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: messages.length,
    getScrollElement: () => scrollElement,
    getItemKey: (i) => messages[i].id,
    estimateSize,
    overscan: 4,
  })
  const layer = useTanstackTextLayer(virtualizer, {
    containerRef,
    wrap: wrapText,
    getText: (i) => (isPlain ? messages[i].text : toNode(messages[i].text)),
    getRowClass: (i) =>
      `bubble message-text${messages[i].isMine ? " mine" : ""}${isPlain ? " plain" : ""}`,
    getRowId: (i) => `text-${messages[i].id}`,
    onReveal: (detail) => onReveal?.(detail.row),
  })
  useEffect(() => {
    onScroller?.((i) => virtualizer.scrollToIndex(i, { align: "center" }))
  })
  useEffect(() => {
    if (layer) onReady?.(layer)
  }, [layer, onReady])

  const previous = useRef(messages)
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = messages
    if (layer && before !== messages) syncLayer(layer, before, messages)
  }, [layer, messages])

  // Older messages added at the top would push the reader's place down.
  const firstId = useRef(messages[0]?.id)
  useLayoutEffect(() => {
    const index = messages.findIndex(({ id }) => id === firstId.current)
    firstId.current = messages[0]?.id
    const added = virtualizer.measurementsCache[index]?.start ?? 0
    if (index > 0) scrollElement.scrollTop += added
  }, [messages, scrollElement, virtualizer])

  return (
    <div
      ref={containerRef}
      style={{ position: "relative", height: virtualizer.getTotalSize() }}
    >
      {virtualizer.getVirtualItems().map((item) => (
        <MessageRow
          key={item.key}
          ref={virtualizer.measureElement}
          message={messages[item.index]}
          index={item.index}
          count={messages.length}
          top={item.start}
          isPlain={isPlain}
          onCopy={onCopy}
        />
      ))}
    </div>
  )
}

export interface MessageRowProps {
  message: Message
  index: number
  count: number
  top: number
  isPlain?: boolean
  ref?: Ref<HTMLElement>
  onCopy?: (message: Message) => void
}

export function MessageRow({
  message,
  index,
  count,
  top,
  isPlain,
  ref,
  onCopy,
}: MessageRowProps) {
  return (
    <article
      ref={ref}
      data-index={index}
      className={message.isMine ? "message mine" : "message"}
      style={{ top }}
      aria-labelledby={`author-${message.id}`}
      aria-setsize={count}
      aria-posinset={index + 1}
    >
      <h3 id={`author-${message.id}`}>{message.author}</h3>
      <div aria-owns={`text-${message.id}`} />
      <div className={message.isMine ? "bubble mine" : "bubble"}>
        {isPlain ? (
          <div className="message-text app-text plain">{message.text}</div>
        ) : (
          <div
            className="message-text app-text"
            dangerouslySetInnerHTML={{ __html: toHtml(message.text) }}
          />
        )}
      </div>
      <button type="button" onClick={() => onCopy?.(message)}>
        Copy
      </button>
    </article>
  )
}

// Finds the one run of rows that was added or removed, then edits the rows
// whose message is another object.
function syncLayer(
  layer: TextLayer,
  before: readonly Message[],
  after: readonly Message[],
) {
  const shared = Math.min(before.length, after.length)
  let start = 0
  while (start < shared && before[start].id === after[start].id) start++
  let end = 0
  while (
    end < shared - start &&
    before[before.length - 1 - end].id === after[after.length - 1 - end].id
  )
    end++
  // The hook may already have applied rows added at the end.
  if (layer.count === before.length) {
    const removed = before.length - start - end
    const added = after.length - start - end
    if (removed && added) layer.reset(after.length)
    else {
      layer.remove(start, removed)
      layer.insert(start, added)
    }
  }
  for (let i = 0; i < start; i++) if (before[i] !== after[i]) layer.update(i)
  for (let i = after.length - end; i < after.length; i++)
    if (before[i - after.length + before.length] !== after[i]) layer.update(i)
}
