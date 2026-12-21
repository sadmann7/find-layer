"use client"

import * as React from "react"
import dynamic from "next/dynamic"
import { ArrowDown, Square } from "lucide-react"
import {
  chatCount,
  chatMatch,
  createMessages,
  getStreamed,
  toMessages,
} from "@/components/chat-data"
import type { ChatListHandle, ChatView } from "@/components/chat-list"
import { DemoPane } from "@/components/demo-pane"
import { useReachesHiddenRows } from "@/components/find-steps"
import { ReachStrip, STRIP_CELLS } from "@/components/reach-strip"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { focusRing } from "@/lib/focus-ring"
import { formatNumber as format } from "@/lib/format-number"
import { cn } from "@/lib/utils"

const ChatList = dynamic(() => import("@/components/chat-list"), { ssr: false })

const TOKEN_MS = 40

export function ChatDemo() {
  const [viewport, setViewport] = React.useState<HTMLElement | null>(null)
  const [isOn, setIsOn] = React.useState(true)
  const [view, setView] = React.useState<ChatView | null>(null)
  const [hasRevealed, setHasRevealed] = React.useState(false)
  const { messages, isStreaming, start, stop } = useSampleReply()
  const list = React.useRef<ChatListHandle>(null)
  const supportsFind = useReachesHiddenRows()

  const count = messages.length
  const strip = React.useMemo(() => ({ count, matches: [chatMatch] }), [count])
  const reaches = isOn && supportsFind
  const drawn = view ? format(view.end - view.first) : "a few"
  const isMatchInView =
    !!view && chatMatch >= view.first && chatMatch < view.end
  const isAtEnd = !view || view.isAtEnd

  function onBrowse() {
    setHasRevealed(false)
  }

  function onKeyDown(event: React.KeyboardEvent) {
    const { key, ctrlKey, metaKey, altKey, shiftKey } = event
    if (key === "Tab" || ctrlKey || metaKey) return
    onBrowse()
    if (altKey || shiftKey || (key !== "Home" && key !== "End")) return
    // Rows measured on the way stop the browser's own smooth scroll.
    event.preventDefault()
    if (key === "Home") list.current?.scrollToRow(0)
    else list.current?.scrollToEnd()
  }

  return (
    <DemoPane
      title="Sample AI chat"
      reach={`Find reaches ${reaches ? "all" : `${drawn} of`} ${format(count)} messages`}
      result={
        hasRevealed && isMatchInView
          ? `Jumped to message ${format(chatMatch + 1)}`
          : undefined
      }
      isFull={isOn}
      strip={
        <ReachStrip
          example={strip}
          view={view}
          isFull={reaches}
          onPick={(row) => {
            onBrowse()
            if (row >= count - count / STRIP_CELLS) list.current?.scrollToEnd()
            else list.current?.scrollToRow(row)
          }}
        />
      }
      action={
        <label className="flex shrink-0 cursor-pointer items-center gap-2.5 text-sm font-medium pointer-coarse:min-h-11">
          <span translate="no">find-layer</span>
          <Switch
            className={focusRing}
            checked={isOn}
            onCheckedChange={(next) => {
              onBrowse()
              setIsOn(next)
            }}
          />
        </label>
      }
    >
      <div
        ref={setViewport}
        role="feed"
        tabIndex={0}
        aria-label="Messages"
        aria-busy={isStreaming}
        onWheel={onBrowse}
        onPointerDown={onBrowse}
        onKeyDown={onKeyDown}
        className="relative h-[60svh] min-h-[340px] overflow-y-scroll overscroll-contain text-[15px] leading-6 outline-none [overflow-anchor:none] [scrollbar-width:thin] focus-visible:inset-ring-2 focus-visible:inset-ring-ring lg:h-auto lg:min-h-0 lg:flex-1"
      >
        {viewport && (
          // Each side starts at the newest message, away from the match.
          <ChatList
            key={String(isOn)}
            messages={messages}
            hasLayer={isOn}
            viewport={viewport}
            handleRef={list}
            onView={(next) =>
              setView((old) => (isSameView(old, next) ? old : next))
            }
            onReveal={() => setHasRevealed(true)}
          />
        )}
      </div>
      <div className="flex min-h-12 shrink-0 items-center justify-end gap-1 border-t px-5 py-2">
        <p
          className={cn(
            "me-auto text-[13px] text-(--subtle) tabular-nums",
            !isAtEnd && "max-sm:hidden",
          )}
          aria-hidden
        >
          {view && (
            <>
              <span className="max-sm:hidden">Showing </span>
              {view.end - view.first > 1 && `${format(view.first + 1)}–`}
              {format(view.end)} of {format(count)}
              <span className="max-sm:hidden"> messages</span>
            </>
          )}
        </p>
        {!isAtEnd && (
          <Button
            variant="ghost"
            size="sm"
            className={cn("pointer-coarse:h-11", focusRing)}
            onClick={() => {
              onBrowse()
              list.current?.scrollToEnd()
              viewport?.focus({ preventScroll: true })
            }}
          >
            Latest
            <ArrowDown aria-hidden />
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          className={cn("pointer-coarse:h-11", focusRing)}
          onClick={isStreaming ? stop : start}
        >
          {isStreaming ? (
            <>
              <Square className="fill-current" aria-hidden />
              Stop
            </>
          ) : (
            "Stream a sample reply"
          )}
        </Button>
      </div>
    </DemoPane>
  )
}

function isSameView(old: ChatView | null, next: ChatView) {
  return (
    old?.first === next.first &&
    old.end === next.end &&
    old.isAtEnd === next.isAtEnd
  )
}

function useSampleReply() {
  const [messages, setMessages] = React.useState(createMessages)
  const [isStreaming, setIsStreaming] = React.useState(false)
  const timer = React.useRef<number>(undefined)

  React.useEffect(() => () => window.clearInterval(timer.current), [])

  function stop() {
    window.clearInterval(timer.current)
    setIsStreaming(false)
  }

  function start() {
    const [ask, reply] = getStreamed((messages.length - chatCount) / 2)
    // List markers and bold text arrive whole, so no raw Markdown shows.
    const words = reply.match(/\s*(?:(?:-|\d\.) )?(?:\*\*[^*]+\*\*|\S+)/g)!
    const [question, answer] = toMessages([ask, words[0]], messages.length)
    const before = [...messages, question]
    let said = 1
    setMessages([...before, answer])
    setIsStreaming(true)
    timer.current = window.setInterval(() => {
      said++
      const text = words.slice(0, said).join("")
      setMessages([...before, { ...answer, text }])
      if (said >= words.length) stop()
    }, TOKEN_MS)
  }

  return { messages, isStreaming, start, stop }
}
